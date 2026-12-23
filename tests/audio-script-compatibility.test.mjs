import test from 'node:test';
import assert from 'node:assert/strict';
import {Runtime} from '../src/engine/runtime.js';
import {VFS} from '../src/engine/assets.js';
import {captureSession,restoreSession} from '../src/engine/session.js';
import {packStateGraph,unpackStateGraph} from '../src/engine/state-file.js';

const make=()=>new Runtime(new VFS());
const roundTrip=async state=>unpackStateGraph(await packStateGraph(state).arrayBuffer());
test('the exact SapleStopAll alias delegates to SampleStopAll, including its optional ID',()=>{
  const game=make(),calls=[];game.audio.sampleStopAll=(...args)=>calls.push(args);
  game.audio.musicStop=()=>assert.fail('stopping samples must not stop music');
  game.env.compile('func all(){SapleStopAll();} func selected(){SapleStopAll(7);} func correct(){SampleStopAll();}');
  game.env.invoke('all');game.env.invoke('selected');game.env.invoke('correct');
  assert.deepEqual(calls,[[],[7],[]]);
  game.env.compile('func broken(){SampleStpoAll();}');
  assert.throws(()=>game.env.invoke('broken'),/Undefined GS9 function SampleStpoAll/);
});

test('legacy unresolved mine-cart call restores at the same function ID and continues after it',async()=>{
  const old=make();
  // Recreate the previous native registry: the new alias is appended last.
  const appended=old.env.ids.get('SapleStopAll');assert.equal(appended,old.env.functions.length-1);
  old.env.functions.pop();old.env.ids.delete('SapleStopAll');
  old.env.compile('int hurt; int reset; func PlayerHurt(n){hurt+=n;} func ResetMine(){reset++;} func CollideObject_8505_1(){PlayerHurt(10);stop;SapleStopAll();ResetMine();}');
  old.latent.start('CollideObject_8505_1');old.latent.run();
  const aliasId=old.env.ids.get('SapleStopAll');assert(!old.env.functions[aliasId].native);assert(!old.env.functions[aliasId].code);
  const saved=await roundTrip(captureSession(old)),before=structuredClone(saved),ids=[...old.env.ids];
  const restored=make();restoreSession(restored,saved);
  for(const [name,id]of ids)assert.equal(restored.env.ids.get(name),id);
  assert(restored.env.functions[aliasId].native);
  assert.deepEqual(captureSession(restored).player,saved.player);
  assert.deepEqual(restored.g,saved.g);
  let stopped=0;restored.audio.sampleStopAll=()=>stopped++;
  restored.latent.run();assert.equal(stopped,1);
  assert.equal(restored.env.globals.get('hurt').value.v,10,'prior damage is not replayed');
  assert.equal(restored.env.globals.get('reset').value.v,1,'handler continues to reset the cart');
  assert.equal(restored.latent.frames.length,0);assert.deepEqual(saved,before,'source checkpoint is untouched');
  const again=make();restoreSession(again,await roundTrip(captureSession(restored)));
  assert.equal(again.env.ids.get('SapleStopAll'),aliasId);assert(again.env.functions[aliasId].native);
});

test('a game-defined SapleStopAll wins over the alias, including after reload',async()=>{
  const game=make();game.env.compile('int called;func SapleStopAll(){called++;} func run(){SapleStopAll();}');
  game.env.invoke('run');assert.equal(game.env.globals.get('called').value.v,1);
  const restored=make();restoreSession(restored,await roundTrip(captureSession(game)));
  restored.audio.sampleStopAll=()=>assert.fail('custom script must not be replaced');
  restored.env.invoke('run');assert.equal(restored.env.globals.get('called').value.v,2);
});

test('a checkpoint exported after the exact failed call retries it without repeating collision damage',async()=>{
  const old=make();old.env.functions.pop();old.env.ids.delete('SapleStopAll');
  old.env.compile('int hurt;int reset;func PlayerHurt(n){hurt+=n;}func ResetMine(){reset++;}func CollideObject_8505_1(){PlayerHurt(10);SapleStopAll();ResetMine();}','data/scripts/minerails.gs');
  old.latent.start('CollideObject_8505_1');assert.throws(()=>old.latent.run(),/Undefined GS9 function SapleStopAll/);
  const saved=await roundTrip(captureSession(old)),pc=saved.latent.frames[0].pc;
  const completedCall=structuredClone(saved);completedCall.latent.stack.push({t:0,v:0});
  const completed=make();restoreSession(completed,completedCall);
  assert.equal(completed.latent.frames[0].pc,pc,'an existing return value must not repeat the call');
  const restored=make();restoreSession(restored,saved);
  assert.equal(restored.latent.frames[0].pc,pc-1);assert.equal(saved.latent.frames[0].pc,pc);
  let stopped=0;restored.audio.sampleStopAll=()=>stopped++;
  restored.latent.run();assert.equal(stopped,1);
  assert.equal(restored.env.globals.get('hurt').value.v,10);
  assert.equal(restored.env.globals.get('reset').value.v,1);
  const again=make();restoreSession(again,await roundTrip(captureSession(restored)));
  assert.equal(again.latent.frames.length,0);assert.equal(again.env.globals.get('hurt').value.v,10);
});
