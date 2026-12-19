defmodule QuizworldRealtime.Game do
  @enforce_keys [:pin, :host_id, :host_token, :quiz_id, :questions, :created_at, :updated_at]
  defstruct [
    :pin,
    :instance_id,
    :host_id,
    :host_token,
    :quiz_id,
    :category,
    :created_at,
    :updated_at,
    :game_mode,
    :question_timer_ref,
    :cleanup_timer_ref,
    room_policy: "no_bots",
    max_bots: 0,
    reveal_extensions_used: 0,
    reveal_deadline_at: nil,
    cohost_commentary_rounds: MapSet.new(),
    status: "waiting",
    current_question_index: -1,
    question_started_at: nil,
    players: %{},
    questions: [],
    answers: %{},
    ready_player_ids: MapSet.new(),
    # Survival mode: set of eliminated player_ids
    eliminated: MapSet.new(),
    # Team Battle mode: teams map + player→team assignments
    teams: %{},
    team_assignments: %{},
    result_sync_status: nil,
    result_sync_attempts: 0,
    result_sync_ref: nil
  ]

  @max_players 200
  @max_reveal_extensions 3
  @reveal_window_seconds 15

  def new(attrs) do
    now = DateTime.utc_now()
    policy = normalize_room_policy(Map.get(attrs, "room_policy"))
    max_bots = normalize_max_bots(policy, Map.get(attrs, "max_bots"))

    %__MODULE__{
      pin: fetch_string(attrs, "pin"),
      instance_id: Map.get(attrs, "instance_id") || token(),
      host_id: fetch_string(attrs, "host_id"),
      host_token: token(),
      quiz_id: fetch_string(attrs, "quiz_id"),
      category: normalize_category(Map.get(attrs, "category")),
      questions: normalize_questions(Map.get(attrs, "questions", [])),
      game_mode: normalize_game_mode(Map.get(attrs, "game_mode")),
      room_policy: policy,
      max_bots: max_bots,
      created_at: now,
      updated_at: now,
      question_timer_ref: nil,
      cleanup_timer_ref: nil
    }
  end

  def snapshot(%__MODULE__{} = game), do: snapshot(game, :host, [])

  def snapshot(%__MODULE__{} = game, role), do: snapshot(game, role, [])

  def snapshot(%__MODULE__{} = game, role, opts) when is_list(opts) do
    cache = Keyword.get(opts, :round_cache)
    current_question = current_question(game)
    current_question_id = if current_question, do: current_question["id"], else: nil
    current_answers = Map.get(game.answers, current_question_id, %{})

    players = if cache, do: cache.players, else: sorted_public_players(game.players)
    quiz_meta = if cache, do: cache.quiz_meta, else: build_quiz_meta(game)

    ready_player_ids = if cache, do: cache.ready_player_ids, else: sorted_ready_player_ids(game)

    eliminated = if cache, do: cache.eliminated, else: MapSet.to_list(game.eliminated)
    scored_questions = if cache, do: cache.scored_questions, else: scored_questions(game)

    scored_question_count =
      if cache, do: cache.scored_question_count, else: length(scored_questions)

    include_option_counts? = game.status != "active" or host_role?(role)

    projected_question =
      project_current_question(
        current_question,
        current_answers,
        game.status,
        include_option_counts?
      )

    base = %{
      game_instance_id: game.instance_id,
      scored_question_count: scored_question_count,
      pin: game.pin,
      quiz_id: game.quiz_id,
      category: game.category,
      game_mode: game.game_mode || "classic",
      room_policy: Map.get(game, :room_policy, "no_bots"),
      max_bots: Map.get(game, :max_bots, 0),
      reveal_extensions_used: Map.get(game, :reveal_extensions_used, 0),
      reveal_deadline_at: Map.get(game, :reveal_deadline_at),
      quiz: quiz_meta,
      status: game.status,
      current_question_index: game.current_question_index,
      question_started_at: game.question_started_at,
      created_at: game.created_at,
      updated_at: game.updated_at,
      players: players,
      current_question: projected_question,
      ready_player_ids: ready_player_ids,
      # Survival mode
      eliminated: eliminated,
      alive_count: map_size(game.players) - MapSet.size(game.eliminated),
      # Team Battle mode
      teams: game.teams,
      team_assignments: game.team_assignments
    }

    attach_role_fields(base, game, role, current_answers, scored_questions, cache)
  end

  def round_cache(%__MODULE__{} = game) do
    scored = scored_questions(game)

    %{
      players: sorted_public_players(game.players),
      quiz_meta: build_quiz_meta(game),
      ready_player_ids: sorted_ready_player_ids(game),
      eliminated: MapSet.to_list(game.eliminated),
      scored_questions: scored,
      scored_question_count: length(scored),
      question_history: build_question_history(game),
      correct_counts: build_all_correct_counts(game, scored)
    }
  end

  defp host_role?(role), do: role in [:host, :host_player]

  defp sorted_public_players(players) do
    players
    |> Map.values()
    |> Enum.map(&Map.drop(&1, [:player_token, :bot_jti]))
    |> Enum.sort_by(& &1.joined_at, fn left, right ->
      DateTime.compare(left, right) != :gt
    end)
  end

  defp build_quiz_meta(game) do
    %{
      id: game.quiz_id,
      category: game.category,
      questions:
        Enum.map(game.questions, fn question ->
          %{
            "id" => question["id"],
            "order_index" => question["order_index"]
          }
        end)
    }
  end

  defp sorted_ready_player_ids(game) do
    game
    |> Map.get(:ready_player_ids, MapSet.new())
    |> MapSet.to_list()
    |> Enum.sort()
  end

  defp project_current_question(nil, _current_answers, _status, _include_counts?), do: nil

  defp project_current_question(question, _current_answers, status, false) do
    public_question(question, status)
  end

  defp project_current_question(question, current_answers, status, true) do
    counts_by_answer =
      current_answers
      |> Map.values()
      |> Enum.frequencies_by(& &1.answer_id)

    %{
      public_question(question, status)
      | "answers" =>
          Enum.map(question["answers"], fn answer ->
            answer
            |> public_answer(status)
            |> Map.put("count", Map.get(counts_by_answer, answer["id"], 0))
          end)
    }
  end

  defp scored_questions(game) do
    game.questions
    |> Enum.with_index()
    |> Enum.filter(fn {question, idx} ->
      question["question_type"] != "poll" and
        (idx < game.current_question_index or
           (game.status in ["reveal", "finished"] and idx == game.current_question_index))
    end)
  end

  defp build_question_history(game) do
    game.questions
    |> Enum.with_index()
    |> Enum.filter(fn {_q, idx} ->
      idx < game.current_question_index or
        (game.status == "finished" and idx == game.current_question_index)
    end)
    |> Enum.map(fn {question, idx} ->
      question_answers = Map.get(game.answers, question["id"], %{})
      correct_answer = Enum.find(question["answers"] || [], &Map.get(&1, "is_correct", false))

      %{
        "index" => idx,
        "question_id" => question["id"],
        "question_type" => question["question_type"],
        "text" => question["text"],
        "correct_answer_id" => if(correct_answer, do: correct_answer["id"], else: nil),
        "correct_answer_text" => if(correct_answer, do: correct_answer["text"], else: nil),
        "time_limit" => question["time_limit"],
        "points" => question["points"],
        "responses" =>
          Enum.map(question_answers, fn {pid, row} ->
            player = Map.get(game.players, pid)

            %{
              "player_id" => pid,
              "nickname" => if(player, do: player.nickname, else: "Unknown"),
              "avatar" => if(player, do: Map.get(player, :avatar), else: nil),
              "is_bot" => if(player, do: Map.get(player, :is_bot, false), else: false),
              "answer_id" => row.answer_id,
              "is_correct" => row.is_correct,
              "points_awarded" => row.points_awarded,
              "response_time_ms" => row.response_time_ms
            }
          end)
      }
    end)
  end

  defp build_all_correct_counts(game, scored_questions) do
    initial = Map.new(game.players, fn {pid, _player} -> {pid, 0} end)

    Enum.reduce(scored_questions, initial, fn {question, _idx}, acc ->
      question_answers = Map.get(game.answers, question["id"], %{})

      Enum.reduce(question_answers, acc, fn {pid, row}, inner_acc ->
        if row.is_correct == true and Map.has_key?(inner_acc, pid) do
          Map.update!(inner_acc, pid, &(&1 + 1))
        else
          inner_acc
        end
      end)
    end)
  end

  defp attach_role_fields(base, game, role, current_answers, scored_questions, cache)
       when role in [:host, :host_player] do
    question_history = if cache, do: cache.question_history, else: build_question_history(game)

    correct_counts =
      if cache, do: cache.correct_counts, else: build_all_correct_counts(game, scored_questions)

    projected_answers =
      current_answers
      |> Map.values()
      |> Enum.map(
        &Map.take(&1, [:player_id, :answer_id, :response_time_ms, :is_correct, :points_awarded])
      )

    base
    |> Map.put(:correct_counts, correct_counts)
    |> Map.put(:current_answers, projected_answers)
    |> Map.put(:question_history, question_history)
  end

  defp attach_role_fields(
         base,
         game,
         {:player, player_id},
         current_answers,
         scored_questions,
         cache
       ) do
    own_answers =
      case Map.get(current_answers, player_id) do
        nil ->
          []

        row ->
          row
          |> Map.take([:player_id, :answer_id, :response_time_ms, :is_correct, :points_awarded])
          |> shape_player_answer(game.status)
          |> List.wrap()
      end

    player_correct_counts =
      cond do
        cache ->
          Map.take(cache.correct_counts, [player_id])

        Map.has_key?(game.players, player_id) ->
          count =
            Enum.count(scored_questions, fn {question, _idx} ->
              get_in(game.answers, [question["id"], player_id, :is_correct]) == true
            end)

          %{player_id => count}

        true ->
          %{}
      end

    player_snapshot =
      base
      |> Map.put(:current_answers, own_answers)
      |> Map.put(:correct_counts, player_correct_counts)

    if game.status == "finished" do
      missed =
        for {question, _idx} <- scored_questions,
            is_binary(question["id"]),
            get_in(game.answers, [question["id"], player_id, :is_correct]) != true do
          question["id"]
        end

      Map.put(player_snapshot, :own_missed_question_ids, missed)
    else
      player_snapshot
    end
  end

  defp attach_role_fields(base, _game, _public, _current_answers, _scored_questions, _cache) do
    base
  end

  def cohost_snapshot(%__MODULE__{} = game) do
    current_question = current_question(game)
    current_question_id = if current_question, do: current_question["id"], else: nil
    current_answers = Map.get(game.answers, current_question_id, %{})

    question_summary =
      if current_question do
        counts =
          current_answers
          |> Map.values()
          |> Enum.frequencies_by(& &1.answer_id)

        answers =
          Enum.map(current_question["answers"] || [], fn answer ->
            base = %{"id" => answer["id"], "text" => answer["text"]}

            if game.status in ["reveal", "finished"] do
              base
              |> Map.put("is_correct", Map.get(answer, "is_correct", false))
              |> Map.put("count", Map.get(counts, answer["id"], 0))
            else
              base
            end
          end)

        %{
          "id" => current_question["id"],
          "text" => current_question["text"],
          "question_type" => current_question["question_type"],
          "answers" => answers
        }
      else
        nil
      end

    answered_count = map_size(current_answers)

    correct_pct =
      if game.status in ["reveal", "finished"] and answered_count > 0 and
           not is_nil(current_question) and current_question["question_type"] != "poll" do
        correct = current_answers |> Map.values() |> Enum.count(&(&1.is_correct == true))
        round(correct * 100 / answered_count)
      else
        nil
      end

    bot_count =
      game.players |> Map.values() |> Enum.count(&(Map.get(&1, :is_bot, false) == true))

    # Strictly PII-free aggregate view: zero nicknames, player IDs, or avatars.
    %{
      game_instance_id: game.instance_id,
      pin: game.pin,
      status: game.status,
      game_mode: game.game_mode || "classic",
      room_policy: Map.get(game, :room_policy, "no_bots"),
      reveal_extensions_used: Map.get(game, :reveal_extensions_used, 0),
      reveal_deadline_at: Map.get(game, :reveal_deadline_at),
      current_question_index: game.current_question_index,
      total_questions: length(game.questions),
      player_count: map_size(game.players),
      bot_count: bot_count,
      alive_count: map_size(game.players) - MapSet.size(game.eliminated),
      answered_count: answered_count,
      correct_pct: correct_pct,
      current_question: question_summary
    }
  end

  def snapshot_for_role(host_snapshot, role) when is_map(host_snapshot) do
    shape_snapshot(host_snapshot, role)
  end

  defp shape_snapshot(snapshot, :host), do: snapshot
  defp shape_snapshot(snapshot, :host_player), do: snapshot

  defp shape_snapshot(snapshot, {:player, player_id}) do
    own_answers =
      snapshot.current_answers
      |> Enum.filter(&(&1.player_id == player_id))
      |> Enum.map(&shape_player_answer(&1, snapshot.status))

    missed = missed_question_ids_from_history(snapshot, player_id)

    base =
      snapshot
      |> Map.put(:current_answers, own_answers)
      |> Map.put(:correct_counts, Map.take(snapshot.correct_counts, [player_id]))
      |> Map.delete(:question_history)
      |> hide_live_answer_counts()

    if is_list(missed) do
      Map.put(base, :own_missed_question_ids, missed)
    else
      base
    end
  end

  defp shape_snapshot(snapshot, _public) do
    snapshot
    |> Map.delete(:current_answers)
    |> Map.delete(:correct_counts)
    |> Map.delete(:question_history)
    |> hide_live_answer_counts()
  end

  defp missed_question_ids_from_history(
         %{status: "finished", question_history: history},
         player_id
       )
       when is_list(history) do
    history
    |> Enum.filter(fn entry ->
      entry["question_type"] != "poll" and is_binary(entry["question_id"]) and
        not Enum.any?(entry["responses"] || [], fn resp ->
          resp["player_id"] == player_id and resp["is_correct"] == true
        end)
    end)
    |> Enum.map(& &1["question_id"])
  end

  defp missed_question_ids_from_history(_snapshot, _player_id), do: nil

  defp shape_player_answer(answer, "active"), do: Map.take(answer, [:player_id, :answer_id])
  defp shape_player_answer(answer, _status), do: answer

  defp hide_live_answer_counts(%{status: "active", current_question: %{} = question} = snapshot) do
    answers = Enum.map(question["answers"] || [], &Map.delete(&1, "count"))
    Map.put(snapshot, :current_question, Map.put(question, "answers", answers))
  end

  defp hide_live_answer_counts(snapshot), do: snapshot

  def authorized_role(%__MODULE__{} = game, host_token, player_id, player_token)
      when is_binary(host_token) and is_binary(player_id) and is_binary(player_token) do
    with true <- secure_equal?(game.host_token, host_token),
         :ok <- ensure_player_token(game, player_id, player_token) do
      {:ok, :host_player}
    else
      _ -> {:error, :invalid_token}
    end
  end

  def authorized_role(%__MODULE__{} = game, host_token, _player_id, _player_token)
      when is_binary(host_token) do
    if secure_equal?(game.host_token, host_token),
      do: {:ok, :host},
      else: {:error, :invalid_token}
  end

  def authorized_role(%__MODULE__{} = game, _host_token, player_id, player_token)
      when is_binary(player_id) and is_binary(player_token) do
    case ensure_player_token(game, player_id, player_token) do
      :ok -> {:ok, {:player, player_id}}
      _ -> {:error, :invalid_token}
    end
  end

  def authorized_role(_game, _host_token, _player_id, _player_token), do: {:ok, :public}

  defp secure_equal?(left, right) when byte_size(left) == byte_size(right),
    do: Plug.Crypto.secure_compare(left, right)

  defp secure_equal?(_left, _right), do: false

  def verify_host(%__MODULE__{host_token: expected}, candidate)
      when is_binary(expected) and is_binary(candidate) do
    if secure_equal?(expected, candidate), do: :ok, else: {:error, :not_host}
  end

  def verify_host(_game, _candidate), do: {:error, :not_host}

  def host_token(%__MODULE__{} = game), do: game.host_token

  def join_player(%__MODULE__{status: status}, _attrs) when status != "waiting" do
    {:error, :session_closed}
  end

  def join_player(%__MODULE__{players: players}, _attrs)
      when map_size(players) >= @max_players do
    {:error, :game_full}
  end

  def join_player(%__MODULE__{} = game, attrs) do
    nickname = normalize_nickname(Map.get(attrs, "nickname"))

    cond do
      nickname == "" ->
        {:error, :invalid_player}

      nickname_taken?(game, nickname) ->
        {:error, :nickname_taken}

      true ->
        player_token = token()
        new_player_id = player_id()

        player = %{
          id: new_player_id,
          nickname: nickname,
          avatar: blank_to_nil(Map.get(attrs, "avatar")),
          score: 0,
          is_bot: false,
          player_token: player_token,
          joined_at: DateTime.utc_now()
        }

        {:ok, touch(%{game | players: Map.put(game.players, new_player_id, player)}),
         player_token, new_player_id}
    end
  end

  def join_bot(%__MODULE__{} = game, attrs) do
    bot_jti = blank_to_nil(Map.get(attrs, "bot_jti"))

    case find_bot_by_jti(game, bot_jti) do
      %{id: existing_id, player_token: existing_token} ->
        {:ok, game, existing_token, existing_id}

      nil ->
        admit_new_bot(game, attrs, bot_jti)
    end
  end

  defp find_bot_by_jti(_game, nil), do: nil

  defp find_bot_by_jti(%__MODULE__{players: players}, bot_jti) do
    players
    |> Map.values()
    |> Enum.find(fn player ->
      Map.get(player, :is_bot, false) == true and Map.get(player, :bot_jti) == bot_jti
    end)
  end

  defp admit_new_bot(%__MODULE__{status: status}, _attrs, _bot_jti) when status != "waiting" do
    {:error, :session_closed}
  end

  defp admit_new_bot(%__MODULE__{} = game, attrs, bot_jti) do
    policy = Map.get(game, :room_policy, "no_bots")
    max_bots = Map.get(game, :max_bots, 0)

    current_bots =
      game.players |> Map.values() |> Enum.count(&(Map.get(&1, :is_bot, false) == true))

    nickname = normalize_nickname(Map.get(attrs, "nickname"))

    cond do
      policy == "no_bots" or max_bots <= 0 ->
        {:error, :bots_not_allowed}

      map_size(game.players) >= @max_players ->
        {:error, :game_full}

      current_bots >= max_bots ->
        {:error, :bot_limit_reached}

      nickname == "" ->
        {:error, :invalid_player}

      nickname_taken?(game, nickname) ->
        {:error, :nickname_taken}

      true ->
        player_token = token()
        new_player_id = player_id()

        player = %{
          id: new_player_id,
          nickname: nickname,
          avatar: blank_to_nil(Map.get(attrs, "avatar")) || "🤖",
          score: 0,
          is_bot: true,
          bot_jti: bot_jti,
          agent_meta: %{
            label: nickname,
            model: blank_to_nil(Map.get(attrs, "model"))
          },
          player_token: player_token,
          joined_at: DateTime.utc_now()
        }

        {:ok, touch(%{game | players: Map.put(game.players, new_player_id, player)}),
         player_token, new_player_id}
    end
  end

  def record_cohost_commentary(%__MODULE__{status: status} = game)
      when status in ["waiting", "reveal"] do
    round_key = {status, game.current_question_index}
    rounds = Map.get(game, :cohost_commentary_rounds, MapSet.new())

    if MapSet.member?(rounds, round_key) do
      {:error, :already_commented_this_round}
    else
      next_game =
        game
        |> Map.put(:cohost_commentary_rounds, MapSet.put(rounds, round_key))
        |> touch()

      {:ok, next_game}
    end
  end

  def record_cohost_commentary(%__MODULE__{}), do: {:error, :commentary_not_allowed_now}

  def extend_reveal(%__MODULE__{} = game, host_token) do
    with :ok <- verify_host(game, host_token),
         :ok <- ensure_status(game, "reveal") do
      used = Map.get(game, :reveal_extensions_used, 0)

      if used >= @max_reveal_extensions do
        {:error, :extension_limit_reached}
      else
        now = DateTime.utc_now()

        base_deadline =
          case Map.get(game, :reveal_deadline_at) do
            %DateTime{} = dt ->
              if DateTime.compare(dt, now) == :gt, do: dt, else: now

            _ ->
              now
          end

        next_deadline = DateTime.add(base_deadline, @reveal_window_seconds, :second)

        next_game =
          game
          |> Map.put(:reveal_extensions_used, used + 1)
          |> Map.put(:reveal_deadline_at, next_deadline)
          |> touch()

        {:ok, next_game}
      end
    end
  end

  def start(%__MODULE__{} = game, host_token) do
    cond do
      host_token != game.host_token ->
        {:error, :not_host}

      game.status != "waiting" ->
        {:ok, game}

      game.questions == [] ->
        {:error, :no_questions}

      map_size(game.players) == 0 ->
        {:error, :no_players}

      true ->
        game_with_mode = init_game_mode(game)

        {:ok,
         touch(%{
           game_with_mode
           | status: "active",
             current_question_index: 0,
             question_started_at: DateTime.utc_now()
         })}
    end
  end

  # Initialise mode-specific state when the game starts
  defp init_game_mode(%__MODULE__{game_mode: "team"} = game) do
    player_ids = Map.keys(game.players)
    assign_teams(game, player_ids)
  end

  defp init_game_mode(%__MODULE__{} = game), do: game

  # Assign players to 2-4 balanced teams by round-robin
  defp assign_teams(%__MODULE__{} = game, player_ids) do
    team_defs = [
      %{id: "red", name: "Red Team", color: "#ef4444", emoji: "🔴"},
      %{id: "blue", name: "Blue Team", color: "#3b82f6", emoji: "🔵"},
      %{id: "green", name: "Green Team", color: "#22c55e", emoji: "🟢"},
      %{id: "yellow", name: "Yellow Team", color: "#eab308", emoji: "🟡"}
    ]

    # Use 2 teams for small games (<8 players), up to 4 for larger
    team_count =
      cond do
        length(player_ids) >= 16 -> 4
        length(player_ids) >= 8 -> 3
        true -> 2
      end

    active_teams = Enum.take(team_defs, team_count)

    teams =
      Enum.into(active_teams, %{}, fn t ->
        {t.id, Map.put(t, :score, 0)}
      end)

    team_assignments =
      player_ids
      |> Enum.with_index()
      |> Enum.into(%{}, fn {pid, idx} ->
        team = Enum.at(active_teams, rem(idx, team_count))
        {pid, team.id}
      end)

    %{game | teams: teams, team_assignments: team_assignments}
  end

  def submit_answer(
        %__MODULE__{} = game,
        player_id,
        player_token,
        answer_id,
        _client_response_time_ms
      ) do
    with :ok <- ensure_active(game),
         :ok <- ensure_not_eliminated(game, player_id),
         :ok <- ensure_player_token(game, player_id, player_token),
         {:ok, question} <- fetch_current_question(game),
         :ok <- ensure_answer_window_open(game, question),
         :ok <- ensure_answer_belongs_to_question(question, answer_id),
         :ok <- ensure_not_answered(game, question["id"], player_id) do
      response_time_ms =
        case game.question_started_at do
          %DateTime{} = started_at ->
            max(DateTime.diff(DateTime.utc_now(), started_at, :millisecond), 0)

          _ ->
            0
        end

      answer_row = %{
        player_id: player_id,
        answer_id: answer_id,
        response_time_ms: response_time_ms,
        submitted_at: DateTime.utc_now(),
        is_correct: false,
        points_awarded: 0
      }

      next_answers =
        Map.update(
          game.answers,
          question["id"],
          %{player_id => answer_row},
          fn question_answers ->
            Map.put(question_answers, player_id, answer_row)
          end
        )

      {:ok, touch(%{game | answers: next_answers})}
    end
  end

  def reveal_current_question(%__MODULE__{} = game, host_token) do
    with :ok <- ensure_host(game, host_token),
         :ok <- ensure_status(game, "active"),
         {:ok, question} <- fetch_current_question(game) do
      total_time_ms = max(Map.get(question, "time_limit", 20), 1) * 1000

      # 2026-08-13: Defensive — if a question has no `is_correct` answer
      # (malformed import, broken data, etc.), score the round with
      # `correct_answer_id = nil`. Previously, `Map.fetch!("id")` would raise,
      # crash the GenServer, force a DynamicSupervisor restart, and disconnect
      # all live players. Now we fail the reveal gracefully.
      correct_answer =
        question["answers"]
        |> Enum.find(fn answer -> Map.get(answer, "is_correct", false) end)

      correct_answer_id =
        case correct_answer do
          nil -> nil
          answer -> answer["id"]
        end

      if correct_answer_id == nil and question["question_type"] != "poll" do
        require Logger

        Logger.warning(
          "[Game #{game.pin}] Question " <>
            "#{question["id"] || "?"} has no is_correct answer; " <>
            "scoring skipped for this round"
        )
      end

      scored_rows =
        game.answers
        |> Map.get(question["id"], %{})
        |> Enum.into(%{}, fn {pid, row} ->
          # Eliminated players (survival) get 0 points but still recorded
          already_eliminated = MapSet.member?(game.eliminated, pid)

          is_correct =
            if question["question_type"] == "poll",
              do: nil,
              else: !already_eliminated and row.answer_id == correct_answer_id

          points_awarded =
            if is_correct do
              scaled =
                Map.get(question, "points", 1000) *
                  (0.5 +
                     0.5 *
                       max(
                         0.0,
                         1.0 - row.response_time_ms / total_time_ms
                       ))

              round(scaled)
            else
              0
            end

          {pid,
           row
           |> Map.put(:is_correct, is_correct)
           |> Map.put(:points_awarded, points_awarded)}
        end)

      # Update individual player scores
      next_players =
        Enum.reduce(game.players, %{}, fn {pid, player}, acc ->
          scored_points =
            scored_rows
            |> Map.get(pid, %{points_awarded: 0})
            |> Map.get(:points_awarded, 0)

          Map.put(acc, pid, %{player | score: player.score + scored_points})
        end)

      # Survival: eliminate players who answered wrong (or didn't answer)
      next_eliminated =
        if game.game_mode == "survival" and question["question_type"] != "poll" do
          alive_pids = Map.keys(game.players) |> Enum.reject(&MapSet.member?(game.eliminated, &1))

          newly_eliminated =
            Enum.filter(alive_pids, fn pid ->
              row = Map.get(scored_rows, pid)
              row == nil or !row.is_correct
            end)

          MapSet.union(game.eliminated, MapSet.new(newly_eliminated))
        else
          game.eliminated
        end

      # Team Battle: aggregate team scores from player scores this round
      next_teams =
        if game.game_mode == "team" and map_size(game.teams) > 0 do
          round_points_by_team =
            Enum.reduce(scored_rows, %{}, fn {pid, row}, acc ->
              team_id = Map.get(game.team_assignments, pid)

              if team_id do
                Map.update(acc, team_id, row.points_awarded, &(&1 + row.points_awarded))
              else
                acc
              end
            end)

          Enum.into(game.teams, %{}, fn {tid, team} ->
            round_pts = Map.get(round_points_by_team, tid, 0)
            {tid, %{team | score: team.score + round_pts}}
          end)
        else
          game.teams
        end

      reveal_deadline = DateTime.add(DateTime.utc_now(), @reveal_window_seconds, :second)

      next_game =
        %{
          game
          | status: "reveal",
            players: next_players,
            eliminated: next_eliminated,
            teams: next_teams,
            answers: Map.put(game.answers, question["id"], scored_rows)
        }
        |> Map.put(:reveal_extensions_used, 0)
        |> Map.put(:reveal_deadline_at, reveal_deadline)
        |> touch()

      {:ok, next_game}
    end
  end

  def reconnect_player(%__MODULE__{} = game, player_id, player_token) do
    with :ok <- ensure_player_token(game, player_id, player_token) do
      {:ok, snapshot(game, {:player, player_id})}
    end
  end

  def ready_player(%__MODULE__{} = game, player_id, player_token) do
    with :ok <- ensure_status(game, "waiting"),
         :ok <- ensure_player_token(game, player_id, player_token) do
      ready_player_ids =
        game
        |> Map.get(:ready_player_ids, MapSet.new())
        |> MapSet.put(player_id)

      {:ok, game |> Map.put(:ready_player_ids, ready_player_ids) |> touch()}
    end
  end

  def advance(%__MODULE__{} = game, host_token) do
    with :ok <- ensure_host(game, host_token),
         :ok <- ensure_status(game, "reveal") do
      last_question_index = length(game.questions) - 1

      # Survival: end game if fewer than 2 players remain alive
      # (need at least 2 alive to keep competing — 1 remaining = that player wins)
      alive_count =
        if game.game_mode == "survival" do
          game.players
          |> Map.keys()
          |> Enum.reject(&MapSet.member?(game.eliminated, &1))
          |> length()
        else
          999
        end

      if game.current_question_index >= last_question_index or
           (game.game_mode == "survival" and alive_count < 2) do
        {:ok,
         %{
           game
           | status: "finished",
             question_started_at: nil,
             result_sync_status: :pending
         }
         |> Map.put(:reveal_deadline_at, nil)
         |> touch()}
      else
        {:ok,
         %{
           game
           | status: "active",
             current_question_index: game.current_question_index + 1,
             question_started_at: DateTime.utc_now()
         }
         |> Map.put(:reveal_deadline_at, nil)
         |> touch()}
      end
    end
  end

  def with_question_timer_ref(%__MODULE__{} = game, timer_ref) do
    %{game | question_timer_ref: timer_ref}
  end

  def with_cleanup_timer_ref(%__MODULE__{} = game, timer_ref) do
    %{game | cleanup_timer_ref: timer_ref}
  end

  def for_persistence(%__MODULE__{} = game) do
    persisted_status =
      if game.result_sync_status == :in_flight, do: :pending, else: game.result_sync_status

    %{
      game
      | question_timer_ref: nil,
        cleanup_timer_ref: nil,
        result_sync_ref: nil,
        result_sync_status: persisted_status
    }
  end

  defp current_question(%__MODULE__{current_question_index: index, questions: questions})
       when index >= 0 do
    Enum.at(questions, index)
  end

  defp current_question(_), do: nil

  defp fetch_current_question(game) do
    case current_question(game) do
      nil -> {:error, :no_current_question}
      question -> {:ok, question}
    end
  end

  defp ensure_active(game), do: ensure_status(game, "active")

  defp ensure_status(%__MODULE__{status: status}, expected) when status == expected, do: :ok
  defp ensure_status(_, _), do: {:error, :invalid_state}

  defp ensure_host(%__MODULE__{host_token: host_token}, host_token), do: :ok
  defp ensure_host(_, _), do: {:error, :not_host}

  defp public_question(question, status) do
    %{
      "id" => question["id"],
      "text" => question["text"],
      "image_url" => Map.get(question, "image_url"),
      "video_url" => Map.get(question, "video_url"),
      "question_type" => question["question_type"],
      "time_limit" => question["time_limit"],
      "points" => question["points"],
      "order_index" => question["order_index"],
      "answers" =>
        Enum.map(question["answers"], fn answer ->
          public_answer(answer, status)
        end)
    }
  end

  defp public_answer(answer, status) do
    base = %{
      "id" => answer["id"],
      "text" => answer["text"],
      "image_url" => Map.get(answer, "image_url")
    }

    if status in ["reveal", "finished"] do
      revealed = Map.put(base, "is_correct", Map.get(answer, "is_correct", false))

      case Map.get(answer, "why_wrong") do
        note when is_binary(note) and note != "" -> Map.put(revealed, "why_wrong", note)
        _ -> revealed
      end
    else
      base
    end
  end

  defp ensure_player_exists(%__MODULE__{players: players}, player_id) do
    if Map.has_key?(players, player_id), do: :ok, else: {:error, :unknown_player}
  end

  defp ensure_not_eliminated(
         %__MODULE__{game_mode: "survival", eliminated: eliminated},
         player_id
       ) do
    if MapSet.member?(eliminated, player_id), do: {:error, :eliminated}, else: :ok
  end

  defp ensure_not_eliminated(%__MODULE__{}, _player_id), do: :ok

  defp ensure_player_token(%__MODULE__{} = game, player_id, player_token) do
    with :ok <- ensure_player_exists(game, player_id),
         %{player_token: ^player_token} <- Map.get(game.players, player_id) do
      :ok
    else
      nil -> {:error, :unknown_player}
      _ -> {:error, :invalid_player_token}
    end
  end

  defp ensure_answer_belongs_to_question(question, answer_id) do
    if Enum.any?(question["answers"], &(&1["id"] == answer_id)),
      do: :ok,
      else: {:error, :bad_answer}
  end

  defp ensure_not_answered(game, question_id, player_id) do
    if get_in(game.answers, [question_id, player_id]), do: {:error, :already_answered}, else: :ok
  end

  defp ensure_answer_window_open(%__MODULE__{question_started_at: nil}, _question),
    do: {:error, :answer_window_closed}

  defp ensure_answer_window_open(%__MODULE__{question_started_at: started_at}, question) do
    deadline =
      DateTime.add(started_at, max(Map.get(question, "time_limit", 20), 1), :second)

    if DateTime.compare(DateTime.utc_now(), deadline) == :gt do
      {:error, :answer_window_closed}
    else
      :ok
    end
  end

  defp normalize_questions(questions) do
    questions
    |> Enum.map(fn question ->
      question_type = normalize_question_type(Map.get(question, "question_type"))

      canonical_answers = Map.get(question, "answers", [])

      answers =
        if canonical_answers != [] do
          Enum.map(canonical_answers, fn answer ->
            %{
              "id" => fetch_string(answer, "id"),
              "text" => fetch_string(answer, "text"),
              "image_url" => Map.get(answer, "image_url"),
              "why_wrong" => blank_to_nil(Map.get(answer, "why_wrong")),
              "is_correct" => question_type != "poll" and Map.get(answer, "is_correct", false)
            }
          end)
        else
          if question_type == "true_false" do
            [
              %{
                "id" => blank_to_nil(fetch_string(question, "true_answer_id")) || "true",
                "text" => "True",
                "is_correct" =>
                  Map.get(question, "correct_answer") == "true" or
                    Map.get(question, "correct_answer") == true
              },
              %{
                "id" => blank_to_nil(fetch_string(question, "false_answer_id")) || "false",
                "text" => "False",
                "is_correct" =>
                  Map.get(question, "correct_answer") == "false" or
                    Map.get(question, "correct_answer") == false
              }
            ]
          else
            []
          end
        end

      %{
        "id" => fetch_string(question, "id"),
        "text" => fetch_string(question, "text"),
        "image_url" => Map.get(question, "image_url"),
        "video_url" => Map.get(question, "video_url"),
        "question_type" => question_type,
        "time_limit" => Map.get(question, "time_limit", 20),
        "points" => Map.get(question, "points", 1000),
        "order_index" => Map.get(question, "order_index") || Map.get(question, "order") || 0,
        "answers" => answers
      }
    end)
    |> Enum.sort_by(& &1["order_index"])
  end

  defp normalize_question_type("poll"), do: "poll"
  defp normalize_question_type("multiple_choice"), do: "multiple_choice"
  defp normalize_question_type("true_false"), do: "true_false"
  defp normalize_question_type(nil), do: "multiple_choice"
  defp normalize_question_type(_), do: "multiple_choice"

  defp fetch_string(map, key) do
    map
    |> Map.get(key)
    |> to_string()
  end

  defp blank_to_nil(value) when is_binary(value) do
    trimmed = String.trim(value)
    if trimmed == "", do: nil, else: trimmed
  end

  defp blank_to_nil(_value), do: nil

  defp player_id do
    "player_" <> Base.url_encode64(:crypto.strong_rand_bytes(9), padding: false)
  end

  defp normalize_nickname(value) when is_binary(value) do
    value
    |> String.trim()
    |> String.slice(0, 20)
  end

  defp normalize_nickname(_value), do: ""

  defp nickname_taken?(%__MODULE__{players: players}, nickname) do
    normalized = String.downcase(nickname)

    Enum.any?(players, fn {_id, player} ->
      player.nickname
      |> to_string()
      |> String.downcase() == normalized
    end)
  end

  defp normalize_game_mode("classic"), do: "classic"
  defp normalize_game_mode("survival"), do: "survival"
  defp normalize_game_mode("team"), do: "team"
  defp normalize_game_mode(_), do: "classic"

  defp normalize_room_policy("bots_allowed"), do: "bots_allowed"
  defp normalize_room_policy("bot_arena"), do: "bot_arena"
  defp normalize_room_policy(_), do: "no_bots"

  defp normalize_max_bots("no_bots", _requested), do: 0

  defp normalize_max_bots(policy, requested) do
    default = if policy == "bot_arena", do: 20, else: 5

    case requested do
      n when is_integer(n) and n > 0 -> min(n, 50)
      _ -> default
    end
  end

  defp normalize_category(nil), do: nil

  defp normalize_category(value) do
    trimmed = value |> to_string() |> String.trim()
    if trimmed == "", do: nil, else: trimmed
  end

  defp touch(%__MODULE__{} = game) do
    %{game | updated_at: DateTime.utc_now()}
  end

  defp token do
    :crypto.strong_rand_bytes(24)
    |> Base.url_encode64(padding: false)
  end
end
