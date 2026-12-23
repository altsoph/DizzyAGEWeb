import test from 'node:test';
import assert from 'node:assert/strict';
import {VFS} from '../src/engine/assets.js';

test('many small file writes keep exact bytes with bounded reallocation, seek and EOF semantics',()=>{
  const vfs=new VFS(),h=vfs.open('save1.gam',1),expected=new Uint8Array(200000),word=new Uint8Array(4);
  let previous=h.data.buffer,reallocations=0;
  for(let i=0;i<expected.length;i+=4){
    new DataView(word.buffer).setUint32(0,i,true);expected.set(word,i);assert.equal(vfs.write(h,word),4);
    if(previous!==h.data.buffer){reallocations++;previous=h.data.buffer;}
  }
  assert.ok(reallocations<32,'small writes must not reallocate/copy the whole file for each integer');
  assert.equal(h.pos,expected.length);assert.deepEqual(h.data,expected);
  vfs.seek(h,4,0);vfs.write(h,Uint8Array.of(9,8));expected.set([9,8],4);
  assert.equal(h.data.length,expected.length);vfs.seek(h,-4,2);assert.deepEqual(vfs.read(h,9),expected.slice(-4));
  assert.equal(vfs.read(h,1).length,0);vfs.seek(h,expected.length+3,0);vfs.write(h,Uint8Array.of(7));
  const final=new Uint8Array(expected.length+4);final.set(expected);final[final.length-1]=7;
  let stored;vfs.onWrite=(_name,data)=>{stored=data;};vfs.close(h);
  assert.deepEqual(stored,final);assert.equal(stored.buffer.byteLength,final.length);
  const reader=vfs.open('save1.gam',0);assert.deepEqual(vfs.read(reader,final.length+4),final);
  const editor=vfs.open('save1.gam',2);vfs.write(editor,Uint8Array.of(1,2));
  assert.deepEqual(vfs.get('save1.gam'),final,'writes stay private until close');vfs.close(editor);
  assert.deepEqual(vfs.read(vfs.open('save1.gam',0),2),Uint8Array.of(1,2));
  assert.deepEqual(reader.data,final,'already-open readers retain their original data');
});
