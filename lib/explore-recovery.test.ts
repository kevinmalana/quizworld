import assert from "node:assert/strict";
import test from "node:test";
import { build } from "esbuild";
import { chromium, type Page } from "@playwright/test";

type Ticket = { ids: string[]; finish: (profiles: unknown[] | null) => void };
declare global { interface Window { fixture: { hold: boolean; profiles: Ticket[]; reads: string[]; failAppend: boolean; navigate: (href: string) => void } } }

const origin = "http://explore-fixture.local";
const boundary: Record<string, string> = {
  "next/link": `import React from 'react'; export default function Link({href, prefetch, onNavigate, onClick, ...props}) {
    return <a {...props} href={href} onClick={event=>{event.preventDefault();onClick?.(event);onNavigate?.({preventDefault(){}});window.navigate(href)}}/>;
  }`,
  "@/components/supabase-provider": `export const useAuth=()=>({user:null});`,
  "@/lib/supabase/client": `
    export const quiz=(id,title,creator_id)=>({id,slug:id,title,creator_id,category:'Geography',emoji:'X',color:'#000000',plays:2,created_at:'2026-01-01',questions:[{id:'q'}]});
    export const supabase={from(table){
      let head=false,filters=[],ids=[];
      const query={select(_,options){head=!!options?.head;return query},eq(){return query},is(){return query},order(){return query},limit(){return query},
        or(filter){filters.push(filter);return query},in(_,values){ids=values;return query},then(resolve,reject){
          const f=window.fixture;
          if(table==='profiles')return new Promise(done=>{
            const finish=profiles=>done({data:profiles,error:profiles?null:{message:'failed'}});
            if(f.hold)f.profiles.push({ids,finish});else finish([]);
          }).then(resolve,reject);
          const kind=filters.some(x=>x.includes('%history%'))?'history':filters.some(x=>x.includes('%geography%'))?'geography':'all';
          const append=filters.some(x=>x.includes('id.gt.'));
          if(!head)f.reads.push(kind+(append?':next':''));
          if(!head&&append&&f.failAppend){f.failAppend=false;return Promise.resolve({error:{message:'offline'}}).then(resolve,reject);}
          const data=kind==='geography'?(append?[quiz('land-2','Second landmark','shared'),quiz('land-3','Third landmark','third')]:[quiz('land-1','Landmark Legends','shared')]):kind==='history'?[quiz('history-1','History Heroes','shared')]:[quiz('all-1','Catalog starter',null)];
          return Promise.resolve({data,count:kind==='geography'?3:1,error:null}).then(resolve,reject);
        }};return query;
    }};
  `,
};

const bundle = () => build({
  stdin: { resolveDir: process.cwd(), loader: "tsx", contents: `
    import React from 'react';import{createRoot}from'react-dom/client';import{flushSync}from'react-dom';
    import Explore from './app/explore/explore-client';import {quiz} from '@/lib/supabase/client';
    window.fixture={hold:location.hash==='#hold',profiles:[],reads:[],failAppend:false,navigate:href=>window.navigate(href)};
    const root=createRoot(document.getElementById('root'));
    const render=()=>{const params=new URLSearchParams(location.search);const category=params.get('category')||'All';const q=params.get('q')||'';
      flushSync(()=>root.render(<React.StrictMode>{location.pathname==='/explore'?<Explore key={category+':'+q} initialSearch={q} initialCategory={category} initialCatalog={q?null:{quizzes:[quiz('all-1','Catalog starter',null)],totalCount:1}}/>:<h1>Quiz detail</h1>}</React.StrictMode>));};
    window.navigate=href=>{history.pushState({routerMarker:true},'',href);render();scrollTo(0,0);};
    addEventListener('popstate',render);render();
  ` }, bundle: true, write: false, platform: "browser", jsx: "automatic",
  plugins: [{ name: "fixture-boundaries", setup(b) {
    b.onResolve({ filter: /.*/ }, a => a.path in boundary ? { path: a.path, namespace: "fixture" } : undefined);
    b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ loader: "jsx", resolveDir: process.cwd(), contents: boundary[a.path] }));
  } }],
});

