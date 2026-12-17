import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const css=readFileSync(new URL('../app/globals.css',import.meta.url),'utf8');
const token=(name:string)=>{const value=css.match(new RegExp(`${name}: (#[0-9a-f]{6})[; ]`))?.[1];assert.ok(value,name);return value;};
function luminance(hex:string){return hex.slice(1).match(/../g)!.map(v=>parseInt(v,16)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((n,v,i)=>n+v*[.2126,.7152,.0722][i],0);}
const contrast=(a:string,b:string)=>{const [hi,lo]=[luminance(a),luminance(b)].sort((a,b)=>b-a);return (hi+.05)/(lo+.05);};
test('core text and signal pairs meet normal-text contrast',()=>{
 for(const [fg,bg] of [['--ink','--bg'],['--muted','--bg'],['--stage-ink','--stage'],['--ink','--signal']])assert.ok(contrast(token(fg),token(bg))>=4.5,`${fg}/${bg}`);
});
test('meaningful control borders contrast against both light surfaces',()=>{
 for(const bg of ['--bg','--surface'])assert.ok(contrast(token('--line-strong'),token(bg))>=3,`control border / ${bg}`);
});

test('next-gen answer tiles keep their label text readable',()=>{
 for(const tile of ['--play-red','--play-blue','--play-green'])assert.ok(contrast('#ffffff',token(tile))>=4.5,`white on ${tile}`);
 assert.ok(contrast(token('--ink'),token('--play-amber'))>=4.5,'ink on --play-amber');
 assert.ok(contrast(token('--ink'),token('--signal'))>=4.5,'ink on signal PIN button');
});

test('subject tone chips keep their category label readable',()=>{
 const explore=readFileSync(new URL('../styles/explore.css',import.meta.url),'utf8');
 const tones=[...explore.matchAll(/\.subject-tone-([a-z]+) \{ --tone: (#[0-9a-f]{6}); --tone-bg: (#[0-9a-f]{6}); \}/g)];
 assert.equal(tones.length,8);
 for(const [,name,fg,bg] of tones)assert.ok(contrast(fg,bg)>=4.5,`${name} ${fg} on ${bg}`);
});

test('explore hero keeps dark text even though it reuses the dark home-hero classes',()=>{
 const explore=readFileSync(new URL('../styles/explore.css',import.meta.url),'utf8');
 assert.match(explore,/\.explore-hero \.home-hero-title \{[^}]*color: var\(--ink\)/);
 assert.match(explore,/\.explore-hero \.home-hero-desc \{[^}]*color: var\(--ink-secondary\)/);
});
