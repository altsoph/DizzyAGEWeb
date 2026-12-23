import assert from 'node:assert/strict';
import {readFile,readdir,stat} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import vm from 'node:vm';

const root=path.resolve(fileURLToPath(new URL('..',import.meta.url)));
const read=name=>readFile(path.join(root,name),'utf8');
const html=await read('index.html');
assert(!html.includes('<!-- PLAYER_SCRIPT -->')&&!html.includes('<!-- CREDITS_FOOTER -->')&&!html.includes('<!-- SOCIAL_META -->'),'Unresolved build marker');
const scripts=[...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
assert.equal(scripts.length,1,'One self-contained application script expected');
assert(!/\bsrc\s*=|type\s*=\s*["']module/.test(scripts[0][1]),'External/module script prevents direct-file launch');
new vm.Script(scripts[0][2],{filename:'player-inline.js'});
assert(!/\bimport\.meta|\bimport\s*\(/.test(scripts[0][2]),'Unbundled dynamic module');
assert(!/\bXMLHttpRequest\b|\bWebAssembly\b/.test(scripts[0][2]),'Unexpected native or legacy network runtime dependency');
assert(!/Port of the bundled ST-Sound|LH5 decoder derived from ST-Sound|ST-Sound is free software/.test(html),'Obsolete GPL component in the current build');
assert(html.includes('Peter Sovietov')&&html.includes('Simon Howard'),'Chip audio dependency notices missing from bundle');
// Minified workers are JSON strings: USER:\"... is an object key, not R:\.
assert(!/\b[A-Z]:[\\/](?!["'])|\/Users\/|\/home\//.test(scripts[0][2]),'Machine path in build');
const code=scripts[0][2].trimStart(),prefix=code.slice(0,code.indexOf('\n'));
const scope={};vm.runInNewContext(prefix,scope);
assert.deepEqual(Object.keys(scope.__DIZZY_WORKERS__).sort(),['collectibles','overview','tracker','ym']);
for(const [name,source] of Object.entries(scope.__DIZZY_WORKERS__))new vm.Script(source,{filename:`${name}-worker.js`});

const sourceFiles=[];
async function walk(dir){for(const e of await readdir(path.join(root,dir),{withFileTypes:true})){const n=path.join(dir,e.name);if(e.isDirectory())await walk(n);else if(n.endsWith('.js'))sourceFiles.push(n);}}
await walk('src');
const ids=[...html.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]);
assert.equal(new Set(ids).size,ids.length,'Duplicate DOM id');
for(const name of sourceFiles){
  const source=await read(name);
  if(!name.endsWith('remote-source.js'))assert(!/\bfetch\s*\(|globalThis\.fetch/.test(source),`${name}: network is only allowed in the explicit archive downloader`);
  for(const [,id] of source.matchAll(/(?:\$|document\.getElementById)\('([^']+)'\)/g))assert(ids.includes(id),`${name}: missing #${id}`);
  for(const [,relative] of source.matchAll(/^\s*import\s+(?:[^;\n]+?\s+from\s*)?['"]([^'"]+)['"]/gm)){
    assert(relative.startsWith('./')||relative.startsWith('../'),`${name}: external runtime import`);
    const target=path.resolve(root,path.dirname(name),relative);
    assert(target.startsWith(root+path.sep),`${name}: parent dependency`);
    assert((await stat(target)).isFile(),`${name}: unresolved ${relative}`);
  }
}
const site=JSON.parse(await read('site.json'));
const library=JSON.parse(await read('data/library.json'));
assert.equal(library.version,1,'Unknown game library format');
assert.equal(new Set(library.games.map(game=>game.id)).size,library.games.length,'Duplicate game library id');
for(const game of library.games){
  assert(game.id&&game.title&&game.author&&Number.isInteger(game.year),`Incomplete library entry: ${game.id}`);
  assert(['classic','fan'].includes(game.group),`Invalid library group: ${game.id}`);
  for(const key of ['url','page'])if(game[key])assert(['http:','https:'].includes(new URL(game[key],site.url).protocol),`Invalid ${key}: ${game.id}`);
  if(game.browserLoad)assert(game.url,`Loadable game needs an archive URL: ${game.id}`);
}
const png=await readFile(path.join(root,site.image));
assert.equal(png.subarray(0,8).toString('hex'),'89504e470d0a1a0a','Social image must be PNG');
assert.equal(png.readUInt32BE(16),1200);assert.equal(png.readUInt32BE(20),630);
assert(png.length<5*1024*1024,'Social image exceeds 5 MiB');
for(const page of ['index.html','credits.html']){
  const text=await read(page);
  assert(text.includes('DizzyAGE and GS9 are created and copyrighted by Alexandru Simion'),`${page}: required original-engine attribution is missing`);
  const head=text.slice(0,text.indexOf('</head>'));
  const meta=new Map();
  for(const [,key,value] of head.matchAll(/<meta (?:name|property)="([^"]+)" content="([^"]*)">/g)){
    assert(!meta.has(key),`${page}: duplicate ${key}`);meta.set(key,value);
  }
  for(const key of ['description','og:title','og:type','og:description','og:image','og:image:type','og:image:alt','twitter:card','twitter:image','twitter:image:alt'])assert(meta.get(key),`${page}: missing ${key}`);
  assert.equal(meta.get('twitter:card'),'summary_large_image');
  assert.equal(meta.get('og:image:width'),'1200');assert.equal(meta.get('og:image:height'),'630');
  assert.equal(meta.get('twitter:image'),meta.get('og:image'));
  if(site.url){
    assert(/^https?:\/\//.test(meta.get('og:url')),`${page}: missing public page URL`);
    assert(/^https?:\/\//.test(meta.get('og:image')),`${page}: image URL must be absolute`);
    assert(new URL(meta.get('og:image')).pathname.endsWith('/'+site.image),`${page}: image outside the configured subdirectory`);
  }
  for(const [,url] of text.matchAll(/(?:src|href)="([^"#]+)"/g)){
    if(/^(https?:|data:|mailto:)/.test(url))continue;
    assert(!url.startsWith('/')&&!url.includes('..'),`Nonlocal asset: ${url}`);
    assert((await stat(path.join(root,url))).isFile(),`Missing ${url}`);
  }
}
console.log(`Checked ${sourceFiles.length} source modules, ${ids.length} DOM ids, three workers, audio worklet, local assets and social metadata.`);
