defmodule QuizworldRealtime.GameServer do
  use GenServer, restart: :transient
  require Logger

  alias QuizworldRealtime.BotToken
  alias QuizworldRealtime.Game
  alias QuizworldRealtime.Games
  alias QuizworldRealtime.GameStore

  @waiting_cleanup_ms :timer.hours(2)
  @active_cleanup_ms :timer.hours(1)
  @finished_cleanup_ms :timer.minutes(15)
  # Auto-advance after 15s on reveal if host doesn't respond
  @auto_advance_ms 15_000

  def start_link(attrs) do
    GenServer.start_link(__MODULE__, attrs, name: via(pin_for(attrs)))
  end

  # 2026-08-13: explicit per-call timeouts. The default GenServer.call timeout
  # is 5s — too long for /answer which must return before the client retries,
  # and too short for /start where Redis-backed state hydrate may take longer.
  def snapshot(pin, role \\ :public), do: GenServer.call(via(pin), {:snapshot, role}, 3_000)

  def authorized_snapshot(pin, credentials),
    do: GenServer.call(via(pin), {:authorized_snapshot, credentials}, 3_000)

  def host_token(pin), do: GenServer.call(via(pin), :host_token, 1_000)
  def join_player(pin, player), do: GenServer.call(via(pin), {:join_player, player}, 3_000)

  def join_bot(pin, expected_instance_id, bot_attrs),
    do: GenServer.call(via(pin), {:join_bot, expected_instance_id, bot_attrs}, 3_000)

  def cohost_snapshot(pin), do: GenServer.call(via(pin), :cohost_snapshot, 3_000)

  def mint_bot_invite(pin, host_token, attrs),
    do: GenServer.call(via(pin), {:mint_bot_invite, host_token, attrs}, 3_000)

  def extend_reveal(pin, host_token),
    do: GenServer.call(via(pin), {:extend_reveal, host_token}, 3_000)

  def start_game(pin, host_token), do: GenServer.call(via(pin), {:start_game, host_token}, 5_000)

  def reconnect_player(pin, player_id, player_token),
    do: GenServer.call(via(pin), {:reconnect_player, player_id, player_token}, 3_000)

  def ready_player(pin, player_id, player_token),
    do: GenServer.call(via(pin), {:ready_player, player_id, player_token}, 3_000)

  # Tight timeout for answer submissions — once a user submits, the client has
  # moved on. If we miss the window, the next REST poll will pick up the answer
  # from the snapshot, and the user sees their answer counted (just delayed).
  def submit_answer(pin, player_id, player_token, answer_id, response_time_ms) do
    GenServer.call(
      via(pin),
      {:submit_answer, player_id, player_token, answer_id, response_time_ms},
      2_000
    )
  end

  def reveal_current_question(pin, host_token) do
    GenServer.call(via(pin), {:reveal_current_question, host_token}, 5_000)
  end

  def advance(pin, host_token) do
    GenServer.call(via(pin), {:advance, host_token}, 5_000)
  end

  def via(pid) when is_pid(pid), do: pid
  def via(pin), do: {:via, Registry, {QuizworldRealtime.GameRegistry, pin}}

  @impl true
  def init(%Game{} = game) do
    restored_game =
      game
      |> ensure_instance_id()
      |> normalize_recovery_state()
      |> restore_expired_question()
      |> schedule_question_timer()
      |> schedule_auto_advance_timer()
      |> schedule_cleanup_timer()
      |> maybe_start_result_sync()

    persist_snapshot(restored_game)
    {:ok, restored_game}
  end

  def init(attrs) do
    instance_id = Map.get(attrs, "instance_id")

    case GameStore.backend().fetch_game(Map.get(attrs, "pin")) do
      {:ok, %Game{} = game}
      when is_map_key(game, :instance_id) and game.instance_id == instance_id and
             is_binary(instance_id) ->
        init(game)

      {:ok, %Game{} = game} when not is_map_key(game, :instance_id) or is_nil(game.instance_id) ->
        if Map.get(attrs, "restore_only", false) and is_binary(instance_id),
          do: init(Map.put(game, :instance_id, instance_id)),
          else: {:stop, :not_found}

      _ ->
        if Map.get(attrs, "restore_only", false) do
          {:stop, :not_found}
        else
          game =
            attrs
            |> Game.new()
            |> schedule_cleanup_timer()

          persist_snapshot(game)
          {:ok, game}
        end
    end
  end

  @impl true
  def handle_call({:snapshot, role}, _from, game) do
    {:reply, Game.snapshot(game, role), game}
  end

  def handle_call({:authorized_snapshot, credentials}, _from, game) do
    # Never carry a bare role across calls: a room can be replaced between
    # authorization and snapshot retrieval, invalidating that decision.
    result =
      with {:ok, role} <-
             Game.authorized_role(
               game,
               credentials["host_token"],
               credentials["player_id"],
               credentials["player_token"]
             ) do
        {:ok, Game.snapshot(game, role), role}
      end

    {:reply, result, game}
  end

  def handle_call(:host_token, _from, game) do
    {:reply, Game.host_token(game), game}
  end

  def handle_call({:join_player, player}, _from, game) do
    reply_with_transition(Game.join_player(game, player), game)
  end

  def handle_call({:join_bot, expected_instance_id, bot_attrs}, _from, game) do
    if game.instance_id != expected_instance_id do
      {:reply, {:error, :session_replaced}, game}
    else
      reply_with_transition(Game.join_bot(game, bot_attrs), game)
    end
  end

  def handle_call(:cohost_snapshot, _from, game) do
    {:reply, {:ok, Game.cohost_snapshot(game)}, game}
  end

  def handle_call({:mint_bot_invite, host_token, attrs}, _from, game) do
    role = Map.get(attrs, "role", "bot_player")
    policy = Map.get(game, :room_policy, "no_bots")

    cond do
      host_token != game.host_token ->
        {:reply, {:error, :not_host}, game}

      role not in ["bot_player", "co_host"] ->
        {:reply, {:error, :invalid_bot_role}, game}

      role == "bot_player" and policy == "no_bots" ->
        {:reply, {:error, :bots_not_allowed}, game}

      true ->
        token =
          BotToken.sign(%{
            pin: game.pin,
            game_instance_id: game.instance_id,
            role: role,
            label: Map.get(attrs, "label"),
            model: Map.get(attrs, "model")
          })

        {:reply, {:ok, %{bot_token: token, role: role, game_instance_id: game.instance_id}}, game}
    end
  end

  def handle_call({:extend_reveal, host_token}, _from, game) do
    reply_with_transition(Game.extend_reveal(game, host_token), game)
  end

  def handle_call({:start_game, host_token}, _from, game) do
    reply_with_transition(Game.start(game, host_token), game)
  end

  def handle_call(
        {:submit_answer, player_id, player_token, answer_id, response_time_ms},
        _from,
        game
      ) do
    result =
      case Game.submit_answer(game, player_id, player_token, answer_id, response_time_ms) do
        {:ok, answered_game} ->
          maybe_reveal_completed_round(answered_game)

        {:error, reason} ->
          {:error, reason}
      end

    broadcast_scope =
      case result do
        {:ok, %Game{status: "active"}} -> :host
        _ -> :all
      end

    reply_with_transition(result, game, {:player, player_id}, broadcast_scope)
  end

  def handle_call({:reveal_current_question, host_token}, _from, game) do
    reply_with_transition(Game.reveal_current_question(game, host_token), game)
  end

  def handle_call({:advance, host_token}, _from, game) do
    reply_with_transition(Game.advance(game, host_token), game)
  end

  def handle_call({:reconnect_player, player_id, player_token}, _from, game) do
    case Game.reconnect_player(game, player_id, player_token) do
      {:ok, snapshot} -> {:reply, {:ok, snapshot}, game}
      {:error, reason} -> {:reply, {:error, reason}, game}
    end
  end

  def handle_call({:ready_player, player_id, player_token}, _from, game) do
    reply_with_transition(Game.ready_player(game, player_id, player_token), game)
  end

  @impl true
  # Question timer fired — auto-reveal
  def handle_info({:question_timeout, question_index}, game) do
    if game.status == "active" and game.current_question_index == question_index do
      case Game.reveal_current_question(game, Game.host_token(game)) do
        {:ok, next_game} ->
          next_game
          |> prepare_next_game(game)
          |> noreply_transition()

        {:error, _reason} ->
          {:noreply, game}
      end
    else
      {:noreply, game}
    end
  end

  # Auto-advance timer fired after reveal — prevents game freeze if host disconnects
  def handle_info({:auto_advance, question_index}, game) do
    if game.status == "reveal" and game.current_question_index == question_index do
      case Game.advance(game, Game.host_token(game)) do
        {:ok, next_game} ->
          next_game
          |> prepare_next_game(game)
          |> noreply_transition()

        {:error, _reason} ->
          {:noreply, game}
      end
    else
      {:noreply, game}
    end
  end

  @impl true
  def handle_info(
        {:timeout, ref, :session_cleanup},
        %Game{cleanup_timer_ref: ref, status: "finished", result_sync_status: status} = game
      )
      when status != :succeeded do
    # Keep the Redis-backed game snapshot until durable result persistence succeeds.
    {:noreply, schedule_cleanup_timer(game)}
  end

  def handle_info({:timeout, ref, :session_cleanup}, %Game{cleanup_timer_ref: ref} = game) do
    GameStore.backend().delete_snapshot(game.pin)
    {:stop, :normal, game}
  end

  def handle_info({:timeout, _stale_ref, :session_cleanup}, game), do: {:noreply, game}
  def handle_info(:session_cleanup, game), do: {:noreply, game}

  def handle_info(
        {:result_sync_complete, ref, result},
        %Game{result_sync_status: :in_flight, result_sync_ref: ref} = game
      ) do
    next_game =
      case result do
        :ok ->
          %{game | result_sync_status: :succeeded, result_sync_ref: nil}

        {:error, _} ->
          %{
            game
            | result_sync_status: :pending,
              result_sync_attempts: game.result_sync_attempts + 1,
              result_sync_ref: nil
          }
      end

    persist_snapshot(next_game)

    if next_game.result_sync_status == :pending do
      Process.send_after(self(), :retry_result_sync, retry_delay(next_game.result_sync_attempts))
    end

    {:noreply, next_game}
  end

  def handle_info({:result_sync_complete, _stale_ref, _result}, game), do: {:noreply, game}

  def handle_info(:retry_checkpoint, game) do
    Process.delete(:checkpoint_retry_ref)
    persist_snapshot(game)
    {:noreply, game}
  end

  def handle_info(:retry_result_sync, game) do
    next_game = maybe_start_result_sync(game)
    persist_snapshot(next_game)
    {:noreply, next_game}
  end

  @impl true
  def terminate(_reason, game) do
    cancel_timer(game.question_timer_ref)
    cancel_timer(game.cleanup_timer_ref)
    :ok
  end

  defp maybe_reveal_completed_round(game) do
    question = Enum.at(game.questions, game.current_question_index)
    question_answers = if question, do: Map.get(game.answers, question["id"], %{}), else: %{}

    eligible_player_count =
      if game.game_mode == "survival" do
        map_size(game.players) - MapSet.size(game.eliminated)
      else
        map_size(game.players)
      end

    if eligible_player_count > 0 and map_size(question_answers) >= eligible_player_count do
      Game.reveal_current_question(game, Game.host_token(game))
    else
      {:ok, game}
    end
  end

  defp reply_with_transition(result, current_game),
    do: reply_with_transition(result, current_game, :host)

  defp reply_with_transition(result, current_game, role),
    do: reply_with_transition(result, current_game, role, :all)

  defp reply_with_transition({:ok, next_game}, current_game, role, scope) do
    next_game = next_game |> prepare_next_game(current_game) |> maybe_start_result_sync()
    host_snapshot = persist_snapshot(next_game)
    broadcast_update(next_game, host_snapshot, scope)
    {:reply, {:ok, Game.snapshot_for_role(host_snapshot, role)}, next_game}
  end

  defp reply_with_transition({:ok, next_game, player_token}, current_game, role, scope) do
    next_game = next_game |> prepare_next_game(current_game) |> maybe_start_result_sync()
    host_snapshot = persist_snapshot(next_game)
    broadcast_update(next_game, host_snapshot, scope)
    {:reply, {:ok, Game.snapshot_for_role(host_snapshot, role), player_token}, next_game}
  end

  defp reply_with_transition(
         {:ok, next_game, player_token, player_id},
         current_game,
         _role,
         scope
       ) do
    next_game = next_game |> prepare_next_game(current_game) |> maybe_start_result_sync()
    host_snapshot = persist_snapshot(next_game)
    broadcast_update(next_game, host_snapshot, scope)

    {:reply,
     {:ok, Game.snapshot_for_role(host_snapshot, {:player, player_id}), player_token, player_id},
     next_game}
  end

  defp reply_with_transition({:error, reason}, game, _role, _scope) do
    {:reply, {:error, reason}, game}
  end

  defp maybe_start_result_sync(%Game{status: "finished", result_sync_status: :pending} = game) do
    # Write the durable outbox before dispatch. Sync can finish immediately, and
    # a process/VM crash must leave a discoverable pending completion.
    persist_snapshot(game)
    owner = self()
    ref = make_ref()

    sync_module =
      Application.get_env(:quizworld_realtime, :result_sync_module, QuizworldRealtime.ResultSync)

    case Task.Supervisor.start_child(
           QuizworldRealtime.TaskSupervisor,
           fn -> send(owner, {:result_sync_complete, ref, run_result_sync(sync_module, game)}) end
         ) do
      {:ok, _pid} ->
        %{game | result_sync_status: :in_flight, result_sync_ref: ref}

      {:error, _reason} ->
        Process.send_after(self(), :retry_result_sync, retry_delay(game.result_sync_attempts + 1))
        %{game | result_sync_attempts: game.result_sync_attempts + 1, result_sync_ref: nil}
    end
  end

  defp maybe_start_result_sync(game), do: game

  defp retry_delay(attempts) do
    base = Application.get_env(:quizworld_realtime, :result_sync_retry_base_ms, 1_000)
    min(trunc(base * :math.pow(2, min(attempts, 6))), 60_000)
  end

  defp run_result_sync(module, game) do
    module.persist_finished_game(game)
  rescue
    error -> {:error, error}
  catch
    kind, reason -> {:error, {kind, reason}}
  end

  defp normalize_recovery_state(%Game{status: "finished", result_sync_status: status} = game)
       when status != :succeeded do
    %{
      game
      | result_sync_status: :pending,
        result_sync_attempts: game.result_sync_attempts || 0,
        result_sync_ref: nil
    }
  end

  defp normalize_recovery_state(%Game{} = game) do
    %{game | result_sync_attempts: game.result_sync_attempts || 0}
  end

  # Only the Registry-owning actor may upgrade and persist recovered state.
  defp ensure_instance_id(%Game{instance_id: id} = game) when is_binary(id), do: game

  defp ensure_instance_id(%Game{} = game),
    do:
      Map.put(
        game,
        :instance_id,
        16 |> :crypto.strong_rand_bytes() |> Base.url_encode64(padding: false)
      )

  defp broadcast_update(game, host_snapshot, scope) do
    public_snapshot = Game.snapshot_for_role(host_snapshot, :public)

    if scope != :host do
      Phoenix.PubSub.broadcast(
        QuizworldRealtime.PubSub,
        Games.topic(game.pin),
        {:session_updated, public_snapshot}
      )
    end

    Phoenix.PubSub.broadcast(
      QuizworldRealtime.PubSub,
      Games.host_topic(game.pin),
      {:host_session_updated, host_snapshot}
    )

    if scope != :host do
      Phoenix.PubSub.broadcast(
        QuizworldRealtime.PubSub,
        Games.cohost_topic(game.pin),
        {:cohost_session_updated, Game.cohost_snapshot(game)}
      )
    end

    broadcast_player_results(game.pin, host_snapshot)
  end

  defp noreply_transition(next_game) do
    next_game = maybe_start_result_sync(next_game)
    host_snapshot = persist_snapshot(next_game)
    public_snapshot = Game.snapshot_for_role(host_snapshot, :public)

    Phoenix.PubSub.broadcast(
      QuizworldRealtime.PubSub,
      Games.topic(next_game.pin),
      {:session_updated, public_snapshot}
    )

    Phoenix.PubSub.broadcast(
      QuizworldRealtime.PubSub,
      Games.host_topic(next_game.pin),
      {:host_session_updated, host_snapshot}
    )

    Phoenix.PubSub.broadcast(
      QuizworldRealtime.PubSub,
      Games.cohost_topic(next_game.pin),
      {:cohost_session_updated, Game.cohost_snapshot(next_game)}
    )

    broadcast_player_results(next_game.pin, host_snapshot)

    {:noreply, next_game}
  end

  defp broadcast_player_results(pin, %{status: status} = host_snapshot)
       when status in ["reveal", "finished"] do
    Enum.each(host_snapshot.players, fn player ->
      player_snapshot = Game.snapshot_for_role(host_snapshot, {:player, player.id})

      Phoenix.PubSub.broadcast(
        QuizworldRealtime.PubSub,
        Games.player_topic(pin, player.id),
        {:player_session_updated, player_snapshot}
      )
    end)
  end

  defp broadcast_player_results(_pin, _host_snapshot), do: :ok

  defp persist_snapshot(game) do
    result = checkpoint(game)

    case result do
      :ok ->
        if ref = Process.delete(:checkpoint_retry_ref), do: Process.cancel_timer(ref)

      {:error, reason} ->
        Logger.error(
          "Game checkpoint failed; gameplay continues with retry pending: #{inspect(reason)}"
        )

        :telemetry.execute([:quizworld_realtime, :checkpoint, :failure], %{count: 1}, %{
          reason: reason
        })

        unless Process.get(:checkpoint_retry_ref) do
          Process.put(:checkpoint_retry_ref, Process.send_after(self(), :retry_checkpoint, 1_000))
        end
    end

    Game.snapshot(game, :host)
  end

  defp checkpoint(game) do
    GameStore.backend().persist_game(game)
  rescue
    error -> {:error, error}
  catch
    kind, reason -> {:error, {kind, reason}}
  end

  defp pin_for(%Game{pin: pin}), do: pin
  defp pin_for(attrs), do: attrs["pin"]

  defp prepare_next_game(next_game, current_game) do
    cancel_timer(Map.get(current_game, :question_timer_ref))
    cancel_timer(Map.get(current_game, :cleanup_timer_ref))

    next_game
    |> schedule_question_timer()
    |> schedule_auto_advance_timer()
    |> schedule_cleanup_timer()
  end

  # A restored game keeps its original question_started_at. Schedule only the
  # remaining window, not a fresh full timer; otherwise a server restart lets
  # late answers through while the browser countdown is already at zero.
  defp restore_expired_question(%Game{status: "active", current_question_index: index} = game) do
    case Enum.at(game.questions, index) do
      nil ->
        game

      question ->
        if remaining_question_time_ms(game, question) == 0 do
          case Game.reveal_current_question(game, Game.host_token(game)) do
            {:ok, revealed_game} -> revealed_game
            {:error, _reason} -> game
          end
        else
          game
        end
    end
  end

  defp restore_expired_question(%Game{} = game), do: game

  defp remaining_question_time_ms(game, question) do
    total_ms = max(Map.get(question, "time_limit", 20), 1) * 1000

    elapsed_ms =
      case game.question_started_at do
        %DateTime{} = started_at ->
          max(DateTime.diff(DateTime.utc_now(), started_at, :millisecond), 0)

        _ ->
          0
      end

    max(total_ms - elapsed_ms, 0)
  end

  defp schedule_question_timer(%Game{status: "active", current_question_index: index} = game) do
    question = Enum.at(game.questions, index)

    if question do
      timeout_ms = remaining_question_time_ms(game, question)
      timer_ref = Process.send_after(self(), {:question_timeout, index}, timeout_ms)
      Game.with_question_timer_ref(game, timer_ref)
    else
      Game.with_question_timer_ref(game, nil)
    end
  end

  defp schedule_question_timer(%Game{} = game) do
    Game.with_question_timer_ref(game, nil)
  end

  # Schedule auto-advance: fires @auto_advance_ms after reveal
  # Prevents game from freezing if host disconnects mid-game
  defp schedule_auto_advance_timer(%Game{status: "reveal", current_question_index: index} = game) do
    timer_ref = Process.send_after(self(), {:auto_advance, index}, @auto_advance_ms)
    %{game | question_timer_ref: timer_ref}
  end

  defp schedule_auto_advance_timer(%Game{} = game), do: game

  defp schedule_cleanup_timer(%Game{status: status} = game) do
    timeout_ms =
      case status do
        "finished" -> @finished_cleanup_ms
        "active" -> @active_cleanup_ms
        "reveal" -> @active_cleanup_ms
        _ -> @waiting_cleanup_ms
      end

    timer_ref = :erlang.start_timer(timeout_ms, self(), :session_cleanup)
    Game.with_cleanup_timer_ref(game, timer_ref)
  end

  defp cancel_timer(nil), do: :ok

  defp cancel_timer(timer_ref) do
    _ = Process.cancel_timer(timer_ref)
    :ok
  end
end
