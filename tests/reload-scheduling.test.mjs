import test from 'node:test';
import assert from 'node:assert/strict';
import {ReloadSession} from '../src/reload-session.js';

function setup(cost){
  const elements=new Map(['remember-session','session-status','map-panel','map-zoom'].map(id=>[id,{checked:true,hidden:false,value:'fit'}]));
  const events=new Map();globalThis.document={getElementById:id=>elements.get(id),addEventListener(name,fn){events.set(name,fn);}};
  globalThis.window={addEventListener(name,fn){events.set(name,fn);}};
  globalThis.localStorage={getItem(){return null;},setItem(){}};
  let now=0,captures=0,saves=0,resolveSave;
  const game={frame:0,outerFrame:0,title:'Game',vfs:{entries:[],writable:new Map(),modified:new Map()},audio:{paused:false}};
  const context={game,active:false};
  const reload=new ReloadSession(()=>context,{now:()=>now,capture(){captures++;now+=cost;return {frame:game.frame};}});
  clearInterval(reload.timer);
  reload.store={async replace(){saves++;},async open(){},async clear(){},save(){saves++;return resolveSave?new Promise(resolve=>{resolveSave.current=resolve;}):Promise.resolve(true);}};
  return {reload,context,game,elements,events,get captures(){return captures;},get saves(){return saves;},delay(){resolveSave={};return resolveSave;}};
}
test('large checkpoints defer during play but persist on pause and page exit',async()=>{
  const s=setup(100);await s.reload.adopt(s.game,'Large game');assert.equal(s.captures,1);assert.equal(s.reload.package.checkpointCost,100);
  s.context.active=true;s.game.frame=10;s.game.outerFrame=10;s.reload.activityChanged();
  assert.equal(s.elements.get('session-status').textContent,'Saves when paused');
  for(let i=0;i<3;i++)assert.equal(await s.reload.checkpoint({automatic:true}),false);
  assert.equal(s.captures,1);s.context.active=false;assert.equal(await s.reload.checkpoint(),true);assert.equal(s.captures,2);
  await s.reload.checkpoint({automatic:true});assert.equal(s.captures,2,'unchanged paused state is not repeatedly copied');
  s.context.active=true;s.game.frame++;await s.events.get('pagehide')();assert.equal(s.captures,3);
});
test('ordinary small sessions retain timed saving during active gameplay',async()=>{
  const s=setup(2);await s.reload.adopt(s.game,'Small game');s.context.active=true;s.game.frame++;
  assert.equal(await s.reload.checkpoint({automatic:true}),true);assert.equal(s.captures,2);assert.equal(s.reload.slowCheckpoint,false);
});
test('overlapping pause events share one write and restored cost is known before play',async()=>{
  const s=setup(100);await s.reload.adopt(s.game,'Game',{id:'existing',checkpointCost:100});assert.equal(s.captures,0);assert.equal(s.reload.slowCheckpoint,true);
  s.game.frame++;const wait=s.delay(),a=s.reload.checkpoint(),b=s.reload.checkpoint({force:true});
  assert.equal(a,b);assert.equal(s.captures,1);wait.current(true);assert.equal(await a,true);
});

test('forget waits for pending autosave and prevents late pagehide from restoring the cleared game',async()=>{
  const s=setup(2);await s.reload.adopt(s.game,'Game');
  let cleared=false;s.reload.store.clear=async()=>{cleared=true;};
  s.game.frame++;const wait=s.delay(),pending=s.reload.checkpoint(),forget=s.reload.forget();
  assert.equal(s.reload.ready,false);assert.equal(cleared,false);
  assert.equal(await s.events.get('pagehide')(),false);
  wait.current(true);await pending;await forget;
  assert.equal(cleared,true);assert.equal(s.reload.package,null);assert.equal(s.reload.owner,null);
  assert.equal(s.reload.enabled,true,'remember preference remains enabled for the next game');
  assert.equal(await s.reload.checkpoint({force:true}),false);
});

test('failed forget retains the current package and permits recovery or retry',async()=>{
  const s=setup(2);await s.reload.adopt(s.game,'Game');const before=s.reload.package;
  s.reload.store.clear=async()=>{throw Error('Storage unavailable');};
  await assert.rejects(s.reload.forget(),/Storage unavailable/);
  assert.equal(s.reload.owner,s.game);assert.equal(s.reload.package,before);assert.equal(s.reload.ready,true);
});
