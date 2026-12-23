import test from 'node:test';
import assert from 'node:assert/strict';
import {IDBFactory} from 'fake-indexeddb';
import {SessionStore} from '../src/session-store.js';

test('reload store retains game bytes and a shared-reference checkpoint across connections',async()=>{
  const factory=new IDBFactory(),store=new SessionStore(factory),cell={value:17};
  const game={id:'one',label:'Local ZIP',entries:[{name:'data/scripts/dizzy.gs',data:Uint8Array.of(1,2,3)}]},session={state:{global:cell,reference:cell,table:new Map([['cell',cell]])},savedAt:123};
  await store.replace(game,session);store.db.close();
  const reopened=new SessionStore(factory),loaded=await reopened.read();
  assert.deepEqual(loaded.game,game);assert.equal(loaded.session.packageId,'one');
  assert.equal(loaded.session.state.global,loaded.session.state.reference);assert.equal(loaded.session.state.reference,loaded.session.state.table.get('cell'));
  reopened.db.close();
});

test('late checkpoints cannot overwrite a newly selected game; clearing removes reload data',async()=>{
  const store=new SessionStore(new IDBFactory());await store.replace({id:'first'}, {state:{n:1}});
  await store.replace({id:'second'},{state:{n:2}});assert.equal(await store.save('first',{state:{n:9}}),false);
  assert.equal((await store.read()).session.state.n,2);assert.equal(await store.save('second',{state:{n:3}}),true);
  assert.equal((await store.read()).session.state.n,3);await store.clear();assert.equal(await store.read(),null);
  assert.equal(await store.save('second',{state:{n:4}}),false);store.db.close();
});

test('failed storage writes preserve the previously committed game and checkpoint',async()=>{
  const store=new SessionStore(new IDBFactory());await store.replace({id:'good'},{state:{n:1}});
  await assert.rejects(store.replace({id:'bad'},{unsupported:()=>{}}),/clone/i);
  const previous=await store.read();assert.equal(previous.game.id,'good');assert.equal(previous.session.state.n,1);
  await assert.rejects(store.save('good',{unsupported:()=>{}}),/clone/i);
  assert.equal((await store.read()).session.state.n,1);store.db.close();
});
