import test from 'node:test';
import assert from 'node:assert/strict';
import {MapDiscovery} from '../src/map-discovery.js';
import {OverviewView} from '../src/overview-view.js';
import {visibleOverview} from '../src/engine/overview.js';
import {C} from '../src/engine/abi.js';
import {Runtime} from '../src/engine/runtime.js';
import {VFS} from '../src/engine/assets.js';
import {ReloadSession} from '../src/reload-session.js';
import {captureSession} from '../src/engine/session.js';

function game(){return {map:{sourceName:'data/maps/one.map',width:3,height:2,roomW:32,roomH:32,roomNames:['Start','Secret cave']},g:new Int32Array(256)};}

test('discovery tracks visits while the map is hidden or unavailable and isolates levels',()=>{
  const g=game(),discovery=new MapDiscovery(),view={game:g,discovery,failed:false,panel:{hidden:true}};
  const before=structuredClone(g);OverviewView.prototype.update.call(view,g);assert.deepEqual(g,before);
  assert.deepEqual([...discovery.rooms],[0]);assert.equal(discovery.observe(g),false);
  g.g[C.G_ROOMX]=1;OverviewView.prototype.update.call(view,g);assert.deepEqual([...discovery.rooms],[0,1]);
  view.failed=true;g.g[C.G_ROOMX]=2;OverviewView.prototype.update.call(view,g);assert.deepEqual([...discovery.rooms],[0,1,2]);
  g.map.sourceName='data/maps/two.map';g.g[C.G_ROOMX]=0;discovery.observe(g);assert.deepEqual([...discovery.rooms],[0]);
  g.map.sourceName='data/maps/one.map';discovery.observe(g);assert.deepEqual([...discovery.rooms],[0,1,2]);
  g.g[C.G_ROOMX]=-1;assert.equal(discovery.observe(g),false);
  const restored=new MapDiscovery(structuredClone(discovery.capture()));g.g[C.G_ROOMX]=0;restored.observe(g);
  assert.deepEqual(restored.capture(),discovery.capture());assert.deepEqual([...restored.rooms],[0,1,2]);
  const otherGame=new MapDiscovery();otherGame.observe(g);assert.deepEqual([...otherGame.rooms],[0]);
});

test('standard loading, cover and attract screens do not record gameplay visits',()=>{
  const g=game(),discovery=new MapDiscovery();g.latent={frames:[{fn:{name:'GameStartLoad'}}]};
  assert.equal(discovery.observe(g),true);assert.equal(discovery.rooms.size,0);
  g.latent.frames=[{fn:{name:'MainMenu'}}];g.g[C.G_ROOMX]=1;
  assert.equal(discovery.observe(g),false);assert.equal(discovery.rooms.size,0);
  g.latent.frames=[];g.g[C.G_COVER]=1;discovery.observe(g);assert.equal(discovery.rooms.size,0);
  g.g[C.G_COVER]=0;discovery.observe(g);assert.deepEqual([...discovery.rooms],[1]);
  // Ordinary game dialogues still record the location.
  g.latent.frames=[{fn:{name:'ActionObject_2043'}}];g.g[C.G_ROOMX]=2;
  discovery.observe(g);assert.deepEqual([...discovery.rooms],[1,2]);
});

