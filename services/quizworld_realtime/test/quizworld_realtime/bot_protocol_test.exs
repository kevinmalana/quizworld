defmodule QuizworldRealtime.BotProtocolTest do
  use ExUnit.Case, async: false

  alias QuizworldRealtime.{BotToken, Game, Games, TestGameStore}

  defp base_questions do
    [
      %{
        "id" => "q1",
        "text" => "Which AWS storage class gives 11 nines durability?",
        "time_limit" => 20,
        "points" => 1000,
        "order_index" => 0,
        "answers" => [
          %{"id" => "a1", "text" => "S3 Standard", "is_correct" => true},
          %{
            "id" => "a2",
            "text" => "EBS gp3",
            "is_correct" => false,
            "why_wrong" => "EBS volumes are block storage in one AZ, not 11-nines object storage."
          }
        ]
      }
    ]
  end

  test "default no_bots rooms hard-reject bot joins and bot_player invites" do
    pin = "NOBOT#{System.unique_integer([:positive])}"

    {:ok, _snap, host_token} =
      Games.create_session(%{
        "pin" => pin,
        "host_id" => "host-1",
        "quiz_id" => "quiz-1",
        "questions" => base_questions()
      })

    assert {:error, :bots_not_allowed} =
             Games.mint_bot_invite(pin, host_token, %{
               "role" => "bot_player",
               "label" => "Claude"
             })

    # Read-only PII-free co_host invite is permitted even in no_bots rooms.
    assert {:ok, %{bot_token: token, role: "co_host", game_instance_id: instance_id}} =
             Games.mint_bot_invite(pin, host_token, %{"role" => "co_host", "label" => "CoHost"})

    assert {:ok, %{"pin" => ^pin, "game_instance_id" => ^instance_id, "role" => "co_host"}} =
             BotToken.verify(token)

    assert {:error, :bots_not_allowed} =
             Games.join_bot(pin, instance_id, %{"nickname" => "RogueBot"})

    TestGameStore.delete_snapshot(pin)
  end

  test "bots_allowed rooms admit badged bots, hide active answers, and emit finished misses" do
    pin = "BOTOK#{System.unique_integer([:positive])}"

    {:ok, _snap, host_token} =
      Games.create_session(%{
        "pin" => pin,
        "host_id" => "host-1",
        "quiz_id" => "quiz-1",
        "room_policy" => "bots_allowed",
        "max_bots" => 1,
        "questions" => base_questions()
      })

    assert {:ok, %{bot_token: bot_token, game_instance_id: instance_id}} =
             Games.mint_bot_invite(pin, host_token, %{
               "role" => "bot_player",
               "label" => "ClaudeBot",
               "model" => "claude-sonnet"
             })

    assert {:ok, %{"pin" => ^pin, "game_instance_id" => ^instance_id}} =
             BotToken.verify(bot_token)

    {:ok, _, human_token, human_id} = Games.join_player(pin, %{"nickname" => "AlicePrivate"})

    {:ok, bot_snap, bot_player_token, bot_id} =
      Games.join_bot(pin, instance_id, %{"nickname" => "ClaudeBot", "model" => "claude-sonnet"})

    assert bot_snap.room_policy == "bots_allowed"
    assert Enum.any?(bot_snap.players, &(&1.id == bot_id and &1.is_bot == true))

    # Respects max_bots cap and rejects stale instance IDs.
    assert {:error, :bot_limit_reached} =
             Games.join_bot(pin, instance_id, %{"nickname" => "SecondBot"})

    assert {:error, :session_replaced} =
             Games.join_bot(pin, "stale-instance", %{"nickname" => "StaleBot"})

    {:ok, active_host} = Games.start_game(pin, host_token)
    assert active_host.status == "active"

    # Active phase must strip why_wrong and is_correct from answers.
    active_answers = active_host.current_question["answers"]
    refute Enum.any?(active_answers, &Map.has_key?(&1, "why_wrong"))
    refute Enum.any?(active_answers, &Map.has_key?(&1, "is_correct"))

    # Human picks wrong, bot picks right -> auto-reveals.
    {:ok, _} = Games.submit_answer(pin, human_id, human_token, "a2", 400)
    {:ok, revealed_bot} = Games.submit_answer(pin, bot_id, bot_player_token, "a1", 500)
    assert revealed_bot.status == "reveal"

    # Reveal exposes why_wrong distractor note.
    wrong_opt = Enum.find(revealed_bot.current_question["answers"], &(&1["id"] == "a2"))
    assert wrong_opt["why_wrong"] =~ "block storage"

    # Co-host snapshot contains aggregate accuracy and ZERO player nicknames/IDs.
    {:ok, cohost} = Games.cohost_snapshot(pin)
    assert cohost.player_count == 2
    assert cohost.bot_count == 1
    assert cohost.correct_pct == 50
    encoded_cohost = Jason.encode!(cohost)
    refute encoded_cohost =~ "AlicePrivate"
    refute encoded_cohost =~ human_id

    # Host can extend reveal up to 3 times.
    assert {:ok, _} = Games.extend_reveal(pin, host_token)
    assert {:ok, _} = Games.extend_reveal(pin, host_token)
    assert {:ok, _} = Games.extend_reveal(pin, host_token)
    assert {:error, :extension_limit_reached} = Games.extend_reveal(pin, host_token)

    # Advance to finished -> human gets own_missed_question_ids == ["q1"], bot gets [].
    {:ok, _} = Games.advance(pin, host_token)
    {:ok, finished_human} = Games.snapshot_for_role(pin, {:player, human_id})
    {:ok, finished_bot} = Games.snapshot_for_role(pin, {:player, bot_id})
    assert finished_human.own_missed_question_ids == ["q1"]
    assert finished_bot.own_missed_question_ids == []

    TestGameStore.delete_snapshot(pin)
  end

  test "Game.new defaults legacy/unknown room_policy safely to no_bots" do
    game =
      Game.new(%{
        "pin" => "123456",
        "host_id" => "h1",
        "quiz_id" => "q1",
        "room_policy" => "invalid_value",
        "questions" => []
      })

    assert game.room_policy == "no_bots"
    assert game.max_bots == 0
  end
end
