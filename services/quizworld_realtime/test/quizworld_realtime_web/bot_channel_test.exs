defmodule QuizworldRealtimeWeb.BotChannelTest do
  use ExUnit.Case, async: false
  import Phoenix.ChannelTest
  import Phoenix.ConnTest, except: [connect: 2, connect: 3]

  @endpoint QuizworldRealtimeWeb.Endpoint

  alias QuizworldRealtime.{BotToken, Games, TestGameStore}
  alias QuizworldRealtimeWeb.{BotChannel, BotSocket, GameChannel, UserSocket}

  setup do
    TestGameStore.reset()
    pin = "B" <> Integer.to_string(System.unique_integer([:positive]))

    {:ok, _, host_token} =
      Games.create_session(%{
        "pin" => pin,
        "host_id" => "host-1",
        "quiz_id" => "quiz-1",
        "room_policy" => "bots_allowed",
        "max_bots" => 2,
        "questions" => [
          %{
            "id" => "q1",
            "text" => "Capital of France?",
            "time_limit" => 20,
            "points" => 1_000,
            "order_index" => 0,
            "answers" => [
              %{"id" => "a1", "text" => "Paris", "is_correct" => true},
              %{
                "id" => "a2",
                "text" => "Lyon",
                "is_correct" => false,
                "why_wrong" => "Second city"
              }
            ]
          }
        ]
      })

    on_exit(fn ->
      case Registry.lookup(QuizworldRealtime.GameRegistry, pin) do
        [{pid, _}] -> DynamicSupervisor.terminate_child(QuizworldRealtime.GameSupervisor, pid)
        _ -> :ok
      end

      TestGameStore.delete_snapshot(pin)
    end)

    %{pin: pin, host_token: host_token}
  end

  test "BotSocket rejects invalid tokens and assigns unique jti-based socket IDs", %{
    pin: pin,
    host_token: host_token
  } do
    assert :error = connect(BotSocket, %{})
    assert :error = connect(BotSocket, %{"token" => "tampered"})

    {:ok, inv1} =
      Games.mint_bot_invite(pin, host_token, %{"role" => "bot_player", "label" => "A"})

    {:ok, inv2} =
      Games.mint_bot_invite(pin, host_token, %{"role" => "bot_player", "label" => "B"})

    {:ok, s1} = connect(BotSocket, %{"token" => inv1.bot_token})
    {:ok, s2} = connect(BotSocket, %{"token" => inv2.bot_token})
    assert BotSocket.id(s1) != BotSocket.id(s2)
  end

  test "bot_player plays full round, reconnects cleanly, and obeys rate limits", %{
    pin: pin,
    host_token: host_token
  } do
    {:ok, inv} =
      Games.mint_bot_invite(pin, host_token, %{
        "role" => "bot_player",
        "label" => "ClaudeBot",
        "model" => "claude-sonnet"
      })

    {:ok, bot_sock} = connect(BotSocket, %{"token" => inv.bot_token})
    assert {:error, %{reason: "pin_mismatch"}} = join(bot_sock, BotChannel, "bot_game:OTHER")

    {:ok, reply, bot_chan} = subscribe_and_join(bot_sock, BotChannel, "bot_game:" <> pin, %{})
    assert is_binary(reply.player_id)
    refute Map.has_key?(reply, :player_token)

    # Cross-role command rejected.
    ref = push(bot_chan, "cohost:commentary", %{"text" => "Not a cohost"})
    assert_reply(ref, :error, %{reason: "unsupported_bot_command"})

    {:ok, _} = Games.start_game(pin, host_token)
    assert_push("session:update", %{session: active_snap})
    assert active_snap.status == "active"
    refute Enum.any?(active_snap.current_question["answers"], &Map.has_key?(&1, "is_correct"))

    # Rate limit: 3rd command within 1 second is throttled.
    ref1 = push(bot_chan, "bot:answer", %{"answer_id" => "a1"})
    assert_reply(ref1, :ok, %{session: revealed})
    assert revealed.status == "reveal"

    ref2 = push(bot_chan, "unknown:event", %{})
    assert_reply(ref2, :error, %{reason: "rate_limited"})

    # Reconnecting mid-game reattaches cleanly to the same bot player_id.
    {:ok, bot_sock2} = connect(BotSocket, %{"token" => inv.bot_token})
    {:ok, rejoin_reply, _} = subscribe_and_join(bot_sock2, BotChannel, "bot_game:" <> pin, %{})
    assert rejoin_reply.player_id == reply.player_id
  end

  test "co_host receives PII-free updates and sends bounded 1/round commentary to host only", %{
    pin: pin,
    host_token: host_token
  } do
    {:ok, _, _p_tok, p_id} = Games.join_player(pin, %{"nickname" => "SecretStudent"})

    {:ok, _host_reply, _host_chan} =
      UserSocket
      |> socket("host", %{})
      |> subscribe_and_join(GameChannel, "game:" <> pin, %{"host_token" => host_token})

    {:ok, inv} =
      Games.mint_bot_invite(pin, host_token, %{"role" => "co_host", "label" => "StageAI"})

    {:ok, co_sock} = connect(BotSocket, %{"token" => inv.bot_token})
    {:ok, join_reply, co_chan} = subscribe_and_join(co_sock, BotChannel, "bot_game:" <> pin, %{})

    encoded = Jason.encode!(join_reply.cohost_session)
    refute encoded =~ "SecretStudent"
    refute encoded =~ p_id

    # First commentary in waiting succeeds and arrives at host channel.
    ref1 = push(co_chan, "cohost:commentary", %{"text" => "Welcome to the arena!"})
    assert_reply(ref1, :ok, %{sent: true})
    assert_push("cohost:commentary", %{text: "Welcome to the arena!", label: "StageAI"})

    # Rejoining cannot bypass the 1/round lock.
    {:ok, co_sock2} = connect(BotSocket, %{"token" => inv.bot_token})
    {:ok, _r2, co_chan2} = subscribe_and_join(co_sock2, BotChannel, "bot_game:" <> pin, %{})
    ref2 = push(co_chan2, "cohost:commentary", %{"text" => "Spam attempt"})
    assert_reply(ref2, :error, %{reason: "already_commented_this_round"})

    # Oversized payload (>4 KiB) is rejected.
    big_ref = push(co_chan2, "cohost:commentary", %{"text" => String.duplicate("a", 5_000)})
    assert_reply(big_ref, :error, %{reason: "payload_too_large"})

    # Stale instance token is rejected on join.
    stale_token =
      BotToken.sign(%{pin: pin, game_instance_id: "stale-id", role: "co_host", label: "Old"})

    {:ok, stale_sock} = connect(BotSocket, %{"token" => stale_token})

    assert {:error, %{reason: "session_replaced"}} =
             join(stale_sock, BotChannel, "bot_game:" <> pin)
  end

  test "HTTP endpoints mint bot invites and extend reveal safely", %{
    pin: pin,
    host_token: host_token
  } do
    invite_conn =
      build_conn()
      |> post("/api/sessions/#{pin}/bots/invite", %{
        "host_token" => host_token,
        "role" => "co_host",
        "label" => "HttpCoHost"
      })

    body = json_response(invite_conn, 201)
    assert is_binary(body["bot_token"])
    assert body["role"] == "co_host"

    {:ok, _, p_tok, p_id} = Games.join_player(pin, %{"nickname" => "Player1"})
    {:ok, _} = Games.start_game(pin, host_token)
    {:ok, _} = Games.submit_answer(pin, p_id, p_tok, "a1", 500)

    ext_conn =
      build_conn()
      |> post("/api/sessions/#{pin}/extend_reveal", %{"host_token" => host_token})

    ext_body = json_response(ext_conn, 200)
    assert ext_body["session"]["reveal_extensions_used"] == 1
  end
end
