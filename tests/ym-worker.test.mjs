import test from 'node:test';
import assert from 'node:assert/strict';
import {decodeYMAudio,YMAudioRenderer} from '../src/engine/ym-audio.js';
import {readYM,renderYM} from '../src/engine/ym.js';

globalThis.__DIZZY_WORKERS__={ym:'/* synthetic worker fixture */'};

function tune(){
  const bytes=new Uint8Array(4+14*10);bytes.set(new TextEncoder().encode('YM3!'));
  bytes.fill(120,4,14);bytes.fill(0x3e,4+7*10,4+8*10);bytes.fill(15,4+8*10,4+9*10);bytes.fill(255,4+13*10);
  return bytes;
}
test('worker audio conversion preserves every original PCM sample',()=>{
  const bytes=tune(),original=renderYM(readYM(bytes)),result=decodeYMAudio(bytes);
  assert.equal(result.rate,original.rate);assert.equal(result.samples.length,original.pcm.length);
  assert.deepEqual(Int16Array.from(result.samples,n=>n*32768),original.pcm);assert.equal(result.loopStart,0);
});
test('worker requests transfer a copy and share a worker across tracks',async()=>{
  let workers=0,terminated=0;
  class Worker {
    constructor(url,options){workers++;assert.match(url,/^blob:/);assert.deepEqual(options,{name:'dizzy-ym'});}
    postMessage(message,transfer){assert.equal(transfer[0],message.bytes.buffer);assert.notEqual(message.bytes.buffer,bytes.buffer);const transferred=structuredClone(message,{transfer});queueMicrotask(()=>this.onmessage({data:{id:transferred.id,result:decodeYMAudio(transferred.bytes)}}));}
    terminate(){terminated++;}
  }
  const bytes=tune(),copy=bytes.slice(),renderer=new YMAudioRenderer(Worker);
  assert.deepEqual(await renderer.render(bytes),decodeYMAudio(copy));assert.deepEqual(await renderer.render(bytes),decodeYMAudio(copy));
  assert.deepEqual(bytes,copy);assert.equal(workers,1);renderer.dispose();assert.equal(terminated,1);
});
test('unavailable workers fall back to the same decoder; bad assets remain errors',async()=>{
  class BlockedWorker {constructor(){throw Error('blocked');}}
  const bytes=tune(),blocked=new YMAudioRenderer(BlockedWorker);
  assert.deepEqual(await blocked.render(bytes),decodeYMAudio(bytes));blocked.dispose();
  class FailedWorker {postMessage(){queueMicrotask(()=>this.onerror({preventDefault(){}}));}terminate(){}}
  const failed=new YMAudioRenderer(FailedWorker);assert.deepEqual(await failed.render(bytes),decodeYMAudio(bytes));failed.dispose();
  class DecodeWorker {postMessage({id}){queueMicrotask(()=>this.onmessage({data:{id,error:'Invalid YM dimensions'}}));}terminate(){}}
  const invalid=new YMAudioRenderer(DecodeWorker);await assert.rejects(invalid.render(bytes),/Invalid YM dimensions/);invalid.dispose();
});