async function usePage(browser: Awaited<ReturnType<typeof chromium.launch>>, script: string, path: string, check: (page: Page) => Promise<void>) {
  const page = await browser.newPage();
  const errors: string[] = [];
  page.on("pageerror", e => errors.push(e.message));
  page.setDefaultTimeout(4000);
  try {
    await page.route("**/*", route => route.request().url().startsWith(`${origin}/explore`)
      ? route.fulfill({ contentType: "text/html", body: '<style>.explore-quiz-card{min-height:600px}</style><div id="root"></div>' })
      : route.abort());
    await page.goto(`${origin}${path}`);
    await page.addScriptTag({ content: `window.__name=(fn)=>fn;history.replaceState({routerMarker:true},'');` });
    await page.addScriptTag({ content: script });
    await check(page);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
}

const search = (page: Page) => page.getByRole("searchbox", { name: "Search public quizzes" });
const author = (id: string, name: string) => ({ id, display_name: name, username: id, avatar: null, total_xp: 0 });

test("Explore recovery and creator enrichment against deferred local boundaries", async t => {
  const bundled = await bundle();
  const browser = await chromium.launch();
  try {
    const script = bundled.outputFiles[0].text;
    await t.test("Back restores the actual sorted, filtered and paginated list and scroll without a refetch", () =>
      usePage(browser, script, "/explore?category=Geography", async page => {
        await page.getByRole("button", { name: "Newest" }).click();
        await search(page).fill("Geography");
        await page.getByRole("link", { name: "Landmark Legends" }).waitFor();
        await page.getByRole("button", { name: "Load more quizzes" }).click();
        const detail = page.getByRole("link", { name: "Third landmark" });
        await detail.scrollIntoViewIfNeeded();
        const y = await page.evaluate(() => scrollY);
        const reads = await page.evaluate(() => window.fixture.reads.length);
        assert.ok(y > 500);
        assert.equal(new URL(page.url()).search, "?category=Geography");
        assert.doesNotMatch(JSON.stringify(await page.evaluate(() => history.state)), /Geography|land-3/);
        await detail.click();
        await page.getByRole("heading", { name: "Quiz detail" }).waitFor();
        await page.goBack();
        assert.equal(await search(page).inputValue(), "Geography", "Back must restore the typed query");
        assert.equal(await page.getByRole("button", { name: "Newest" }).getAttribute("aria-pressed"), "true");
        assert.equal(await page.locator(".explore-topics summary").innerText(), "Browse topicsGeography");
        await detail.waitFor();
        await page.waitForFunction(y => Math.abs(scrollY - y) <= 2, y);
        assert.equal(await page.evaluate(() => window.fixture.reads.length), reads);
      }));
    await t.test("cards and pagination do not wait on creators; old, failed and shared IDs are fenced", () =>
      usePage(browser, script, "/explore#hold", async page => {
        await search(page).fill("Geography");
        const title = page.getByRole("link", { name: "Landmark Legends" });
        await title.waitFor({ timeout: 2500 }).catch(() => assert.fail("catalog must publish actionable cards while creator profile is unresolved"));
        assert.equal(await page.getByRole("link", { name: "Host", exact: true }).getAttribute("href"), "/host?quiz=land-1");
        assert.equal(await page.getByText("Anonymous", { exact: true }).count(), 0);
        await page.evaluate(() => { window.fixture.failAppend = true; });
        await page.getByRole("button", { name: "Load more quizzes" }).click();
        const retry = page.getByRole("button", { name: "Retry loading more" });
        await retry.waitFor();
        assert.equal(await title.count(), 1, "append failure must keep the current results actionable");
        await retry.click();
        await page.getByRole("link", { name: "Second landmark" }).waitFor();
        await page.waitForFunction(() => window.fixture.profiles.length === 2);
        assert.deepEqual(await page.evaluate(() => window.fixture.profiles.map(ticket => ticket.ids)), [["shared"], ["third"]]);
        await page.evaluate(() => window.fixture.profiles[0].finish(null));
        await page.evaluate(newAuthor => window.fixture.profiles[1].finish([newAuthor]), author("third", "Third Creator"));
        await page.getByText("Third Creator", { exact: true }).waitFor();
        assert.equal(await page.getByText("Could not load quizzes", { exact: true }).count(), 0);
        await search(page).fill("History");
        await page.getByRole("link", { name: "History Heroes" }).waitFor();
        assert.equal(await title.count(), 0);
        assert.equal(await page.getByText("Third Creator", { exact: true }).count(), 0);
        await page.waitForFunction(() => window.fixture.profiles.length === 3);
        await search(page).fill("Geography");
        await title.waitFor();
        await page.waitForFunction(() => window.fixture.profiles.length === 4);
        await page.evaluate(newAuthor => window.fixture.profiles[2].finish([newAuthor]), author("shared", "Stale Creator"));
        await page.evaluate(newAuthor => window.fixture.profiles[3].finish([newAuthor]), author("shared", "Current Creator"));
        await page.getByText("Current Creator", { exact: true }).waitFor();
        assert.equal(await page.getByText("Stale Creator", { exact: true }).count(), 0);
        assert.equal(new URL(page.url()).search, "");
      }));
    await t.test("legacy deep links seed the search; clear and a fresh history entry do not inherit old filters", () =>
      usePage(browser, script, "/explore?category=Geography&q=Geography", async page => {
        await page.getByRole("link", { name: "Landmark Legends" }).waitFor();
        assert.equal(new URL(page.url()).search, "?category=Geography");
        assert.equal(await search(page).inputValue(), "Geography");
        await page.getByRole("button", { name: "Clear search" }).click();
        assert.equal(await search(page).inputValue(), "");
        assert.equal(await search(page).evaluate(input => input === document.activeElement), true);
        await page.locator(".explore-topics summary").click();
        await page.getByRole("button", { name: /all topics/i }).click();
        await page.getByRole("heading", { name: "All Quizzes" }).waitFor();
        await search(page).fill("History");
        await page.getByRole("link", { name: "History Heroes" }).click();
        await page.evaluate(() => window.fixture.navigate("/explore"));
        assert.equal(await search(page).inputValue(), "");
        await page.getByRole("link", { name: "Catalog starter" }).waitFor();
        await page.goBack();
        await page.goBack();
        assert.equal(await search(page).inputValue(), "History");
        await page.getByRole("link", { name: "History Heroes" }).waitFor();
      }));
  } finally { await browser.close(); }
});
