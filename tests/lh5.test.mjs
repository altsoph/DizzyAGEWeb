import test from 'node:test';
import assert from 'node:assert/strict';
import {decodeLH5,unpackLha} from '../src/engine/lh5.js';

class Bits{
  constructor(){this.bits=[];}
  put(n,value){for(let i=n-1;i>=0;i--)this.bits.push(value>>>i&1);return this;}
  bytes(){const out=new Uint8Array(Math.ceil(this.bits.length/8));this.bits.forEach((v,i)=>out[i>>3]|=v<<(7-(i&7)));return out;}
  constant(commands,code,offset=0){return this.put(16,commands).put(5,0).put(5,0).put(9,0).put(9,code).put(4,0).put(4,offset);}
}
function container(packed,length){
  const out=new Uint8Array(24+packed.length),v=new DataView(out.buffer);out[0]=22;
  out.set(new TextEncoder().encode('-lh5-'),2);v.setUint32(7,packed.length,true);v.setUint32(11,length,true);out.set(packed,24);return out;
}

test('LH5 handles literal blocks, overlapping copies and history wrap',()=>{
  const b=new Bits().constant(1,65).constant(70,509);
  const result=decodeLH5(b.bytes(),1+70*256);
  assert.equal(result.length,17921);assert(result.every(v=>v===65));
  assert.deepEqual(unpackLha(container(b.bytes(),result.length)),result);
});

test('Lhasa history starts as spaces, including copies before any literal',()=>{
  assert.deepEqual([...decodeLH5(new Bits().constant(1,256).bytes(),3)],[32,32,32]);
});

test('LH5 builds temporary, command and offset trees from encoded lengths',()=>{
  const b=new Bits().put(16,8);
  // Temporary symbols 0,2,3 have canonical codes 0,10,11.
  b.put(5,4).put(3,1).put(3,0).put(3,2).put(2,0).put(3,2);
  // 65 unused codes, followed by literal A/B with one bit each.
  b.put(9,67).put(2,2).put(9,45).put(2,3).put(2,3);
  b.put(4,0).put(4,0);
  b.put(8,0b01011010);
  assert.equal(new TextDecoder().decode(decodeLH5(b.bytes(),8)),'ABABBABA');
});

test('LH5 preserves passthrough and rejects truncated/bad inputs before allocation',()=>{
  const raw=new TextEncoder().encode('YM3!example');assert.equal(unpackLha(raw),raw);
  const packed=new Bits().constant(1,65).bytes(),lha=container(packed,1);
  assert.throws(()=>unpackLha(lha.subarray(0,lha.length-1)),/header/);
  assert.throws(()=>decodeLH5(packed.subarray(0,packed.length-1),1),/Truncated/);
  assert.throws(()=>decodeLH5(new Bits().constant(0,0).bytes(),1),/Empty/);
  assert.throws(()=>decodeLH5(new Bits().constant(1,511).bytes(),1),/single code/);
  assert.throws(()=>decodeLH5(packed,64*1024*1024+1),/size/);
  assert.throws(()=>decodeLH5(packed,-1),/size/);
  const bad=lha.slice();bad[20]=1;assert.throws(()=>unpackLha(bad),/header/);
  bad[20]=0;bad[21]=100;assert.throws(()=>unpackLha(bad),/header/);
});
