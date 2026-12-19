defmodule QuizworldRealtime.BotToken do
  @moduledoc """
  Signs and verifies host-minted tokens scoped to a specific live room PIN,
  immutable `game_instance_id`, and bot role (`"bot_player"` or `"co_host"`).
  """

  @salt "quizworld_bot_token_v1"
  @max_age_seconds 7_200

  @valid_roles ["bot_player", "co_host"]

  def sign(%{pin: pin, game_instance_id: instance_id, role: role} = claims)
      when is_binary(pin) and is_binary(instance_id) and role in @valid_roles do
    payload = %{
      "pin" => pin,
      "game_instance_id" => instance_id,
      "role" => role,
      "label" => normalize_label(Map.get(claims, :label) || Map.get(claims, "label")),
      "model" => normalize_model(Map.get(claims, :model) || Map.get(claims, "model"))
    }

    Phoenix.Token.sign(QuizworldRealtimeWeb.Endpoint, @salt, payload)
  end

  def verify(token) when is_binary(token) and token != "" do
    case Phoenix.Token.verify(QuizworldRealtimeWeb.Endpoint, @salt, token,
           max_age: @max_age_seconds
         ) do
      {:ok, %{"pin" => pin, "game_instance_id" => instance_id, "role" => role} = payload}
      when is_binary(pin) and is_binary(instance_id) and role in @valid_roles ->
        {:ok, payload}

      _ ->
        {:error, :invalid_bot_token}
    end
  end

  def verify(_), do: {:error, :invalid_bot_token}

  defp normalize_label(nil), do: "AI Bot"

  defp normalize_label(value) do
    trimmed = value |> to_string() |> String.trim() |> String.slice(0, 20)
    if trimmed == "", do: "AI Bot", else: trimmed
  end

  defp normalize_model(nil), do: nil

  defp normalize_model(value) do
    trimmed = value |> to_string() |> String.trim() |> String.slice(0, 60)
    if trimmed == "", do: nil, else: trimmed
  end
end
