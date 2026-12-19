import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { chromium } from '@playwright/test';

test('host loads summaries once, clears account state, launches without answer keys and records only successful lobbies', async t => {
  const code = await build({
    stdin: { resolveDir: process.cwd(), loader: 'tsx', contents: `
      import {createRoot} from 'react-dom/client';
      import Host from './app/host/page';
      const root=createRoot(document.getElementById('root'));
      window.identity='alice';window.reads=[];window.launches=[];window.routes=[];
      window.renderHost=id=>{window.identity=id;root.render(<Host/>)};
      window.renderHost('alice');` },
    bundle:true,write:false,platform:'browser',jsx:'automatic',
    define:{'process.env.NEXT_PUBLIC_GAME_ENGINE':'"phoenix"','process.env.NEXT_PUBLIC_GAME_SERVICE_URL':'"https://local.invalid"'},
    plugins:[{name:'host-transport',setup(b){
      b.onResolve({filter:/^(next\/(link|navigation)|@\/components\/supabase-provider|@\/lib\/(supabase\/client|game-engine\/host-launch|catalog-discovery))$/},a=>({path:a.path,namespace:'mock'}));
      b.onLoad({filter:/.*/,namespace:'mock'},()=>({resolveDir:process.cwd(),loader:'jsx',contents:`
        export default function Link({children}) {return <span>{children}</span>}
        export const useRouter=()=>({push:href=>window.routes.push(href)}), useSearchParams=()=>new URLSearchParams();
        export const useAuth=()=>({user:{id:window.identity},loading:false});
        export const normalizeCatalogSearch=s=>s.trim(),CATALOG_QUIZ_SELECT='summary',mergeCatalogPage=(a,b)=>a.concat(b);
        const quiz=()=>({id:window.identity,title:window.identity+' quiz',creator_id:window.identity,questions:[{id:'q',answers:[{is_correct:true}]}]});
        export async function fetchCatalogPage(){window.reads.push('page');return {quizzes:[quiz(),{...quiz(),id:'empty',title:'Empty draft',questions:[]}],hasMore:false,nextCursor:null}}
        export const supabase={from:()=>({select(s){window.reads.push(s);return this},eq(){return this},single:async()=>({data:quiz()})}),
          auth:{getSession:async()=>({data:{session:{user:{id:window.identity},access_token:'fixture'}}})}};
        export const launchHostedSession=opts=>new Promise((ok,fail)=>window.launches.push({opts,ok,fail}));` }));
    }}],
  });
  const browser=await chromium.launch(); t.after(()=>browser.close());
  const p=await browser.newPage(); p.setDefaultTimeout(5000);
  await p.route('**/*',r=>r.request().isNavigationRequest()?r.fulfill({contentType:'text/html',body:'<div id="root"></div>'}):r.abort());
  await p.goto('https://local.invalid/host'); await p.addScriptTag({content:code.outputFiles[0].text});
  const launch=p.locator('.host-launch-btn--header');
  const cards=p.locator('.host-quiz-card');
  await cards.filter({hasText:'Empty draft'}).click();
  await launch.waitFor();
  const launchButtons=p.getByRole('button',{name:/^Launch lobby/});
  assert.equal(await launchButtons.count(),2);
  assert.deepEqual(await launchButtons.evaluateAll(nodes=>nodes.map(node=>node.matches(':disabled'))),[true,true]);
  assert.match(await p.getByRole('alert').innerText(),/add at least one question/i);
  assert.equal(await p.evaluate('window.launches.length'),0);
  await cards.filter({hasText:'alice quiz'}).click();
  assert.equal(await launch.isEnabled(),true);
  assert.equal(await p.getByRole('alert').count(),0);
  await p.evaluate(`window.renderHost('bob')`);
  await p.locator('.host-quiz-card').filter({hasText:'bob quiz'}).waitFor();
  assert.equal(await launch.count(),0,'selected quiz from prior account must not remain launchable');
  await cards.filter({hasText:'bob quiz'}).click(); await launch.click();
  await p.waitForFunction('window.launches.length===1');
  assert.deepEqual(await p.evaluate('window.reads'),['page','page']);
  assert.deepEqual(await p.evaluate('window.launches[0].opts.payload'),{quiz_id:'bob',game_mode:'classic',room_policy:'no_bots'});
  await p.evaluate(`window.launches[0].fail(Object.assign(new Error('Checking game state.'), {reason:'timeout'}))`);
  await launch.waitFor(); assert.equal(await p.evaluate('localStorage.length'),0);
  assert.match(await p.getByRole('alert').innerText(), /couldn’t confirm.*second lobby/i);
  assert.equal(await p.evaluate('window.launches.length'),1);
  await launch.click(); await p.waitForFunction('window.launches.length===2');
  await p.evaluate(`window.launches[1].ok('123456')`); await p.waitForFunction('window.routes.length===1');
  assert.deepEqual(await p.evaluate('window.routes'),['/game/123456']);
  assert.deepEqual(await p.evaluate('JSON.parse(localStorage.getItem("qw_recent_hosted:bob"))'),['bob']);
});
