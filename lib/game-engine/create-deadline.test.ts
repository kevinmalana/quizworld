import assert from 'node:assert/strict';
import test from 'node:test';
import { buildSync } from 'esbuild';
import { runInNewContext } from 'node:vm';

test('a cold lobby gets one bounded create attempt while room reads keep their normal deadline', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const bundle = buildSync({
    entryPoints: ['lib/game-engine/client.ts'], bundle: true, write: false, platform: 'browser',
    format: 'iife', globalName: 'client', define: {
      'process.env.NEXT_PUBLIC_GAME_ENGINE': '"phoenix"',
      'process.env.NEXT_PUBLIC_GAME_SERVICE_URL': '"https://fixture.invalid"',
    },
  });
  const requests: AbortSignal[] = [];
  const client: typeof import('./client') = runInNewContext(bundle.outputFiles[0].text + '\nclient', {
    AbortController, Headers, setTimeout, clearTimeout,
    fetch: (_: string, {signal}: {signal: AbortSignal}) => new Promise((resolve, reject) => {
      requests.push(signal);
      signal.addEventListener('abort', () => reject(signal.reason));
      if (requests.length === 1) setTimeout(() => resolve(Response.json({session:{pin:'001234'}})), 35_000);
    }),
  });
  const lobby = client.createPhoenixSession({quiz_id:'owned'}, 'fixture');
  const lookup = assert.rejects(client.fetchPhoenixSession('001234'));
  t.mock.timers.tick(15_000);
  await lookup;
  assert.equal(requests[1].aborted, true);
  const early = lobby.catch(() => null);
  t.mock.timers.tick(20_000);
  assert.equal((await early)?.session?.pin, '001234', 'lost the delayed lobby confirmation');
  const stalled = assert.rejects(client.createPhoenixSession({quiz_id:'owned'}, 'fixture'));
  t.mock.timers.tick(60_000);
  assert.equal(requests[2].aborted, true);
  await stalled;
  assert.equal(requests.length, 3, 'must not replay a create');
});

test('create distinguishes uncertain replies from definite refusals before saving credentials', async () => {
  const bundle = buildSync({
    entryPoints: ['lib/game-engine/host-launch.ts'], bundle: true, write: false, platform: 'browser',
    format: 'iife', globalName: 'host', define: {
      'process.env.NEXT_PUBLIC_GAME_ENGINE': '"phoenix"',
      'process.env.NEXT_PUBLIC_GAME_SERVICE_URL': '"https://fixture.invalid"',
    },
  });
  const writes: string[] = [];
  const storage = { setItem: (key: string) => writes.push(key) };
  let reply: Response;
  let attempts = 0;
  const host: typeof import('./host-launch') = runInNewContext(bundle.outputFiles[0].text + '\nhost', {
    AbortController, Headers, setTimeout, clearTimeout, window: { localStorage: storage, sessionStorage: storage },
    localStorage: storage, sessionStorage: storage, fetch: async () => { attempts++; return reply; },
  });
  const launch = (isCurrent = () => true) => host.launchHostedSession({
    payload: {quiz_id:'owned'}, authToken:'fixture', hostId:'alice', playAsHost:true, isCurrent,
  });
  const partial = { session:{pin:'001234'}, host_token:'fixture' };
  const replies = [
    Response.json({error:'500.json'}, {status:500}),
    Response.json({error:'Bad Gateway'}, {status:502}),
    Response.json({message:'Busy'}, {status:503}),
    Response.json({reason:'proxy_failure'}, {status:504}),
    Response.json({error:'unrecognized'}, {status:422}),
    Response.json({error:'unrecognized'}, {status:429}),
    new Response('not JSON', {status:502}),
    Response.json({error:'unavailable'}, {status:422}), Response.json({error:'timeout'}, {status:422}),
    Response.json({error:'Session not found.'}, {status:422}),
    Response.json({error:'Session not found.'}, {status:404}),
    Response.json(null, {status:201}), Response.json({}, {status:201}), Response.json(partial, {status:201}),
    Response.json({...partial,host_player:{player_id:'one'}}, {status:201}),
    Response.json({...partial,host_player:{player_id:'one',player_token:' '}}, {status:201}),
  ];
  for (reply of replies) {
    await assert.rejects(launch(), (error: {reason?: string}) => ['unavailable','timeout'].includes(error.reason ?? ''));
  }
  reply = Response.json({reason:'timeout'}, {status:504});
  await assert.rejects(launch(), { reason:'timeout' });
  const refusals = [
    [429, 'Too many requests. Please try again shortly.'],
    [404, 'Quiz not found.'], [401, 'Unauthorized'], [403, 'You do not have permission to host this quiz.'],
    [503, 'Quiz data is temporarily unavailable.'], [500, 'Supabase auth verification is not configured'],
    [422, 'Nickname is required.'], [422, 'quiz_id is required'],
  ] as const;
  for (const [status, message] of refusals) {
    reply = Response.json({error:message}, {status});
    await assert.rejects(launch(), { message });
  }
  reply = Response.json({error:'missing_config'}, {status:503});
  await assert.rejects(launch(), {message:'Quiz data is temporarily unavailable.'});
  reply = Response.json({...partial,host_player:{player_id:'one',player_token:'fixture'}}, {status:201});
  let current = true;
  const pending = launch(() => current);
  current = false;
  await assert.rejects(pending, /Host account changed/);
  assert.equal(attempts, replies.length + refusals.length + 3);
  assert.deepEqual(writes, []);
});
