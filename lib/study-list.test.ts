import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { chromium } from '@playwright/test';

// Exercise the actual list and cards, controlling only auth + database response order.
test('study keeps focus, scopes personal reads and ignores stale search, paging and identity responses', async t => {
  const code = await build({
    stdin: { resolveDir: process.cwd(), loader: 'tsx', contents: `
      import { createRoot } from 'react-dom/client';
      import Study from './app/study/page';
      const root = createRoot(document.getElementById('root'));
      window.renderStudy = id => { window.identity = id; root.render(<Study/>); };
      window.requests = []; window.personal = [];
      window.renderStudy('alice');` },
    bundle: true, write: false, platform: 'browser', jsx: 'automatic',
    plugins: [{ name:'study-fixtures', setup(b) {
      b.onResolve({filter:/^(next\/link|@\/components\/supabase-provider|@\/lib\/supabase\/client)$/}, args => ({path:args.path,namespace:'mock'}));
      b.onLoad({filter:/.*/,namespace:'mock'}, () => ({resolveDir: process.cwd(), loader:'jsx', contents:`
        export default function Link({children,href}) {return <a href={href}>{children}</a>}
        export const useAuth = () => ({user:window.identity ? {id:window.identity} : null, loading:false});
        export const supabase = {from(table){
          let head=false, ids, term='';
          return { select(_,options){head=options?.head;return this},is(){return this},eq(){return this},order(){return this},or(value){if(value.includes('ilike'))term=value;return this},
            ilike(_,text){term=text;return this},in(key,list){if(key==='id')ids=list;return this},limit(){return this},maybeSingle(){return this},
            then(done){
              if(table!=='quizzes'||ids){
                window.personal.push(table);
                const rows = {profiles:null,classroom_members:[{classroom_id:'one'}],classroom_assignments:[{quiz_id:'private'}],quizzes:[{id:'private',category:'History',title:window.identity+' assignment'}]};
                return done({data:rows[table]===undefined?[]:rows[table]});
              }
              if(head)return done({count:3});
              window.requests.push({term, reply:title=>done(title?{data:[{id:title,title,category:'History',created_at:'2026-01-01'}]}:{error:{message:'fixture offline'}})});
            }};
        }};` }));
    }}],
  });
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const p = await browser.newPage(); p.setDefaultTimeout(4500);
  await p.setContent('<div id="root"></div>');
  await p.addScriptTag({content:code.outputFiles[0].text});
  const sent = (index:number) => p.waitForFunction(`window.requests.length > ${index}`);
  const reply = async (index:number,title:string|null) => {await sent(index); await p.evaluate(`window.requests[${index}].reply(${JSON.stringify(title)})`);};
  const search = p.getByRole('searchbox');
  await reply(0,'Intro');
  await p.getByText('alice assignment').waitFor();
  const before = await p.evaluate('window.personal.length');
  await search.fill('Geo'); await sent(1);
  assert.equal(await p.evaluate('document.activeElement.type'),'search');
  await p.keyboard.type('graphy'); await sent(2);
  assert.equal(await search.inputValue(),'Geography');
  assert.match(await p.evaluate<string>('window.requests[2].term'), /category\.ilike/);
  await reply(2,'Geography 1'); await p.getByText('Geography 1').waitFor();
  await reply(1,null);
  const more = p.getByRole('button',{name:'Load more study sets'});
  await more.click(); await reply(3,null);
  await p.getByRole('alert').waitFor();
  assert.ok(await p.getByText('Geography 1').isVisible());
  await p.getByRole('button',{name:'Retry'}).click(); await reply(4,'Geography 2');
  await p.getByText('Geography 2').waitFor();
  assert.equal(await p.getByRole('alert').count(),0);
  assert.equal(await p.evaluate('window.personal.length'),before);
  await search.fill('other'); await sent(5);
  await p.evaluate(`window.renderStudy(null)`); await sent(6);
  await reply(6,'Public'); await reply(5,'other private');
  await p.getByText('Public',{exact:true}).waitFor();
  assert.equal(await search.inputValue(),'');
  assert.doesNotMatch(await p.locator('body').innerText(),/alice assignment|other private/);
  await search.fill('unavailable'); await reply(7,null);
  await p.getByRole('alert').waitFor();
  assert.equal(await search.inputValue(),'unavailable');
  await p.getByRole('button',{name:'Retry'}).click(); await reply(8,'unavailable now restored');
  await p.getByText('unavailable now restored').waitFor();
});