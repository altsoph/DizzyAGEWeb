import test from 'node:test';
import assert from 'node:assert/strict';
import {readYM,renderYM} from '../src/engine/ym.js';

function file(version='YM6!',frames=13,rate=50){
  const stride=version.startsWith('YM3')?14:16;
  const header=stride===14?new TextEncoder().encode(version):new Uint8Array(34+9);
  if(stride===16){
    header.set(new TextEncoder().encode(version+'LeOnArD!'));const v=new DataView(header.buffer);
    v.setUint32(12,frames);v.setUint32(16,0);v.setUint32(22,1773400);v.setUint16(26,rate);v.setUint32(28,5);
    header.set(new TextEncoder().encode('T\0A\0Note\0'),34);
  }
  const tail=version==='YM3b'?4:0,out=new Uint8Array(header.length+stride*frames+tail);out.set(header);
  for(let f=0;f<frames;f++){
    out[header.length+f]=160+f;
    out[header.length+frames*7+f]=0x3e;
    out[header.length+frames*8+f]=15;
    out[header.length+frames*13+f]=255;
  }
  if(tail)new DataView(out.buffer).setUint32(out.length-4,5,true);
  return out;
}
test('YM3, YM3b, YM5 and YM6 keep register order, metadata and loop frame',()=>{
  for(const version of ['YM3!','YM3b','YM5!','YM6!']){
    const song=readYM(file(version));assert.equal(song.frames,13);assert.equal(song.rate,50);
    assert.equal(song.loop,version==='YM3!'?0:5);
    assert.equal(song.registers[14*12],172);assert.equal(song.registers[14*8+13],255);
    if(version.startsWith('YM3'))assert.equal(song.clock,2000000);
    else{assert.equal(song.clock,1773400);assert.equal(song.title,'T');assert.equal(song.author,'A');assert.equal(song.comment,'Note');}
    const rendered=renderYM(song);assert.equal(rendered.pcm.length,8820);assert.equal(rendered.loopFrame,song.loop);
  }
});
test('legacy interleaving and 100ms buffer duration are retained across frame rates',()=>{
  for(const rate of [25,50,59,60,100,1000]){
    const song=readYM(file('YM6!',13,rate));
    assert.equal(song.registers[0],160); // even with the attribute bit clear
    assert.equal(renderYM(song).pcm.length,Math.floor(Math.floor(13*1000/rate)/100)*4410);
  }
});
test('YM metadata, dimensions, unsupported effects and compressed input remain bounded',()=>{
  for(const end of [0,3,7,12,25,33,40,44])assert.throws(()=>readYM(file().subarray(0,end)),/YM/);
  for(const [offset,value,pattern]of [[4,0,/signature/],[20,1,/digidrums/],[12,255,/dimensions/],[26,0,/dimensions/]]){
    const bad=file();bad[offset]=value;if(offset===26)bad[27]=0;assert.throws(()=>readYM(bad),pattern);
  }
  const effect=file();effect[43+13]=0x10;assert.throws(()=>readYM(effect),/special effects/);
});
