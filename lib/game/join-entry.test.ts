import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { chromium, type Page } from '@playwright/test';

// Real React pages and Phoenix HTTP client. Only navigation and the network are local fixtures.
async function entry(t: TestContext, path: string) {
  const bundle = await build({
    stdin: { resolveDir: process.cwd(), loader: 'tsx', contents: `
      import { createRoot } from 'react-dom/client';
      import Home from './app/page';
      import Join from './app/join/page';
      window.calls = [];
      window.fetch = (url, init) => new Promise((resolve, reject) => {
        const reply = (body, status=200) => resolve(new Response(JSON.stringify(body), {status}));
        window.calls.push({url, init, reply});
        init.signal.addEventListener('abort', () => reject(new DOMException('Aborted','AbortError')));
      });
      createRoot(document.getElementById('root')).render(location.pathname==='/' ? <Home/> : <Join/>);
    ` },
    bundle: true, write: false, platform: 'browser', jsx: 'automatic',
    define: { 'process.env.NEXT_PUBLIC_GAME_ENGINE': '"phoenix"', 'process.env.NEXT_PUBLIC_GAME_SERVICE_URL': '"http://fixture.local"' },
    plugins: [{ name: 'router', setup(b) {
      b.onResolve({filter: /\.css$/}, a => ({path: a.path, namespace: 'css'}));
      b.onLoad({filter: /.*/, namespace: 'css'}, () => ({contents: '', loader: 'js'}));
      b.onResolve({filter: /^next\/(link|navigation)$/}, a => ({path: a.path, namespace: 'fixture'}));
      b.onLoad({filter: /.*/, namespace: 'fixture'}, a => ({resolveDir: process.cwd(), loader: 'jsx', contents:
        a.path === 'next/link' ? `export default function Link({href, children}) {return <a href={href}>{children}</a>}` : `
          window.destinations = [];
          const navigate = href => window.destinations.push(href);
          const router = {push:navigate, replace:navigate};
          export const useRouter = () => router;
          export const useSearchParams = () => new URLSearchParams(location.search);`
      }));
    }}],
  });
  const browser = await chromium.launch();
  const errors: string[] = [];
  t.after(async () => { await browser.close(); assert.deepEqual(errors, []); });
  const page = await browser.newPage({viewport: {width: 320, height: 720}, hasTouch: true});
  page.setDefaultTimeout(3500);
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/*', r => r.request().isNavigationRequest() ?
    r.fulfill({contentType: 'text/html', body: '<div id="root"></div>'}) : r.abort());
  await page.goto('http://fixture.local' + path);
  await page.addScriptTag({content: bundle.outputFiles[0].text});
  await page.locator('input').first().waitFor();
  return page;
}

async function paste(page: Page, index: number, text: string) {
  await page.locator('.join-digit-input').nth(index).evaluate((el, value) => {
    const data = new DataTransfer(); data.setData('text/plain', value);
    el.dispatchEvent(new ClipboardEvent('paste', {clipboardData: data, bubbles: true, cancelable: true}));
  }, text);
}
const value = (page: Page) => page.locator('.join-digit-input').evaluateAll(cells => cells.map(el => (el as HTMLInputElement).value).join(''));

test('home accepts grouped PINs and rejects malformed or overlong input without truncating', async t => {
  const page = await entry(t, '/');
  for (const input of ['123 456', ' 00-1 ab2 ', '123456789', '12!456']) {
    await page.fill('#home-pin', input);
    await page.press('#home-pin', 'Enter');
  }
  assert.deepEqual(await page.evaluate('window.destinations'), ['/join?pin=123456', '/join?pin=001AB2']);
});

test('whole PIN replaces filled cells from any position, short paste patches only its range', async t => {
  const page = await entry(t, '/join?pin=123456');
  await paste(page, 2, '987 654');
  assert.equal(await value(page), '987654');
  await paste(page, 1, 'ab');
  assert.equal(await value(page), '9AB654');
  await paste(page, 5, '1234567');
  assert.equal(await value(page), '9AB654');
  assert.ok(await page.getByRole('alert').isVisible());
  await page.locator('.join-digit-input').first().press('Enter');
  assert.equal(await page.evaluate('window.calls.length'), 1, 'only the automatic link lookup; a rejected paste must not submit the old room');
  assert.equal(await page.locator('.join-submit-btn').isDisabled(), true);
  await paste(page, 5, '001-abc');
  assert.equal(await value(page), '001ABC');
  assert.equal(await page.getByRole('alert').count(), 0);
});

test('changing rooms retains the draft and locks changes while the join is outstanding', async t => {
  const page = await entry(t, '/join?pin=001-234');
  // The PIN from the link is looked up straight away, no second "Enter Game".
  assert.match(await page.evaluate<string>('window.calls[0].url'), /sessions\/001234$/);
  await page.evaluate(`window.calls[0].reply({session:{status:'waiting'}})`);
  const nickname = page.getByLabel('Nickname');
  await nickname.fill('Sam');
  const fox = page.getByRole('button', {name:'Fox'});
  await fox.click();
  const change = page.getByRole('button', {name:'Change PIN'});
  assert.equal(await change.count(), 1);
  await change.click();
  assert.equal(await page.evaluate('document.activeElement.getAttribute("aria-label")'), 'PIN character 1');
  await paste(page, 0, '234567');
  await page.locator('.join-submit-btn').click();
  await page.evaluate(`window.calls[1].reply({session:{status:'waiting'}})`);
  assert.equal(await nickname.inputValue(), 'Sam');
  assert.equal(await fox.getAttribute('aria-pressed'), 'true');
  await nickname.press('Enter');
  assert.equal(await change.isDisabled(), true);
  assert.equal(await nickname.isDisabled(), true);
  assert.equal(await fox.isDisabled(), true);
  assert.match(await page.evaluate<string>('window.calls[2].url'), /sessions\/234567\/join$/);
  await page.evaluate(`window.calls[2].reply({reason:'game_full'},409)`);
  await page.getByText(/This game is full/).waitFor();
  assert.equal(await change.isEnabled(), true);
  assert.equal(await page.evaluate('window.calls.length'), 3);
});

test('slow lookup is single-flight, editable and cannot overwrite a newer room', async t => {
  const page = await entry(t, '/join?pin=123456');
  const first = page.locator('.join-digit-input').first();
  await first.press('Enter'); await first.press('Enter');
  assert.equal(await page.evaluate('window.calls.length'), 1);
  await paste(page, 0, '654321');
  assert.equal(await page.locator('.join-submit-btn').isEnabled(), true);
  await first.press('Enter');
  await page.evaluate(`window.calls[1].reply({session:{status:'waiting'}})`);
  await page.getByText(/Game 654321/).waitFor();
  await page.evaluate(`window.calls[0].reply({reason:'not_found'},404)`);
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  assert.equal(await page.getByRole('alert').count(), 0);
  assert.equal(await page.getByText(/Game 654321/).count(), 1);
});

test('manual presentation codes and explicit game links stay distinct', async t => {
  const page = await entry(t, '/join?pin=ABCDEF');
  assert.match(await page.evaluate<string>('window.calls[0].url'), /sessions\/ABCDEF$/);
  await page.evaluate(`window.calls[0].reply({reason:'not_found'},404)`);
  await page.getByRole('alert').waitFor();
  await paste(page, 0, 'ghijkl');
  await page.locator('.join-submit-btn').click();
  assert.deepEqual(await page.evaluate('window.destinations'), ['/present/join?code=GHIJKL']);
});
test('slow lookup offers a manual retry without replay or lost input', async t => {
  const page = await entry(t, '/join');
  await page.clock.install();
  const submit = page.locator('.join-submit-btn');
  await paste(page, 0, '123456');
  await submit.click();
  await page.clock.fastForward(3500);
  await page.getByRole('status').waitFor();
  await page.clock.fastForward(16000);
  await page.getByRole('alert').waitFor();
  assert.equal(await value(page), '123456');
  assert.equal(await page.evaluate('window.calls.length'), 1);
  assert.equal(await page.getByRole('status').count(), 0);
  await submit.click();
  assert.equal(await page.evaluate('window.calls.length'), 2);
  await page.evaluate(`window.calls[1].reply({session:{status:'waiting'}})`);
  await page.getByLabel('Nickname').waitFor();
});

test('a PIN from the home page or a shared link goes straight to the nickname step', async t => {
  const page = await entry(t, '/join?pin=ab-12cd');
  assert.equal(await page.evaluate('window.calls.length'), 1);
  assert.match(await page.evaluate<string>('window.calls[0].url'), /sessions\/AB12CD$/);
  assert.equal(await page.locator('.join-submit-btn').innerText(), 'Finding...');
  await page.evaluate(`window.calls[0].reply({session:{status:'waiting'}})`);
  await page.getByLabel('Nickname').waitFor();
  assert.equal(await page.evaluate('window.calls.length'), 1);
});

test('a link to a missing game stays on the PIN step with the PIN kept for editing', async t => {
  const page = await entry(t, '/join?pin=123456');
  await page.evaluate(`window.calls[0].reply({reason:'not_found'},404)`);
  await page.getByText(/Game not found/).waitFor();
  assert.equal(await value(page), '123456');
  assert.equal(await page.locator('.join-submit-btn').isEnabled(), true);
});
