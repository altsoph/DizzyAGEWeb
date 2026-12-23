import test from 'node:test';
import assert from 'node:assert/strict';
import {packStateGraph,unpackStateGraph,encodeStateFile,decodeStateFile} from '../src/engine/state-file.js';
import {captureSession,restoreSession,SESSION_VERSION} from '../src/engine/session.js';
import {Runtime} from '../src/engine/runtime.js';
import {VFS} from '../src/engine/assets.js';

const roundTrip=async v=>unpackStateGraph(await packStateGraph(v).arrayBuffer());
function fixture(){return {game:{label:'Test.zip',storageKey:'dizzyage.test.saves.v1',entries:[{name:'data/scripts/dizzy.gs',data:new Uint8Array([1])}],writable:new Map(),modified:new Map()},session:{state:{version:SESSION_VERSION,g:new Int32Array(256),env:{globals:new Map()}},ui:{}}};}

test('portable graph keeps cycles, shared references, binary view offsets and special values',async()=>{
  const buffer=new ArrayBuffer(40),shared={message:'Привет, Диззи!'},value={buffer,shared,alias:shared,bytes:new Uint8Array(buffer,3,7),ints:new Int32Array(buffer,8,3),view:new DataView(buffer,2,9),big:new BigInt64Array([37n]),date:new Date('2026-11-22T00:00:00Z'),values:[undefined,NaN,Infinity,-Infinity,-0,42n]};
  value.self=value;value.map=new Map([[shared,value]]);value.set=new Set([shared,value]);value.bytes[5]=31;
  const restored=await roundTrip(value);
  assert.deepEqual(restored,value);assert.equal(restored.self,restored);assert.equal(restored.alias,restored.shared);
  assert.equal(restored.map.get(restored.shared),restored);assert.ok(restored.set.has(restored));
  assert.equal(restored.bytes.buffer,restored.buffer);assert.equal(restored.ints.buffer,restored.buffer);assert.equal(restored.view.buffer,restored.buffer);
  restored.bytes[5]=42;assert.equal(restored.ints[0],42);
});

test('state files accept compressed and plain formats and reject incomplete files or versions',async()=>{
  const record=fixture(),compressed=await encodeStateFile(record),plain=packStateGraph(record);
  assert.deepEqual(await decodeStateFile(compressed),record);assert.deepEqual(await decodeStateFile(plain),record);
  await assert.rejects(decodeStateFile(new Blob(['DIZZYAGE\r\nordinary native save'])),/complete player state/);
  await assert.rejects(decodeStateFile(plain.slice(0,plain.size-1)),/complete player state/);
  await assert.rejects(decodeStateFile(new Blob([plain,new Uint8Array([1])])),/complete player state/);
  record.session.state.version='future';await assert.rejects(decodeStateFile(packStateGraph(record)),/incompatible/);
  record.session.state.version=SESSION_VERSION;record.game.entries[0].name='../outside.gs';await assert.rejects(encodeStateFile(record),/complete player state/);
  record.game.entries[0].name='data/scripts/dizzy.gs';record.game.entries.push(record.game.entries[0]);await assert.rejects(encodeStateFile(record),/complete player state/);
});

