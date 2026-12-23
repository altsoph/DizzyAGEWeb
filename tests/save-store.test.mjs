import test from 'node:test';
import assert from 'node:assert/strict';
import {IDBFactory} from 'fake-indexeddb';
import {SaveStore,mergeSaveFiles} from '../src/save-store.js';
import {VFS} from '../src/engine/assets.js';
const files=(name,byte,time)=>({writable:new Map([[name,Uint8Array.of(byte)]]),modified:new Map([[name,time]])});
test('native slots migrate from localStorage and survive session changes, new connections and older checkpoints',async()=>{
  const factory=new IDBFactory(),legacy={getItem:key=>key==='game-a'?JSON.stringify([{name:'save1.gam',data:'AQ==',modified:10}]):null};
  const a=new SaveStore(factory,legacy);await a.save('game-a',await a.read('game-a'));
  await a.save('game-a',files('save2.gam',2,20));await a.save('game-b',files('save1.gam',7,30));
  await a.save('game-a',files('save1.gam',3,40));await a.save('game-a',files('save1.gam',0,5));
  a.db.close();const b=new SaveStore(factory,legacy),restored=await b.read('game-a');
  assert.equal(restored.writable.get('save1.gam')[0],3);assert.equal(restored.writable.get('save2.gam')[0],2);
  assert.equal((await b.read('game-b')).writable.get('save1.gam')[0],7);b.db.close();
});
test('concurrent slots merge atomically; inputs are copied at write time; backups retain entire old package',async()=>{
  const s=new SaveStore(new IDBFactory(),null),one=files('save1.gam',1,10),pending=s.save('a',one);
  one.writable.get('save1.gam')[0]=9;
  await Promise.all([pending,s.save('a',files('save2.gam',2,20))]);
  assert.equal((await s.read('a')).writable.size,2);assert.equal((await s.read('a')).writable.get('save1.gam')[0],1);
  const record={game:{entries:[{name:'old.gs',data:Uint8Array.of(42)}]},session:{state:{n:17}}};
  await s.backup('a',record);assert.deepEqual(await s.readBackup('a'),record);
  await assert.rejects(s.backup('a',{bad:()=>{}}));assert.deepEqual(await s.readBackup('a'),record);s.db.close();
});
test('file merge keeps newer native saves when importing an older snapshot',()=>{
  const target=files('save1.gam',2,20);mergeSaveFiles(target,files('save1.gam',1,10));assert.equal(target.writable.get('save1.gam')[0],2);
});
test('browser slots take precedence over packaged examples; rapid writes and future ZIP dates cannot lose a newer save',async()=>{
  const packaged=files('save1.gam',9,Date.now()+1000000),stored=files('save1.gam',1,10);
  mergeSaveFiles(packaged,stored,{preferSource:true});assert.equal(packaged.writable.get('save1.gam')[0],1);
  const vfs=new VFS(),future=Date.now()+1000000;vfs.modified.set('save1.gam',future);
  const store=new SaveStore(new IDBFactory(),null);
  for(const byte of [1,2]){const h=vfs.open('save1.gam',1);vfs.write(h,Uint8Array.of(byte));vfs.close(h);await store.save('a',vfs);}
  assert.equal((await store.read('a')).writable.get('save1.gam')[0],2);assert.equal(vfs.modified.get('save1.gam'),future+2);store.db.close();
});
