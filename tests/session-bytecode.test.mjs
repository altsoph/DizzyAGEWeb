import test from 'node:test';
import assert from 'node:assert/strict';
import {VFS} from '../src/engine/assets.js';
import {Runtime} from '../src/engine/runtime.js';
import {captureSession,restoreSession} from '../src/engine/session.js';

const encoder=new TextEncoder();
const legacyReplacer=(_key,value)=>typeof value==='number'&&(!Number.isFinite(value)||Object.is(value,-0))?{$number:Object.is(value,-0)?'-0':String(value)}:value;
const legacyWire=fn=>fn.native?{name:fn.name,native:true}:{name:fn.name,body:encoder.encode(JSON.stringify(fn,legacyReplacer))};
function runtime(source){const game=new Runtime(new VFS());game.compiled=true;game.env.compile(source,'<bytecode-checkpoint>');return game;}

test('compact bytecode deduplicates generated data without changing instructions or suspended continuation',()=>{
  const values=Array.from({length:512},(_,i)=>i%8),game=runtime(`tab data; int result; func pending(){data={${values.join(',')}};stop;result=data[31];}`);
  game.latent.start('pending');game.latent.run();
  const fn=game.env.functions[game.env.ids.get('pending')],saved=captureSession(game),wire=saved.env.functions[game.env.ids.get('pending')];
  assert.equal(wire.codec,'gs9-interned-1');
  assert.ok(wire.body.length<legacyWire(fn).body.length/4,'repeated source locations and constants are stored once');
  assert.equal(saved.latent.frames[0].fn,wire,'active and declared function retain one wire identity');
  const restored=new Runtime(new VFS());restoreSession(restored,saved);
  const result=restored.env.functions[restored.env.ids.get('pending')];
  assert.equal(restored.latent.frames[0].fn,result);
  // The old JSON representation omitted undefined fields on instructions.
  assert.deepEqual(JSON.parse(JSON.stringify(result)),JSON.parse(JSON.stringify(fn)));
  assert.deepEqual(captureSession(restored).env.functions[restored.env.ids.get('pending')],wire);
  restored.latent.run();assert.equal(restored.env.globals.get('result').value.v,7);
  assert.equal(game.env.globals.get('result').value.v,0);
});

test('compact bytecode preserves special numbers and arbitrary instruction/function/location metadata',()=>{
  const game=runtime('func data(){return 1.0;}');
  const fn=game.env.functions[game.env.ids.get('data')],special={values:[-0,NaN,Infinity,-Infinity],nested:{text:'данные',literal:{$number:'Infinity'},alsoLiteral:{$object:[['x',5]]}}};
  fn.custom=structuredClone(special);
  for(const [i,instruction]of fn.code.entries()){
    instruction.custom=structuredClone(special);
    instruction.loc=i%3===0?{file:'data/scripts/пример.gs',line:42,extra:structuredClone(special)}:i%3===1?null:['custom',structuredClone(special)];
  }
  fn.code.find(i=>i.op==='push'&&i.a?.t===2).a.v=-0;
  const saved=captureSession(game),restored=new Runtime(new VFS());restoreSession(restored,saved);
  const result=restored.env.functions[restored.env.ids.get('data')];
  assert.deepEqual(result.custom,special);
  for(let i=0;i<fn.code.length;i++){
    assert.deepEqual(result.code[i].custom,fn.code[i].custom);assert.deepEqual(result.code[i].loc,fn.code[i].loc);
    assert.notEqual(result.code[i].custom,fn.code[i].custom);
  }
  assert.ok(Object.is(restored.env.invoke('data').v,-0));
  const again=new Runtime(new VFS());restoreSession(again,captureSession(restored));
  assert.deepEqual(again.env.functions[again.env.ids.get('data')].custom,special);
});

test('legacy bodies restore old dynamic stack definitions and are upgraded on the next checkpoint',()=>{
  const game=runtime('int result; func pending(){stop;result=17;} func huge(){return 1e999;}');
  game.latent.start('pending');game.latent.run();game.env.compile('func pending(){result=99;}','<new-definition>');
  const saved=captureSession(game),wires=new Map(),old=fn=>{if(!wires.has(fn))wires.set(fn,legacyWire(fn));return wires.get(fn);};
  saved.env.functions=game.env.functions.map(old);saved.latent.frames.forEach((frame,i)=>{frame.fn=old(game.latent.frames[i].fn);});
  const restored=new Runtime(new VFS());restoreSession(restored,saved);
  assert.notEqual(restored.latent.frames[0].fn,restored.env.functions[restored.env.ids.get('pending')]);
  assert.equal(restored.env.invoke('huge').v,Infinity);
  const upgraded=captureSession(restored);assert.equal(upgraded.env.functions[restored.env.ids.get('pending')].codec,'gs9-interned-1');assert.equal(upgraded.latent.frames[0].fn.codec,'gs9-interned-1');
  restored.latent.run();assert.equal(restored.env.globals.get('result').value.v,17);
  restored.env.invoke('pending');assert.equal(restored.env.globals.get('result').value.v,99);
});

test('unknown compact codecs fail before replacing the live runtime',()=>{
  const game=runtime('func probe(){return 7;}'),saved=captureSession(game);
  saved.env.functions[game.env.ids.get('probe')].codec='future';
  const restored=new Runtime(new VFS()),before=restored.snapshot();
  assert.throws(()=>restoreSession(restored,saved),/Unsupported saved bytecode codec/);assert.deepEqual(restored.snapshot(),before);
});
