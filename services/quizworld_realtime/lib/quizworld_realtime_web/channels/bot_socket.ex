defmodule QuizworldRealtimeWeb.BotSocket do
  @moduledoc """
  Dedicated WebSocket endpoint for host-invited AI players and read-only
  co-host observers. Verifies a signed, instance-scoped BotToken before
  admitting the socket.
  """

  use Phoenix.Socket

  alias QuizworldRealtime.BotToken

  channel("bot_game:*", QuizworldRealtimeWeb.BotChannel)

  @impl true
  def connect(%{"token" => token}, socket, _connect_info) do
    case BotToken.verify(token) do
      {:ok, claims} ->
        {:ok, assign(socket, :bot_claims, claims)}

      {:error, _reason} ->
        :error
    end
  end

  def connect(_params, _socket, _connect_info), do: :error

  @impl true
  def id(socket) do
    claims = socket.assigns[:bot_claims] || %{}
    "bot:#{claims["pin"]}:#{claims["game_instance_id"]}:#{claims["role"]}"
  end
end