test('invalid graph references, constructors and prototype keys are rejected',async()=>{
  const raw=await packStateGraph({a:{},bytes:new Uint8Array(2)}).arrayBuffer(),magicLength=new TextEncoder().encode('DIZZYAGE-STATE\n').length,prefix=magicLength+4;
  const length=new DataView(raw).getUint32(magicLength,true),header=JSON.parse(new TextDecoder().decode(new Uint8Array(raw,prefix,length))),tail=new Uint8Array(raw,prefix+length);
  async function changed(edit){const h=structuredClone(header);edit(h);const text=new TextEncoder().encode(JSON.stringify(h)),out=new Uint8Array(prefix+text.length+tail.length);out.set(new Uint8Array(raw,0,prefix));new DataView(out.buffer).setUint32(magicLength,text.length,true);out.set(text,prefix);out.set(tail,prefix+text.length);return out.buffer;}
  assert.throws(()=>unpackStateGraph(new Uint8Array([1,2]).buffer));
  assert.throws(()=>packStateGraph({fn(){}}),/Unsupported/);
  const missing=await changed(h=>h.root=['r',9999]);assert.throws(()=>unpackStateGraph(missing));
  const proto=await changed(h=>h.records[0][0][0]='__proto__');assert.throws(()=>unpackStateGraph(proto));
  const ctor=await changed(h=>h.nodes.find(n=>n[1]==='view')[2]='Function');assert.throws(()=>unpackStateGraph(ctor));
  for(const edit of [h=>h.nodeCount=8000001,h=>h.records[0][1][0]=h.nodeCount,h=>h.records.push(h.records[0]),h=>h.records[0][1].pop(),h=>h.records[0][0].push(h.records[0][0][0]),h=>h.nodeCount++]){
    const broken=await changed(edit);assert.throws(()=>unpackStateGraph(broken));
  }
});

test('v1 files remain readable with cyclic records and shared binary views',()=>{
  // Hand-written pre-v2 wire format, independent of the current encoder.
  const magic=new TextEncoder().encode('DIZZYAGE-STATE\n');
  const header=new TextEncoder().encode(JSON.stringify({format:'dizzyage-state-file-1',root:['r',0],nodes:[
    ['object',[['self',['r',0]],['bytes',['r',1]],['same',['r',1]],['buffer',['r',2]],['value',['n','-0']]]],
    ['view','Uint8Array',['r',2],1,2],['buffer',0]],buffers:[4]}));
  const out=new Uint8Array(magic.length+4+header.length+4);out.set(magic);new DataView(out.buffer).setUint32(magic.length,header.length,true);out.set(header,magic.length+4);out.set([10,20,30,40],out.length-4);
  const r=unpackStateGraph(out.buffer);assert.equal(r.self,r);assert.equal(r.bytes,r.same);assert.equal(r.bytes.buffer,r.buffer);assert.deepEqual([...r.bytes],[20,30]);assert.ok(Object.is(r.value,-0));
});

test('record grouping preserves distinct equal cells, property order and cross-shape aliases',async()=>{
  const a={value:{t:1,v:17}},b={value:{t:1,v:17}},differentOrder={v:17,t:1};
  const value={a,b,differentOrder,ref:a,empty:{},special:{t:2,v:-0}};value.pointer={t:5,v:a};value.map=new Map([[a,b]]);
  const r=await roundTrip(value);assert.deepEqual(r,value);assert.notEqual(r.a,r.b);assert.notEqual(r.a.value,r.b.value);assert.equal(r.ref,r.a);assert.equal(r.pointer.v,r.a);assert.equal(r.map.get(r.a),r.b);assert.deepEqual(Object.keys(r.differentOrder),['v','t']);
  r.a.value.v=29;assert.equal(r.ref.value.v,29);assert.equal(r.b.value.v,17);
});

test('file round trip preserves suspended GS aliases and open file handles',async()=>{
  const game=new Runtime(new VFS());game.compiled=true;
  game.env.compile('tab items; int result; func pending(){items={7};alias=&items[0];f=gs_fileopen("pending.bin",1);stop;(*alias)+=5;gs_filewriteint(*alias,f);stop;gs_fileclose(f);result=items[0];}','<file-state>');
  game.running=game.env.ids.get('pending');game.latent.start('pending');game.latent.run();
  const restored=new Runtime(new VFS());restoreSession(restored,await roundTrip(captureSession(game)));
  const locals=restored.latent.frames[0].locals;
  assert.equal(locals.get('alias').value.v,restored.env.globals.get('items').value.v[0]);
  assert.equal(locals.get('f').value.v,[...restored.vfs.handles.values()][0]);
  restored.latent.run();restored.latent.run();assert.equal(restored.env.globals.get('result').value.v,12);
  assert.deepEqual([...restored.vfs.get('pending.bin')],[12,0,0,0]);assert.equal(game.env.globals.get('items').value.v[0].value.v,7);
});

