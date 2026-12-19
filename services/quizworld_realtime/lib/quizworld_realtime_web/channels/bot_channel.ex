defmodule QuizworldRealtimeWeb.BotChannel do
  @moduledoc """
  Rate-limited, instance-fenced Phoenix Channel for plugged-in AI bots:
  - `bot_player`: joins a `bots_allowed` / `bot_arena` room, receives standard
    player snapshots (zero answer leaks), and submits answers on the server clock.
  - `co_host`: subscribes to the strictly PII-free aggregate topic and may send
    bounded advisory commentary (max 400 chars, 1/round) during waiting/reveal.
  """

  use QuizworldRealtimeWeb, :channel

  alias QuizworldRealtime.Games

  @max_frame_bytes 4_096
  @rate_window_ms 1_000
  @max_messages_per_window 2
  @max_commentary_chars 400

  @impl true
  def join("bot_game:" <> pin, _payload, socket) do
    claims = socket.assigns.bot_claims

    if claims["pin"] != pin do
      {:error, %{reason: "pin_mismatch"}}
    else
      case claims["role"] do
        "bot_player" -> join_as_bot_player(pin, claims, socket)
        "co_host" -> join_as_cohost(pin, claims, socket)
        _ -> {:error, %{reason: "invalid_bot_role"}}
      end
    end
  end

  defp join_as_bot_player(pin, claims, socket) do
    bot_attrs = %{
      "nickname" => claims["label"],
      "avatar" => "🤖",
      "model" => claims["model"]
    }

    with {:ok, snapshot, player_token, player_id} <-
           Games.join_bot(pin, claims["game_instance_id"], bot_attrs),
         true <- snapshot.game_instance_id == claims["game_instance_id"] do
      Phoenix.PubSub.subscribe(QuizworldRealtime.PubSub, Games.topic(pin))
      Phoenix.PubSub.subscribe(QuizworldRealtime.PubSub, Games.player_topic(pin, player_id))

      next_socket =
        socket
        |> assign(:pin, pin)
        |> assign(:game_instance_id, snapshot.game_instance_id)
        |> assign(:bot_role, "bot_player")
        |> assign(:player_id, player_id)
        |> assign(:player_token, player_token)
        |> assign(:rate_bucket, new_bucket())

      {:ok, %{session: snapshot, player_id: player_id}, next_socket}
    else
      false -> {:error, %{reason: "session_replaced"}}
      {:error, reason} -> {:error, %{reason: to_string(reason)}}
    end
  end

  defp join_as_cohost(pin, claims, socket) do
    with {:ok, cohost_view} <- Games.cohost_snapshot(pin),
         true <- cohost_view.game_instance_id == claims["game_instance_id"] do
      Phoenix.PubSub.subscribe(QuizworldRealtime.PubSub, Games.cohost_topic(pin))

      next_socket =
        socket
        |> assign(:pin, pin)
        |> assign(:game_instance_id, cohost_view.game_instance_id)
        |> assign(:bot_role, "co_host")
        |> assign(:last_commentary_index, nil)
        |> assign(:rate_bucket, new_bucket())

      {:ok, %{cohost_session: cohost_view}, next_socket}
    else
      false -> {:error, %{reason: "session_replaced"}}
      {:error, reason} -> {:error, %{reason: to_string(reason)}}
    end
  end

  @impl true
  def handle_info({event, snapshot}, socket)
      when event in [:session_updated, :player_session_updated, :cohost_session_updated] and
             (not is_map_key(snapshot, :game_instance_id) or
                snapshot.game_instance_id != socket.assigns.game_instance_id) do
    {:stop, :normal, socket}
  end

  def handle_info(
        {:session_updated, %{status: status}},
        %{assigns: %{bot_role: "bot_player"}} = socket
      )
      when status in ["reveal", "finished"] do
    {:noreply, socket}
  end

  def handle_info({:session_updated, snapshot}, %{assigns: %{bot_role: "bot_player"}} = socket) do
    push(socket, "session:update", %{session: snapshot})
    {:noreply, socket}
  end

  def handle_info(
        {:player_session_updated, snapshot},
        %{assigns: %{bot_role: "bot_player"}} = socket
      ) do
    push(socket, "session:update", %{session: snapshot})
    {:noreply, socket}
  end

  def handle_info(
        {:cohost_session_updated, snapshot},
        %{assigns: %{bot_role: "co_host"}} = socket
      ) do
    push(socket, "cohost:update", %{cohost_session: snapshot})
    {:noreply, socket}
  end

  def handle_info(_other, socket), do: {:noreply, socket}

  @impl true
  def handle_in(
        "bot:answer",
        %{"answer_id" => answer_id} = payload,
        %{assigns: %{bot_role: "bot_player"}} = socket
      ) do
    with :ok <- check_payload_size(payload),
         {:ok, next_socket} <- check_rate_limit(socket) do
      case Games.submit_answer(
             next_socket.assigns.pin,
             next_socket.assigns.player_id,
             next_socket.assigns.player_token,
             answer_id,
             0
           ) do
        {:ok, snapshot} ->
          if snapshot.game_instance_id == next_socket.assigns.game_instance_id do
            {:reply, {:ok, %{session: snapshot}}, next_socket}
          else
            {:stop, :normal, {:error, %{reason: "session_replaced"}}, next_socket}
          end

        {:error, reason} ->
          {:reply, {:error, %{reason: to_string(reason)}}, next_socket}
      end
    else
      {:error, reason, next_socket} ->
        {:reply, {:error, %{reason: to_string(reason)}}, next_socket}

      {:error, reason} ->
        {:reply, {:error, %{reason: to_string(reason)}}, socket}
    end
  end

  def handle_in(
        "cohost:commentary",
        %{"text" => text} = payload,
        %{assigns: %{bot_role: "co_host"}} = socket
      ) do
    with :ok <- check_payload_size(payload),
         {:ok, next_socket} <- check_rate_limit(socket),
         {:ok, view} <- Games.cohost_snapshot(next_socket.assigns.pin),
         true <- view.game_instance_id == next_socket.assigns.game_instance_id,
         true <- view.status in ["waiting", "reveal"] do
      round_key = {view.status, view.current_question_index}

      if next_socket.assigns.last_commentary_index == round_key do
        {:reply, {:error, %{reason: "already_commented_this_round"}}, next_socket}
      else
        cleaned = text |> to_string() |> String.trim() |> String.slice(0, @max_commentary_chars)

        if cleaned == "" do
          {:reply, {:error, %{reason: "empty_commentary"}}, next_socket}
        else
          event = %{
            game_instance_id: view.game_instance_id,
            question_index: view.current_question_index,
            label: next_socket.assigns.bot_claims["label"],
            text: cleaned
          }

          Phoenix.PubSub.broadcast(
            QuizworldRealtime.PubSub,
            Games.host_topic(next_socket.assigns.pin),
            {:cohost_commentary, event}
          )

          {:reply, {:ok, %{sent: true}}, assign(next_socket, :last_commentary_index, round_key)}
        end
      end
    else
      false ->
        {:reply, {:error, %{reason: "commentary_not_allowed_now"}}, socket}

      {:error, reason, next_socket} ->
        {:reply, {:error, %{reason: to_string(reason)}}, next_socket}

      {:error, reason} ->
        {:reply, {:error, %{reason: to_string(reason)}}, socket}
    end
  end

  def handle_in(_event, _payload, socket) do
    {:reply, {:error, %{reason: "unsupported_bot_command"}}, socket}
  end

  defp check_payload_size(payload) do
    if byte_size(Jason.encode!(payload)) <= @max_frame_bytes do
      :ok
    else
      {:error, :payload_too_large}
    end
  end

  defp new_bucket do
    {System.monotonic_time(:millisecond), 0}
  end

  defp check_rate_limit(socket) do
    now = System.monotonic_time(:millisecond)
    {window_start, count} = socket.assigns[:rate_bucket] || {now, 0}

    cond do
      now - window_start >= @rate_window_ms ->
        {:ok, assign(socket, :rate_bucket, {now, 1})}

      count < @max_messages_per_window ->
        {:ok, assign(socket, :rate_bucket, {window_start, count + 1})}

      true ->
        {:error, :rate_limited, socket}
    end
  end
end
