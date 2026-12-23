import test from 'node:test';
import assert from 'node:assert/strict';
import {attachInput,KEY_CODES} from '../src/engine/input.js';
import {VFS} from '../src/engine/assets.js';
test('keyboard modifier scan codes reach script polling and clear on blur',()=>{
  const handlers=new Map(),element={addEventListener:(n,f)=>handlers.set(n,f),removeEventListener:n=>handlers.delete(n),contains:()=>false};
  const runtime={vfs:new VFS(),input:{keys:new Set(),queue:[],held:0,clear(){runtime.input.keys.clear();runtime.input.queue=[];runtime.input.held=0;}}},detach=attachInput(runtime,element);
  const emit=(kind,code)=>handlers.get(kind)({target:element,code,preventDefault(){}});
  for(const code of ['ControlLeft','ControlRight','ShiftLeft','ShiftRight','AltLeft','AltRight']){emit('keydown',code);assert.ok(runtime.input.keys.has(KEY_CODES[code]));emit('keyup',code);assert.equal(runtime.input.keys.has(KEY_CODES[code]),false);}
  emit('keydown','ControlLeft');emit('keydown','ArrowRight');assert.equal(runtime.input.held,2);handlers.get('blur')();assert.equal(runtime.input.keys.size,0);assert.equal(runtime.input.held,0);detach();
});