test('discovered-map pixels and room-name hints hide unknown rooms; full-map override does not discover them',()=>{
  const map={columns:3,rows:1,width:6,height:2,cellWidth:2,cellHeight:2,pixels:new Uint8ClampedArray(6*2*4)};
  for(let y=0;y<2;y++)for(let x=0;x<6;x++){const i=(y*6+x)*4;map.pixels.set([50+x*20,40,30,255],i);}
  const rooms=new Set([0]),original=map.pixels.slice(),hidden=visibleOverview(map,rooms);
  assert.deepEqual([...hidden.slice(0,4)],[50,40,30,255]);assert.deepEqual([...hidden.slice(8,12)],[9,14,16,255]);
  assert.deepEqual(visibleOverview(map,rooms,true),original);assert.deepEqual(visibleOverview(map,rooms,false),hidden);
  assert.deepEqual(map.pixels,original);assert.deepEqual([...rooms],[0]);
  const g=game(),discovery=new MapDiscovery();discovery.observe(g);
  const view={game:g,discovery,showAll:{checked:false},coordinates:{value:'0'}};
  assert.equal(OverviewView.prototype.roomName.call(view,1,0),'Room 1, 0 · Undiscovered');
  view.showAll.checked=true;assert.equal(OverviewView.prototype.roomName.call(view,1,0),'Room 1, 0 · Secret cave');
  view.coordinates.value='1';assert.equal(OverviewView.prototype.roomName.call(view,1,0),'Room 2, 1 · Secret cave');
  view.showAll.checked=false;assert.equal(discovery.has(1,0,3),false);
});

test('reload checkpoint includes volume, map override and an independent copy of discovered rooms',()=>{
  const previous=globalThis.document;
  try{
    globalThis.document={getElementById:id=>id==='map-panel'?{hidden:true}:{value:'2'}};
    const g=game(),discovery=new MapDiscovery();discovery.observe(g);
    const view={showAll:{checked:true},coordinates:{value:'1'},discovery};
    const runtime=new Runtime(new VFS()),context={game:runtime,active:true,last:27,muted:true,volume:37,overview:{capture:()=>OverviewView.prototype.capture.call(view)}};
    const record=ReloadSession.prototype.record.call({now:()=>0,capture:captureSession},context);
    assert.equal(record.ui.volume,37);assert.equal(record.ui.muted,true);assert.equal(record.ui.overview.showAll,true);
    assert.equal(record.ui.overview.coordinateBase,1);
    assert.equal(record.ui.mapOpen,false);assert.equal(record.ui.mapZoom,'2');
    g.g[C.G_ROOMX]=1;discovery.observe(g);
    const restored=new MapDiscovery(record.ui.overview.maps);g.g[C.G_ROOMX]=0;restored.observe(g);
    assert.deepEqual([...restored.rooms],[0],'a later visit must not mutate a captured checkpoint');
  }finally{if(previous===undefined)delete globalThis.document;else globalThis.document=previous;}
});

test('map status distinguishes occupancy estimates from reviewed room totals',()=>{
  const old=globalThis.ImageData;
  try{
    globalThis.ImageData=class{constructor(data,width,height){Object.assign(this,{data,width,height});}};
    const result={columns:4,rows:1,width:8,height:2,cellWidth:2,cellHeight:2,pixels:new Uint8ClampedArray(64),usedRooms:Uint8Array.of(1,0,1,0)};
    const view={result,discovery:{rooms:new Set([0,99]),revision:1},showAll:{checked:false},baseContext:{putImageData(){}},status:{},save:{}};
    OverviewView.prototype.updateVisibility.call(view);assert.match(view.status.textContent,/^1 rooms visited · 2 cells with map data \(estimate\)/);
    view.discovery.rooms.add(1);OverviewView.prototype.updateVisibility.call(view);assert.match(view.status.textContent,/^2 rooms visited · 3 cells with map data \(estimate\)/);
    view.showAll.checked=true;OverviewView.prototype.updateVisibility.call(view);assert.match(view.status.textContent,/^3 cells with map data/);
    result.roomCountBasis='reviewed';OverviewView.prototype.updateVisibility.call(view);assert.match(view.status.textContent,/^All 2 rooms/);
    view.showAll.checked=false;OverviewView.prototype.updateVisibility.call(view);assert.match(view.status.textContent,/^1 \/ 2 rooms discovered/);
    assert.deepEqual(Array.from(result.usedRooms),[1,0,1,0],'counting visits does not change snapshot occupancy');
  }finally{if(old===undefined)delete globalThis.ImageData;else globalThis.ImageData=old;}
});
