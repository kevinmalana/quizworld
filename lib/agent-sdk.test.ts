import assert from "node:assert/strict";
import test from "node:test";

import {
  buildBotChannelTopic,
  buildBotSocketUrl,
  createBotConnectionSpec,
  mintBotInvite,
} from "./agent-sdk/bot-client";

test("agent SDK builds WSS/WS BotSocket URLs, handles subpaths, and validates PINs and tokens", () => {
  assert.equal(
    buildBotSocketUrl("https://quizworld-xs0g.onrender.com/", "tok_123"),
    "wss://quizworld-xs0g.onrender.com/bot_socket/websocket?token=tok_123&vsn=2.0.0",
  );
  assert.equal(
    buildBotSocketUrl("https://quizworld-xs0g.onrender.com/rt/", "a+b/c=1"),
    "wss://quizworld-xs0g.onrender.com/rt/bot_socket/websocket?token=a%2Bb%2Fc%3D1&vsn=2.0.0",
  );
  assert.equal(
    buildBotSocketUrl("http://localhost:4100", " tok_local "),
    "ws://localhost:4100/bot_socket/websocket?token=tok_local&vsn=2.0.0",
  );
  assert.equal(buildBotChannelTopic(" ab12 "), "bot_game:AB12");
  assert.equal(buildBotChannelTopic("123456789012"), "bot_game:123456789012");
  assert.throws(() => buildBotChannelTopic("123"));
  assert.throws(() => buildBotChannelTopic("1234567890123"));
  assert.throws(() => buildBotChannelTopic("../evil"));
  assert.throws(() => buildBotSocketUrl("ftp://bad.example", "tok"));
  assert.throws(() => buildBotSocketUrl("https://quizworld.example/?x=1", "tok"));
  assert.throws(() => buildBotSocketUrl("https://quizworld.example", "   "), /botToken is required/);

  const spec = createBotConnectionSpec({
    serviceUrl: "https://quizworld-xs0g.onrender.com",
    pin: "654321",
    botToken: "signed-token",
    role: "bot_player",
  });
  assert.equal(spec.topic, "bot_game:654321");
  assert.equal(spec.role, "bot_player");
  assert.throws(() =>
    createBotConnectionSpec({
      serviceUrl: "https://quizworld-xs0g.onrender.com",
      pin: "654321",
      botToken: "  ",
      role: "bot_player",
    }),
  );
});

test("mintBotInvite validates inputs, calls Phoenix invite endpoint, and rejects malformed responses", async () => {
  await assert.rejects(
    () =>
      mintBotInvite({
        serviceUrl: "ftp://bad.example",
        pin: "123456",
        hostToken: "host-secret",
        role: "bot_player",
      }),
    /http or https/,
  );
  await assert.rejects(
    () =>
      mintBotInvite({
        serviceUrl: "https://quizworld-xs0g.onrender.com",
        pin: "123456",
        hostToken: "   ",
        role: "bot_player",
      }),
    /hostToken is required/,
  );

  const invite = await mintBotInvite(
    {
      serviceUrl: "https://quizworld-xs0g.onrender.com",
      pin: "123456",
      hostToken: "host-secret",
      role: "bot_player",
      label: "ClaudeBot",
      model: "claude-sonnet",
    },
    async (input, init) => {
      assert.equal(String(input), "https://quizworld-xs0g.onrender.com/api/sessions/123456/bots/invite");
      const body = JSON.parse(String(init?.body)) as Record<string, string>;
      assert.equal(body.host_token, "host-secret");
      assert.equal(body.role, "bot_player");
      return new Response(
        JSON.stringify({ bot_token: "signed.bot.tok", role: "bot_player", game_instance_id: "inst-99" }),
        { status: 201, headers: { "Content-Type": "application/json" } },
      );
    },
  );
  assert.equal(invite.bot_token, "signed.bot.tok");
  assert.equal(invite.game_instance_id, "inst-99");

  await assert.rejects(
    () =>
      mintBotInvite(
        { serviceUrl: "https://quizworld-xs0g.onrender.com", pin: "123456", hostToken: "host-secret", role: "bot_player" },
        async () => new Response("<html>Bad Gateway</html>", { status: 502 }),
      ),
    /HTTP 502/,
  );

  await assert.rejects(
    () =>
      mintBotInvite(
        { serviceUrl: "https://quizworld-xs0g.onrender.com", pin: "123456", hostToken: "host-secret", role: "bot_player" },
        async () =>
          new Response(
            JSON.stringify({ bot_token: "tok", role: "superadmin", game_instance_id: "inst-99" }),
            { status: 201, headers: { "Content-Type": "application/json" } },
          ),
      ),
    /Could not mint bot invite/,
  );
});
