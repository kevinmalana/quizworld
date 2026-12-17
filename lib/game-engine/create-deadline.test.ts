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
