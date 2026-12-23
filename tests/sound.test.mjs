import test from 'node:test';
import assert from 'node:assert/strict';
import {AudioEngine} from '../src/engine/sound.js';
import {VFS} from '../src/engine/assets.js';
import {AUDIO_FORMATS,audioCandidate} from '../src/engine/audio-formats.js';
import {stcFixture} from './fixtures/stc.mjs';
function mock(){return {currentTime:0,destination:{},createGain(){return {gain:{value:0},connect(){},disconnect(){}};},createBufferSource(){return {connect(){},disconnect(){},start(){},stop(){}};}};}
const proto=(id,frames=1)=>({id,frames,buffer:{duration:10,sampleRate:44100,length:441000},loopStart:0});
test('native audio formats plus STC and MP3 reach preparation and loading',async()=>{
 assert.deepEqual(new Set(AUDIO_FORMATS),new Set(['wav','ogg','ym','mod','it','xm','s3m','stc','mp3']));
 const ym=new Uint8Array(18);ym.set(new TextEncoder().encode('YM3!'));
 const files=AUDIO_FORMATS.map((ext,i)=>({name:`data/music/${i+1} test.${ext}`,data:ext==='ym'?ym:ext==='stc'?stcFixture():Uint8Array.of(i)}));
 const buffer=proto(0).buffer,ctx={...mock(),sampleRate:44100,async decodeAudioData(){return buffer;},createBuffer(channels,length,sampleRate){return {duration:length/sampleRate,length,sampleRate,getChannelData:()=>new Float32Array(length)};}};
 const a=new AudioEngine(new VFS(files),ctx);a.tracker.prepare=async data=>({tracker:data,buffer,loopStart:0});
 await a.prepare();a.loadMusic('data/music');
 assert.equal(a.decoded.size,9);assert.equal(a.songs.size,9);assert.equal(a.warnings.size,0);
});

test('unsupported formats are reported with paths without decoding unrelated files',async()=>{
 const files=['data/music/9 song.aac','data/music/10 future.xyz','data/music/1 credits.txt','data/music/._2 song.ogg','data/tiles/3 tile.tga','data/custom/4 tune.xyz','data/samples/7 jump.zip','data/samples/12 game over.pk','data/samples/56 door.xmp'];
 const a=new AudioEngine(new VFS(files.map(name=>({name,data:new Uint8Array()}))),mock());
 await a.prepare();assert.equal(a.warnings.size,2);
 a.loadMusic('data/music');assert.equal(a.warnings.size,2,'repeat load does not flood warnings');
 a.loadSamples('data/custom');assert.equal(a.warnings.size,3,'custom requested directories are checked too');
 assert.deepEqual([...a.warnings.values()].map(w=>w.path),[files[0],files[1],files[5]]);
 assert.equal(a.decoded.size,0);assert(!audioCandidate(files[3]));
});

test('missing requests are diagnosed once while native stop/fade and voice-limit semantics stay intact',()=>{
 const a=new AudioEngine(new VFS(),mock());let notifications=0;a.onWarning=()=>notifications++;
 a.songs.set(1,proto(1));a.musicPlay(1);a.update(.1);a.musicFade(1,0);
 a.musicPlay(42);a.musicPlay(42);a.update(.5);
 assert.equal(a.current.proto.id,1);assert.equal(a.musicVol,.5);assert.equal(a.next,null);assert.equal(notifications,1);
 a.musicPlay(-1);assert.equal(notifications,1,'intentional silence is not an error');
 a.samplePlay(8);a.samplePlay(8);assert.equal(notifications,2);
 a.samples.set(8,proto(8));a.samplePlay(8);a.samplePlay(8);assert.equal(notifications,2,'voice exhaustion is not a missing file');
 const info=a.diagnostics();info.warnings[0].message='changed';assert.notEqual([...a.warnings.values()][0].message,'changed');
});
test('audio preparation applies native asset-name validation before decoding macOS sidecars',async()=>{
 const calls=[],progress=[],buffer=proto(1).buffer,ctx={...mock(),async decodeAudioData(bytes){calls.push([...new Uint8Array(bytes)]);return buffer;}};
 const files=['data/samples/._10 dragon_flame.ogg','data/samples/._17 fx_life.wav','data/music/._1 title.ym',
   'data/music/readme.ogg','data/music/-1 invalid.wav','data/samples/41 fx_jump.wav','data/music/2 title.ogg'];
 const vfs=new VFS(files.map((name,i)=>({name,data:Uint8Array.of(i)}))),a=new AudioEngine(vfs,ctx);
 await a.prepare((n,total)=>progress.push([n,total]));
 assert.deepEqual(calls,[[5],[6]]);assert.deepEqual(progress,[[1,2],[2,2]]);
 assert.deepEqual([...a.decoded.keys()],files.slice(5));
 a.loadSamples('data/samples');a.loadMusic('data/music');
 assert.deepEqual([...a.samples.keys()],[41]);assert.deepEqual([...a.songs.keys()],[2]);
 assert.equal(vfs.entries.length,7,'the package and its source fingerprint are unchanged');
});

