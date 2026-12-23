import test from 'node:test';
import assert from 'node:assert/strict';
import {trackerModule,inspectTracker,TrackerMixer} from '../src/engine/tracker.js';
import {AudioEngine} from '../src/engine/sound.js';
import {VFS} from '../src/engine/assets.js';

// Original test composition: one looping triangle sample and one note, in
// standard 31-instrument / four-channel ProTracker MOD layout.
function toneMOD(){
  const b=new Uint8Array(1084+1024+64),v=new DataView(b.buffer);
  b.set(new TextEncoder().encode('DizzyNewAGE test'));
  v.setUint16(42,32);b[45]=64;v.setUint16(48,32);
  b[950]=1;b.set(new TextEncoder().encode('M.K.'),1080);
  b.set([0x01,0xac,0x10,0x00],1084);
  for(let i=0;i<64;i++)b[1084+1024+i]=Math.round(100*(1-4*Math.abs(i/64-.5)))&255;
  return b;
}
const rms=data=>Math.sqrt(data.reduce((s,x)=>s+x*x,0)/data.length);

test('JavaScript tracker decodes real MOD sample/pattern data without the host binary runtime',async()=>{
  const saved=globalThis.WebAssembly;globalThis.WebAssembly=undefined;
  try{
    const bytes=toneMOD(),meta=await inspectTracker(bytes,44100),m=await trackerModule();
    assert(meta.buffer.duration>7&&meta.buffer.duration<8);
    const mixer=new TrackerMixer(m,bytes,44100),left=new Float32Array(4096),right=new Float32Array(4096);
    try{
      assert.equal(mixer.render(left,right),4096);assert(rms(left)+rms(right)>.01);
      // Loop through more than a full order, without accumulating a PCM track.
      for(let i=0;i<100;i++)assert.equal(mixer.render(left,right),4096);
      assert(rms(left)+rms(right)>.01);assert(m.heap.byteLength<64*1024*1024);
    }finally{mixer.dispose();}
    assert.equal(mixer.render(left,right),0);
    await assert.rejects(inspectTracker(Uint8Array.of(1,2,3),44100),/Invalid tracker/);
  }finally{globalThis.WebAssembly=saved;}
});

function mock(){return {currentTime:0,sampleRate:44100,destination:{},createGain(){return {gain:{value:0},connect(){},disconnect(){}};},createBufferSource(){return {connect(){},disconnect(){},start(){},stop(){}};}};}
const proto=(id,path,group=0)=>({id,path,group,frames:1,loopStart:0,buffer:{duration:10,sampleRate:44100,length:441000}});

test('legacy audio snapshots recover newly supported songs only in unambiguous active folders',()=>{
  const old=new AudioEngine(new VFS(),mock());old.songs.set(8,proto(8,'data/music/8 cave.ogg'));
  const saved=structuredClone(old.captureSession());delete saved.trackerAudio;
  const a=new AudioEngine(new VFS(),mock());
  for(const path of ['data/music/8 cave.ogg','data/music/1 nature.it','data/music/7 ship.mod','data/unloaded/2 gone.it','data/music/9 not-new.ogg'])a.decoded.set(path,{buffer:proto(0).buffer,loopStart:0});
  a.restoreSession(saved);assert.deepEqual([...a.songs.keys()],[8,1,7]);assert.equal(a.next,null,'a lost track request cannot be guessed from an old snapshot');
  a.musicPlay(1);a.update(.1);assert.equal(a.current.proto.id,1,'the next real game request can now play');
  const upgraded=structuredClone(a.captureSession());a.restoreSession(upgraded);assert.deepEqual(a.captureSession(),upgraded,'migration is idempotent');
  assert.equal(saved.songs.length,1,'old input is untouched');
});

test('current snapshots preserve intentional music unloading, and omit decoder bytes',()=>{
  const a=new AudioEngine(new VFS(),mock()),p={...proto(1,'data/music/1 nature.it'),tracker:new Uint8Array(1024)};
  a.songs.set(1,p);a.decoded.set(p.path,p);
  const saved=a.captureSession();assert(!('tracker' in saved.songs[0][1]));assert(!('buffer' in saved.songs[0][1]));
  a.unloadMusic(0);const unloaded=structuredClone(a.captureSession());a.restoreSession(unloaded);assert.equal(a.songs.size,0);
});

test('legacy migration does not choose between different groups in the same folder',()=>{
  const a=new AudioEngine(new VFS(),mock());a.songs.set(8,proto(8,'music/8 cave.ogg',0));a.songs.set(16,proto(16,'music/16 fort.ogg',1));
  for(const p of a.songs.values())a.decoded.set(p.path,p);
  a.decoded.set('music/1 nature.it',proto(1));
  const saved=a.captureSession();delete saved.trackerAudio;a.restoreSession(saved);assert.equal(a.songs.size,2);
});

test('audio diagnostics are read-only and report browser output separately from saved playback state',()=>{
  const c={...mock(),state:'interrupted',currentTime:7,getOutputTimestamp:()=>({contextTime:6.5,performanceTime:1000})},a=new AudioEngine(new VFS(),c);
  a.songs.set(1,proto(1,'music/1.ogg'));a.musicPlay(1);a.update(.1);
  const before=structuredClone(a.captureSession()),info=a.diagnostics();
  assert.equal(info.contextState,'interrupted');assert.equal(info.contextTime,7);assert.equal(info.currentMusic,1);assert.equal(info.loadedMusic,1);
  assert.deepEqual(info.output,{contextTime:6.5,performanceTime:1000});assert.deepEqual(a.captureSession(),before);
});
