import test from 'node:test';
import assert from 'node:assert/strict';
import {AudioEngine} from '../src/engine/sound.js';
import {VFS} from '../src/engine/assets.js';

function setup(){
  let callback=null,cancels=0,starts=0;
  const listeners=new Map(),context={currentTime:0,state:'running',destination:{},
    createGain(){return {gain:{value:0},connect(){},disconnect(){}};},
    createBufferSource(){return {connect(){},disconnect(){},start(){starts++;},stop(){}};},
    addEventListener(name,fn){listeners.set(name,fn);},removeEventListener(name){listeners.delete(name);}};
  const vfs=new VFS([{name:'data/dizzy.inf',data:new TextEncoder().encode('audio_clock=independent\n')}]);
  const audio=new AudioEngine(vfs,context,{schedule(fn){assert.equal(callback,null);callback=fn;return 1;},cancel(){callback=null;cancels++;}});
  for(const id of [1,2]){const p={id,frames:1,path:`${id}.ym`,buffer:{duration:10,sampleRate:44100,length:441000},loopStart:0};audio.songs.set(id,p);audio.decoded.set(p.path,{buffer:p.buffer,loopStart:0});}
  return {audio,context,listeners,advance(seconds){context.currentTime+=seconds;callback?.();},state(state){context.state=state;listeners.get('statechange')?.();},get starts(){return starts;},get cancels(){return cancels;},get scheduled(){return callback!==null;}};
}

test('opt-in music starts and fades on the audio clock without game updates',()=>{
  const s=setup(),a=s.audio;a.musicFade(1,1);a.musicPlay(1);
  a.update(100);assert.equal(a.current,null,'game delta cannot advance the independent fade');
  s.advance(.016);assert.equal(a.current.proto.id,1);assert.equal(a.musicVol,0);
  s.advance(.5);assert.equal(a.musicVol,.5);
  a.update(100);assert.equal(a.musicVol,.5);
  s.advance(.5);assert.equal(a.musicVol,1);
  a.musicPlay(2);s.advance(.5);assert.equal(a.musicVol,.5);
  s.advance(.5);s.advance(.016);s.advance(.016);assert.equal(a.current.proto.id,2);
  a.dispose();assert.equal(s.scheduled,false);
});

test('audio loop callbacks wait for a game boundary and do not survive a song replacement',()=>{
  const s=setup(),a=s.audio;let loops=0;a.onLoop=()=>loops++;a.musicPlay(1);s.advance(.016);
  s.advance(9);s.advance(2);assert.equal(loops,0);assert.equal(a.pendingLoops,1);
  a.update(0);assert.equal(loops,1);a.update(0);assert.equal(loops,1);
  s.advance(8);s.advance(2);assert.equal(a.pendingLoops,1);
  a.musicPlay(2);a.update(0);assert.equal(loops,1);assert.equal(a.pendingLoops,0);
  a.pendingLoops=2;a.musicStop();a.update(0);assert.equal(loops,1);
  a.dispose();assert.equal(s.listeners.size,0);
});

test('pause before the first audio tick prevents starting a pending track',()=>{
  const s=setup(),a=s.audio;a.musicPlay(1);a.musicPause(true);s.advance(30);
  assert.equal(s.starts,0);assert.equal(a.current,null);
  a.musicPause(false);s.advance(.016);assert.equal(s.starts,1);assert.equal(a.musicPosition(),0);
  a.dispose();
});

test('context suspension resets fade time and closed contexts stop their timer',()=>{
  const s=setup(),a=s.audio;a.musicFade(1,1);a.musicPlay(1);s.advance(.016);s.advance(.25);
  s.state('suspended');s.advance(100);assert.equal(a.musicVol,.25);
  s.state('running');s.advance(.25);assert.equal(a.musicVol,.5);
  s.state('closed');assert.equal(s.scheduled,false);assert.equal(s.cancels,1);a.dispose();
});

test('session restore replaces pending loop events, restores paused state and starts one timer',()=>{
  const s=setup(),a=s.audio;a.musicPlay(1);s.advance(.016);s.advance(9);s.advance(2);a.musicPause(true);
  const saved=structuredClone(a.captureSession());a.pendingLoops=42;s.advance(100);a.restoreSession(saved);
  assert.equal(a.pendingLoops,1);assert.equal(a.paused,true);assert.equal(s.cancels,1);assert.equal(s.scheduled,true);
  assert.deepEqual(a.captureSession(),saved);s.advance(100);assert.deepEqual(a.captureSession(),saved);
  let loops=0;a.onLoop=()=>loops++;a.update(0);assert.equal(loops,1);a.dispose();assert.equal(s.scheduled,false);
});
