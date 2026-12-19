defmodule QuizworldRealtimeWeb.BotChannel do
  @moduledoc """
  Rate-limited, instance-fenced Phoenix Channel for plugged-in AI bots:
  - `bot_player`: joins a `bots_allowed` / `bot_arena` room (with idempotent
    reconnect by `jti`), receives standard player snapshots (zero answer leaks),
    and submits answers on the server clock.
  - `co_host`: subscribes to the strictly PII-free aggregate topic and may send
    bounded advisory commentary (max 400 chars, 1/round enforced on Game state)
    during waiting/reveal.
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
    # Subscribe before joining so transitions in the join window are never missed.
    Phoenix.PubSub.subscribe(QuizworldRealtime.PubSub, Games.topic(pin))

    bot_attrs = %{
      "nickname" => claims["label"],
      "avatar" => "🤖",
      "model" => claims["model"],
      "bot_jti" => claims["jti"]
    }

    with {:ok, snapshot, player_token, player_id} <-
           Games.join_bot(pin, claims["game_instance_id"], bot_attrs),
         true <- snapshot.game_instance_id == claims["game_instance_id"] do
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
    Phoenix.PubSub.subscribe(QuizworldRealtime.PubSub, Games.cohost_topic(pin))

    with {:ok, cohost_view} <- Games.cohost_snapshot(pin),
         true <- cohost_view.game_instance_id == claims["game_instance_id"] do
      next_socket =
        socket
        |> assign(:pin, pin)
        |> assign(:game_instance_id, cohost_view.game_instance_id)
        |> assign(:bot_role, "co_host")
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
  def handle_in(event, payload, socket) do
    case check_rate_limit(socket) do
      {:error, reason, next_socket} ->
        {:reply, {:error, %{reason: to_string(reason)}}, next_socket}

      {:ok, next_socket} ->
        case check_payload_size(payload) do
          :ok -> dispatch_command(event, payload, next_socket)
          {:error, reason} -> {:reply, {:error, %{reason: to_string(reason)}}, next_socket}
        end
    end
  end

  defp dispatch_command(
         "bot:answer",
         %{"answer_id" => answer_id},
         %{assigns: %{bot_role: "bot_player"}} = socket
       )
       when is_binary(answer_id) do
    case Games.submit_answer(
           socket.assigns.pin,
           socket.assigns.player_id,
           socket.assigns.player_token,
           answer_id,
           0
         ) do
      {:ok, snapshot} ->
        if snapshot.game_instance_id == socket.assigns.game_instance_id do
          {:reply, {:ok, %{session: snapshot}}, socket}
        else
          {:stop, :normal, {:error, %{reason: "session_replaced"}}, socket}
        end

      {:error, reason} ->
        {:reply, {:error, %{reason: to_string(reason)}}, socket}
    end
  end

  defp dispatch_command(
         "cohost:commentary",
         %{"text" => text},
         %{assigns: %{bot_role: "co_host"}} = socket
       )
       when is_binary(text) do
    cleaned = text |> String.trim() |> String.slice(0, @max_commentary_chars)

    if cleaned == "" do
      {:reply, {:error, %{reason: "empty_commentary"}}, socket}
    else
      case Games.post_cohost_commentary(
             socket.assigns.pin,
             socket.assigns.game_instance_id,
             socket.assigns.bot_claims["label"],
             cleaned
           ) do
        {:ok, result} ->
          {:reply, {:ok, result}, socket}

        {:error, :session_replaced} ->
          {:stop, :normal, {:error, %{reason: "session_replaced"}}, socket}

        {:error, reason} ->
          {:reply, {:error, %{reason: to_string(reason)}}, socket}
      end
    end
  end

  defp dispatch_command(_event, _payload, socket) do
    {:reply, {:error, %{reason: "unsupported_bot_command"}}, socket}
  end

  defp check_payload_size(payload) do
    case Jason.encode(payload) do
      {:ok, encoded} when byte_size(encoded) <= @max_frame_bytes -> :ok
      {:ok, _encoded} -> {:error, :payload_too_large}
      {:error, _reason} -> {:error, :invalid_payload}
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