test('a genuine audio decode error identifies the original asset instead of silently losing sound',async()=>{
 const cause=Error('Unable to decode audio data'),ctx={...mock(),async decodeAudioData(){throw cause;}};
 const a=new AudioEngine(new VFS([{name:'data/samples/41 fx_jump.wav',data:Uint8Array.of(0)}]),ctx);
 await assert.rejects(a.prepare(),error=>error.cause===cause&&error.message==='Cannot decode audio data/samples/41 fx_jump.wav: Unable to decode audio data');
});

test('audio allocation scans through last free voice and enforces per-sample limit',()=>{
 const ctx=mock(),a=new AudioEngine(new VFS(),ctx);a.samples.set(1,proto(1,2));assert.equal(a.samplePlay(1),15);assert.equal(a.samplePlay(1),14);assert.equal(a.samplePlay(1),-1);assert.equal(a.samplePlaying(15),1);ctx.currentTime=11;assert.equal(a.samplePlaying(15),-1);assert.equal(a.samplePlay(1),15);
});
test('music change schedules, fades, stops, then starts on a later outer update',()=>{
 const ctx=mock(),a=new AudioEngine(new VFS(),ctx);a.songs.set(1,proto(1));a.songs.set(2,proto(2));a.musicPlay(1,500);assert.equal(a.musicPlaying(),1);assert.equal(a.musicPosition(),500);assert.equal(a.current,null);a.update(.1);assert.equal(a.current.proto.id,1);assert.equal(a.musicVol,1);a.musicFade(1,1);a.musicPlay(2,200);assert.equal(a.musicPlaying(),2);assert.equal(a.musicPosition(),200);a.update(.5);assert.equal(a.musicVol,.5);a.update(.5);assert.equal(a.musicVol,0);assert.equal(a.current.proto.id,1);a.update(.1);assert.equal(a.current,null);a.update(.1);assert.equal(a.current.proto.id,2);assert.equal(a.musicVol,0);
});

test('audio checkpoint restores music position, pending fade, sample age and channel allocation',()=>{
 const ctx=mock(),a=new AudioEngine(new VFS(),ctx),one={...proto(1),path:'one.ogg'},two={...proto(2),path:'two.ogg'};
 a.songs.set(1,one);a.songs.set(2,two);a.samples.set(1,one);a.musicPlay(1,500);a.update(.1);a.samplePlay(1);
 ctx.currentTime=2;a.musicFade(1,1);a.musicPlay(2,800);a.update(.25);
 const checkpoint=structuredClone(a.captureSession()),restoredContext=mock(),b=new AudioEngine(new VFS(),restoredContext);
 b.decoded.set('one.ogg',{buffer:one.buffer,loopStart:0});b.decoded.set('two.ogg',{buffer:two.buffer,loopStart:0});b.restoreSession(checkpoint);
 assert.deepEqual(b.captureSession(),checkpoint);assert.equal(b.musicPosition(),800);assert.equal(b.samplePlaying(15),1);
 ctx.currentTime+=1;restoredContext.currentTime+=1;a.update(.25);b.update(.25);assert.deepEqual(b.captureSession(),a.captureSession());
});

test('audio checkpoint preserves paused music and prototype identity when IDs were reused',()=>{
 const ctx=mock(),a=new AudioEngine(new VFS(),ctx),old={...proto(1),path:'old.ogg'},replacement={...proto(1),path:'new.ogg'};
 a.songs.set(1,old);a.musicPlay(1,100);a.update(.1);ctx.currentTime=1;a.musicPause(true);
 a.songs.set(1,replacement);a.musicPlay(1,300);
 const b=new AudioEngine(new VFS(),mock());b.decoded.set('old.ogg',{buffer:old.buffer,loopStart:0});b.decoded.set('new.ogg',{buffer:replacement.buffer,loopStart:0});
 b.restoreSession(structuredClone(a.captureSession()));assert.equal(b.paused,true);assert.notEqual(b.current.proto,b.next);assert.equal(b.next,b.songs.get(1));
 assert.equal(b.current.offset,1.1);assert.deepEqual(b.captureSession(),a.captureSession());
});
