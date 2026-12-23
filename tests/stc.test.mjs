import test from 'node:test';
import assert from 'node:assert/strict';
import {readSTCSong,decodeSTCAudio} from '../src/engine/stc-audio.js';
import {STCEngine} from '../src/engine/vendor/stc-engine.js';
import {decodeChipAudio,YMAudioRenderer} from '../src/engine/ym-audio.js';
import {AudioEngine} from '../src/engine/sound.js';
import {VFS} from '../src/engine/assets.js';
import {stcFixture} from './fixtures/stc.mjs';

function registers(bytes){
  const {song,frames}=readSTCSong(bytes),p=new STCEngine(song),r=new Uint8Array(14),result=[];
  for(let i=0;i<frames;i++){r[13]=255;for(const [reg,value]of p.getAudioFrame())r[reg]=value;result.push([...r]);}
  assert(p.looped);return result;
}
test('STC sustains zero-length loops; inclusive loops and end-of-sample match AYFly',()=>{
  const hold=registers(stcFixture()),tone=r=>r[0]|r[1]<<8;
  assert.equal(hold.length,80);assert.equal(tone(hold[0]),0x1df);
  assert.equal(tone(hold[30]),0x1df-30);assert.equal(hold[30][8],14);
  for(const frame of [31,32,50,79]){assert.equal(tone(hold[frame]),0x1df-2);assert.equal(hold[frame][8],2);}
  const loop=registers(stcFixture({repeatLength:5}));
  assert.deepEqual(loop.slice(31,39).map(tone),[477,476,475,474,473,472,477,476]);
  const end=registers(stcFixture({repeat:0}));assert.equal(end[30][8],14);assert(end.slice(31).every(r=>r[8]===0));
});
test('equal STC envelope commands retrigger on each note; final partial 100ms is retained',()=>{
  // Use a release long enough to overlap the first tone phase. With period 7
  // the upstream Ayumi C oracle is silent: the one-shot envelope ends first.
  const bytes=stcFixture({envelope:true,envelopePeriod:96}),r=registers(bytes);
  assert.deepEqual(r.map(x=>x[13]),[9,255,9,255]);assert.equal(r[0][11],96);
  const audio=decodeSTCAudio(bytes);assert.equal(audio.samples.length,4*882);assert.equal(audio.rate,44100);assert.equal(audio.loopStart,0);
  assert(audio.samples.every(Number.isFinite));assert(audio.samples.some(v=>Math.abs(v)>.001));
});
test('STC rejects truncated bytecode, invalid references and zero tempo',()=>{
  const good=stcFixture();assert.throws(()=>readSTCSong(good.subarray(0,20)),/STC/);
  assert.throws(()=>readSTCSong(good.subarray(0,good.length-1)),/Truncated STC/);
  for(const [offset,value]of [[0,0],[127,31],[170,0x6f],[171,0x90]]){
    const bytes=good.slice();bytes[offset]=value;assert.throws(()=>readSTCSong(bytes),/STC/);
  }
});
test('STC worker dispatch and blocked-worker fallback preserve samples and caller bytes',async()=>{
  globalThis.__DIZZY_WORKERS__={ym:'/* fixture */'};
  const bytes=stcFixture(),copy=bytes.slice(),expected=decodeSTCAudio(bytes);
  class Worker{postMessage(m,transfer){assert.equal(m.format,'stc');const t=structuredClone(m,{transfer});queueMicrotask(()=>this.onmessage({data:{id:t.id,result:decodeChipAudio(t.bytes,t.format)}}));}terminate(){}}
  const renderer=new YMAudioRenderer(Worker);assert.deepEqual(await renderer.render(bytes,'stc'),expected);renderer.dispose();
  class Blocked{constructor(){throw Error('blocked');}}
  assert.deepEqual(await new YMAudioRenderer(Blocked).render(bytes,'stc'),expected);assert.deepEqual(bytes,copy);
});

const mock=()=>({currentTime:0,destination:{},createGain(){return {gain:{value:0},connect(){},disconnect(){}};},createBufferSource(){return {connect(){},disconnect(){},start(){},stop(){}};}});
const proto=(id,path,group=0)=>({id,path,group,frames:1,loopStart:0,buffer:{duration:10,sampleRate:44100,length:441000}});
test('old saves gain STC songs and MP3 effects only in unambiguous loaded folders',()=>{
  const a=new AudioEngine(new VFS(),mock());
  a.songs.set(1,proto(1,'data/music/1 original.ogg',2));a.samples.set(4,proto(4,'data/samples/4 jump.wav',3));
  for(const p of [...a.songs.values(),...a.samples.values()])a.decoded.set(p.path,p);
  for(const path of ['data/music/21 spectrum.stc','data/samples/188568 hurt.mp3','data/unloaded/7 other.stc','data/music/9 unloaded.ogg'])a.decoded.set(path,{buffer:proto(0,path).buffer,loopStart:0});
  const saved=structuredClone(a.captureSession());delete saved.stcAudio;a.restoreSession(saved);
  assert.deepEqual([...a.songs.keys()],[1,21]);assert.deepEqual([...a.samples.keys()],[4,188568]);
  assert.equal(a.songs.get(21).group,2);assert.equal(a.samples.get(188568).group,3);assert.equal(a.next,null);
  a.musicPlay(21);a.update(.02);assert.equal(a.current.proto.id,21);assert(a.samplePlay(188568)>=0);
  a.unloadMusic(2);a.unloadSamples(3);const empty=structuredClone(a.captureSession());a.restoreSession(empty);
  assert.equal(a.songs.size,0);assert.equal(a.samples.size,0);assert.deepEqual(a.captureSession(),empty);
});
test('audio migration does not guess a group or reinsert intentionally unloaded formats',()=>{
  const a=new AudioEngine(new VFS(),mock());
  for(const p of [proto(1,'music/1 a.ogg',0),proto(2,'music/2 b.ogg',1)]){a.songs.set(p.id,p);a.decoded.set(p.path,p);}
  a.decoded.set('music/3 new.stc',proto(3,'music/3 new.stc'));
  const saved=a.captureSession();delete saved.stcAudio;a.restoreSession(saved);assert.equal(a.songs.size,2);
  a.songs.delete(2);a.restoreSession(a.captureSession());assert.equal(a.songs.size,1);
});
