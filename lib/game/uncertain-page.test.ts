import assert from 'node:assert/strict';
import test from 'node:test';
import {build} from 'esbuild';
import {chromium} from '@playwright/test';

async function fixture(executed: boolean, readFails=false, host=false) {
 const bundle=await build({stdin:{resolveDir:process.cwd(),loader:'tsx',contents:`
  import React from 'react';import {createRoot} from 'react-dom/client';import Page from './app/game/[pin]/page';
  window.executed=${executed};window.readFails=${readFails};window.commands=0;window.publicReads=0;window.privateReads=0;
  window.snapshot={pin:'TEST01',game_instance_id:'instance-A',status:'active',updated_at:new Date().toISOString(),question_started_at:new Date().toISOString(),current_question_index:0,players:[{id:'me',nickname:'Me',score:0}],current_answers:[],quiz:{questions:[{id:'q',order_index:0}]},current_question:{id:'q',text:'Which answer?',question_type:'multiple_choice',time_limit:120,answers:[{id:'a',text:'First'},{id:'b',text:'Second'}]}};
  if (${host}) {window.snapshot.status='waiting';window.snapshot.host_id='host-user'}
  createRoot(document.getElementById('root')).render(<Page/>);
 `},bundle:true,write:false,platform:'browser',jsx:'automatic',define:{'process.env':'{}'},plugins:[{name:'boundaries',setup(b){
 b.onResolve({filter:/^(next\/link|next\/navigation|@\/components\/supabase-provider|@\/lib\/supabase\/client|@\/lib\/game-engine\/(client|config)|@\/lib\/(player-session|host-session)|@\/lib\/game\/(use-game-audio|use-phoenix-game-channel))$/},a=>({path:a.path,namespace:'fixture'}));
 b.onLoad({filter:/.*/,namespace:'fixture'},a=>({resolveDir:process.cwd(),loader:'jsx',contents:
 a.path==='next/link'?`import React from 'react';export default function Link(p){return <a {...p}/>}`:
 a.path==='next/navigation'?`export const useParams=()=>({pin:'TEST01'});export const useRouter=()=>({push(){}});`:
 a.path.includes('supabase-provider')?`export const useAuth=()=>({user:${host?"{id:'host-user'}":"null"}});`:
 a.path.includes('supabase/client')?`export const supabase={};`:
 a.path.endsWith('/config')?`export const isPhoenixGameEngine=true,legacySupabaseGameEngine=false,liveGameEngineMisconfigured=false;`:
 a.path.endsWith('player-session')?`export const readPlayerSession=()=>(${host?"null":"{playerId:'me',playerToken:'own-token'}"});export const clearPlayerSession=()=>{};export const shouldDiscardPlayerSession=()=>false;`:
 a.path.endsWith('host-session')?`export const readHostSession=()=>(${host?"{hostToken:'host-token',hostId:'host-user'}":"null"});export const clearHostSession=()=>{};`:
 a.path.endsWith('use-game-audio')?`export const useGameAudio=()=>({playCorrect(){},playWrong(){},playTick(){},playFanfare(){}});`:
 a.path.endsWith('use-phoenix-game-channel')?`export const usePhoenixGameChannel=()=>({connected:false,hasConnectedOnce:true,sendCommand(){throw Error('unexpected socket')}});`:
 `export async function fetchPhoenixSession(){window.publicReads++;const s={...window.snapshot};delete s.current_answers;return {session:s}}
 export async function reconnectPhoenixSession(pin,payload){window.privateReads++;if(${host?"payload.host_token!=='host-token'":"payload.player_token!=='own-token'"})throw Error('wrong identity');if(window.commands&&window.readFails)throw Object.assign(Error('Read temporarily unavailable'),{reason:'unavailable'});return {session:structuredClone(window.snapshot)}}
 export async function answerPhoenixSession(){window.commands++;if(window.executed)window.snapshot.current_answers=[{player_id:'me',answer_id:'a'}];throw Object.assign(Error('Outcome unknown'),{reason:'timeout'})}
 export async function advancePhoenixSession(){}export async function readyPhoenixSession(){}export async function revealPhoenixSession(){}export async function startPhoenixSession(){window.commands++;if(window.executed)window.snapshot.status='active';throw Object.assign(Error('Outcome unknown'),{reason:'timeout'})}`
 }));
 }}]});
 const browser=await chromium.launch();const page=await browser.newPage();page.setDefaultTimeout(5000);const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));await page.route('**/*',r=>r.abort());await page.route('http://fixture.local/',r=>r.fulfill({contentType:'text/html',body:'<div id="root"></div>'}));await page.goto('http://fixture.local/');await page.addScriptTag({content:bundle.outputFiles[0].text});
 try { await (host?page.getByRole('button',{name:/Start game/i}):page.locator('.game-answer-btn').first()).waitFor(); } catch(e) {console.log(errors,await page.locator('body').innerText());await browser.close();throw e;}
 return {browser,page};
}

test('uncertain accepted answer reconciles privately at the same revision and stays locked',async()=>{
 const {browser,page}=await fixture(true);try{
  await page.locator('.game-answer-btn').filter({hasText:'First'}).click();
  await page.getByText('Answer locked. Waiting for the reveal.',{exact:true}).waitFor();
  assert.equal(await page.locator('.game-answer-btn').filter({hasText:'Second'}).isDisabled(),true);
  assert.equal(await page.evaluate(()=> (window as unknown as {commands:number}).commands),1);
 }finally{await browser.close()}
});

test('failed reconciliation retains unknown state and retries only the private read',async()=>{
 const {browser,page}=await fixture(false,true);try{
  await page.locator('.game-answer-btn').filter({hasText:'First'}).click();
  await page.getByRole('button',{name:'Check game status',exact:true}).waitFor();
  assert.equal(await page.getByRole('heading',{name:'Which answer?',exact:true}).isVisible(),true);
  assert.equal(await page.locator('.game-answer-btn').filter({hasText:'Second'}).isDisabled(),true);
  await page.evaluate(()=>{Object.assign(window,{readFails:false})});
  await page.getByRole('button',{name:'Check game status',exact:true}).click();
  await page.getByText('Choose one answer. Your choice submits immediately.',{exact:true}).waitFor();
  assert.equal(await page.locator('.game-answer-btn').filter({hasText:'Second'}).isEnabled(),true);
  const counts=await page.evaluate(()=>({commands:(window as unknown as {commands:number}).commands,publicReads:(window as unknown as {publicReads:number}).publicReads,privateReads:(window as unknown as {privateReads:number}).privateReads}));
  assert.equal(counts.commands,1);assert.equal(counts.publicReads,0);assert.ok(counts.privateReads>=2);
 }finally{await browser.close()}
});

test('uncertain host start keeps the lobby visible and reconciles without replay',async()=>{
 const {browser,page}=await fixture(true,true,true);try{
  await page.getByRole('button',{name:/Start game/i}).click();
  await page.getByRole('button',{name:'Check game status',exact:true}).waitFor();
  assert.equal(await page.getByRole('button',{name:/Start game/i}).isVisible(),true);
  await page.getByRole('button',{name:/Start game/i}).click();
  assert.equal(await page.evaluate(()=> (window as unknown as {commands:number}).commands),1);
  await page.evaluate(()=>Object.assign(window,{readFails:false}));
  await page.getByRole('button',{name:'Check game status',exact:true}).click();
  await page.getByRole('heading',{name:'Which answer?',exact:true}).waitFor();
  assert.equal(await page.evaluate(()=> (window as unknown as {commands:number}).commands),1);
 }finally{await browser.close()}
});
