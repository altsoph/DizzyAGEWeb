import {readTileImage} from './assets.js';
import {upgradeSavedConditionals} from './gs.js';
import {SCROLL_CONSTANTS} from './display.js';
import {int} from './value.js';

// Bump when bytecode or runtime state semantics cease to be compatible.
export const SESSION_VERSION='dizzyage-js-session-2';
export function sessionClock({now=()=>performance.now(),time=0,frozen=false}={}){
  const clock={epoch:now(),time,frozen,
    read:()=>((clock.time+(clock.frozen?0:Math.trunc(now()-clock.epoch)))|0),
    pause:()=>{if(!clock.frozen){clock.time=clock.read();clock.frozen=true;}},
    resume:()=>{if(clock.frozen){clock.epoch=now();clock.frozen=false;}}
  };
  return clock;
}
const runtimeFields=['title','frame','outerFrame','accumulator','oldKeys','command','request','running','kill','exited',
  'infiniteLives','freezeEnergy','randomState','scriptDebug','debugSlots','debugLog','cool','developer','compiled','externalWebsite'];
const paintFields=['originX','originY','width','height','pixels','clip','color','shader','font','hud','commands'];
const select=(object,keys)=>Object.fromEntries(keys.map(key=>[key,object[key]]));
// Compiled functions are immutable. Re-cloning their tens of thousands of
// instruction objects dominated checkpoints in larger games. Cache their wire
// representation by identity, including old definitions still on the VM stack.
const bytecodeCache=new WeakMap();
const encode=new TextEncoder(),decode=new TextDecoder();
const bytecodeCodec='gs9-interned-1';
const legacyNumberToJSON=(_key,value)=>typeof value==='number'&&(!Number.isFinite(value)||Object.is(value,-0))?{$number:Object.is(value,-0)?'-0':String(value)}:value;
const legacyNumberFromJSON=(_key,value)=>value&&typeof value==='object'&&Object.hasOwn(value,'$number')?Number(value.$number):value;
const numberToJSON=(key,value)=>value&&typeof value==='object'&&!Array.isArray(value)&&(Object.hasOwn(value,'$number')||Object.hasOwn(value,'$object'))?{$object:Object.entries(value)}:legacyNumberToJSON(key,value);
const numberFromJSON=(key,value)=>value&&typeof value==='object'&&Object.hasOwn(value,'$object')?Object.fromEntries(value.$object):legacyNumberFromJSON(key,value);
function internBytecode(fn){
  // Generated data initializers repeat hundreds of thousands of instructions.
  // Store instruction operands and source locations in separate dictionaries:
  // the same literal occurs on many lines, and each location is used by several
  // operations. Do not discard location fields or any custom instruction data.
  const {code,...metadata}=fn,operations=[],locations=[],files=[],instructions=[];
  const operationIds=new Map(),locationIds=new Map(),fileIds=new Map();
  const intern=(value,pool,ids)=>{const key=JSON.stringify(value,numberToJSON);let id=ids.get(key);if(id===undefined){id=pool.length;ids.set(key,id);pool.push(value);}return id;};
  for(const instruction of code){
    const {loc,...operation}=instruction;
    instructions.push(intern(operation,operations,operationIds));
    if(loc===undefined){instructions.push(-1);continue;}
    let location=[-1,loc];
    if(loc&&typeof loc==='object'&&!Array.isArray(loc)&&typeof loc.file==='string'){
      const {file,...rest}=loc;let id=fileIds.get(file);if(id===undefined){id=files.length;fileIds.set(file,id);files.push(file);}location=[id,rest];
    }
    instructions.push(intern(location,locations,locationIds));
  }
  return [metadata,operations,locations,files,instructions];
}
function copyBytecodeValue(value){
  // Recreate independent instruction objects, as the previous JSON format did.
  // In particular, later localization may replace one instruction's literal.
  if(!value||typeof value!=='object')return value;
  return Array.isArray(value)?value.map(copyBytecodeValue):Object.fromEntries(Object.entries(value).map(([key,part])=>[key,copyBytecodeValue(part)]));
}
function unpackBytecode(wire){
  if(wire.codec===undefined)return JSON.parse(decode.decode(wire.body),legacyNumberFromJSON); // Existing session-2 checkpoints.
  if(wire.codec!==bytecodeCodec)throw Error(`Unsupported saved bytecode codec: ${wire.codec}`);
  const saved=JSON.parse(decode.decode(wire.body),numberFromJSON);
  const [metadata,operations,locations,files,instructions]=saved;
  if(!metadata||![operations,locations,files,instructions].every(Array.isArray)||instructions.length%2)throw Error('Invalid saved bytecode dictionaries.');
  const code=[];
  for(let i=0;i<instructions.length;i+=2){
    const operation=instructions[i],location=instructions[i+1];
    if(!Number.isInteger(operation)||operation<0||operation>=operations.length||!Number.isInteger(location)||location< -1||location>=locations.length)throw Error('Invalid saved bytecode index.');
    const instruction=copyBytecodeValue(operations[operation]);
    if(location!==-1){
      const [file,loc]=locations[location];
      if(file===-1)instruction.loc=copyBytecodeValue(loc);
      else{
        if(!Number.isInteger(file)||file<0||file>=files.length)throw Error('Invalid saved bytecode source file.');
        instruction.loc={...copyBytecodeValue(loc),file:files[file]};
      }
    }
    code.push(instruction);
  }
  return {...metadata,code};
}
function packFunction(fn){
  if(!bytecodeCache.has(fn)){
    const compact=Array.isArray(fn.code);
    bytecodeCache.set(fn,fn.native?{name:fn.name,native:true}:{name:fn.name,...(compact?{codec:bytecodeCodec}:{}),body:encode.encode(JSON.stringify(compact?internBytecode(fn):fn,compact?numberToJSON:legacyNumberToJSON))});
  }
  return bytecodeCache.get(fn);
}
function packRows(rows){
  const offsets=new Uint32Array(rows.length+1);for(let i=0;i<rows.length;i++)offsets[i+1]=offsets[i]+rows[i].length;
  const data=new Int32Array(offsets.at(-1));for(let i=0;i<rows.length;i++)data.set(rows[i],offsets[i]);
  return {offsets,data};
}
function unpackRows({offsets,data},typed){
  return Array.from({length:offsets.length-1},(_,i)=>{const row=data.slice(offsets[i],offsets[i+1]);return typed?row:Array.from(row);});
}

export function captureSession(game){
  // Clone ONE graph: GS references can point into globals, latent locals and file
  // handles. Serializing those separately silently breaks pointer identity.
  const functions=game.env.functions.map(packFunction),frameFunctions=game.latent.frames.map(frame=>packFunction(frame.fn));
  const state=structuredClone({version:SESSION_VERSION,clock:game.clock(),runtime:select(game,runtimeFields),
    g:game.g,density:game.density,materialColors:game.materialColors,handlerData:game.handlerData,
    player:{data:game.player.data,input:game.player.input,debug:game.player.debug},
    map:{...game.map,brushes:packRows(game.map.brushes),objects:packRows(game.map.objects),partitions:packRows(game.map.partitions)},material:game.material,present:game.present,colliders:game.colliders,dialogs:game.dialogs,
    env:{globals:game.env.globals,globalNames:game.env.globalNames,ids:game.env.ids,files:game.env.files},
    latent:{frames:game.latent.frames.map(frame=>({...frame,fn:null})),stack:game.latent.stack,result:game.latent.result,instructions:game.latent.instructions},
    input:{held:game.input.held,keys:game.input.keys,queue:game.input.queue},bindingCalls:game.bindingCalls,
    vfs:{writable:game.vfs.writable,modified:game.vfs.modified,handles:game.vfs.handles,next:game.vfs.next,configPath:game.vfs.configPath},
    paint:{...select(game.paint,paintFields),fonts:game.paint.fonts,cache:[...game.paint.cache.keys()],
      tiles:game.paint.tiles.map(({pixels,...tile})=>tile)},
    audio:game.audio.captureSession(),collectibles:game.collectibles?.capture(),journal:game.journal?.capture(),localization:game.localization.capture()
  });
  // Immutable bytecode has no references into mutable GS state. Reuse its cached
  // buffers here; IndexedDB makes the durable copy. Treat checkpoints as read-only.
  state.env.functions=functions;state.latent.frames.forEach((frame,i)=>{frame.fn=frameFunctions[i];});
  return state;
}

export function restoreSession(game,saved){
  if(saved?.version!==SESSION_VERSION)throw Error('This checkpoint belongs to an incompatible player version. Start the cached game again.');
  const state=structuredClone(saved);
  if(!(state.g instanceof Int32Array)||state.g.length!==256||state.player?.data?.length!==128||!(state.env?.globals instanceof Map))throw Error('The saved session is incomplete.');
  const natives=new Map(game.env.functions.filter(fn=>fn.native).map(fn=>[fn.name,fn]));
  const unpacked=new Map(),resolvedUndefined=new Set();
  const unpackFunction=fn=>{
    if(unpacked.has(fn))return unpacked.get(fn);
    if(fn.native){const native=natives.get(fn.name);if(!native)throw Error(`Saved session needs unknown native function ${fn.name}`);return native;}
    const result=unpackBytecode(fn);
    // Older players saved unresolved newer-engine calls as name-only entries.
    // Upgrade those in place, keeping every saved function ID/continuation.
    if(!result.code&&natives.has(result.name)){const native=natives.get(result.name);unpacked.set(fn,native);resolvedUndefined.add(result.name);return native;}
    if(game.localization.enabled){for(const i of result.code??[])if(i.op==='push'&&i.a?.t===3)i.a=game.localization.tag(i.a);}
    else if(fn.codec===bytecodeCodec||!result.code)bytecodeCache.set(result,fn);
    unpacked.set(fn,result);return result;
  };
  const functions=state.env.functions.map(unpackFunction);
  state.latent.frames=state.latent.frames.map(frame=>({...frame,fn:unpackFunction(frame.fn)}));
  for(const frame of state.latent.frames)if(!frame.fn?.code||frame.pc<0||frame.pc>=frame.fn.code.length)throw Error('Invalid saved script continuation.');
  // A state exported AFTER Pirate Life's typo failed has already advanced its
  // PC over the zero-argument call, but lacks the return value for the next pop.
  // Retry only that proven unresolved call. Earlier PlayerHurt must not repeat.
  const top=state.latent.frames.at(-1),call=top?.fn.code[top.pc-1];
  if(resolvedUndefined.has('SapleStopAll')&&top?.fn.name==='CollideObject_8505_1'&&
    call?.op==='call'&&call.b===0&&call.a==='SapleStopAll'&&
    call.loc?.file==='data/scripts/minerails.gs'&&top.fn.code[top.pc]?.op==='pop'&&state.latent.stack.length===top.base)top.pc--;
  state.map.brushes=unpackRows(state.map.brushes,true);state.map.objects=unpackRows(state.map.objects,true);state.map.partitions=unpackRows(state.map.partitions,false);
  // Keep the runtime objects captured by native binding closures in place.
  Object.assign(game,state.runtime);game.g.set(state.g);game.density.set(state.density);
  game.freezeEnergy=Boolean(state.runtime.freezeEnergy); // off in older checkpoints
  game.materialColors.set(state.materialColors);game.handlerData.set(state.handlerData);
  game.player.data.set(state.player.data);game.player.input=state.player.input;game.player.debug=state.player.debug;
  Object.assign(game.map,state.map);Object.assign(game.vfs,state.vfs);
  game.material=state.material;game.present=state.present;game.colliders=state.colliders;game.dialogs=state.dialogs;
  Object.assign(game.env,state.env,{functions,compiling:new Set()});Object.assign(game.latent,state.latent);
  // Undefined constants in old compiled code resolve through these same cells.
  // Append absent globals; preserve saved IDs, references and deliberate overrides.
  for(const [name,value] of Object.entries(SCROLL_CONSTANTS)){
    const c=game.env.globals.get(name);
    if(!c)game.env.define(name,int(value));else if(c.value.t===0)c.value=int(value);
  }
  // Newly supported names absent from an older checkpoint belong at the end;
  // never replace a real script definition or renumber existing functions.
  for(const [name,fn] of natives)if(!game.env.ids.has(name))game.env.native(name,fn.native);
  Object.assign(game.input,state.input);game.bindingCalls=state.bindingCalls;game.trace=[];game.traceEnabled=false;
  const {tiles,cache,...paint}=state.paint;Object.assign(game.paint,paint);game.paint.cache=new Map();
  // Paint.loadTiles decodes immutable VFS entries, not the writable overlay.
  for(const path of cache){const entry=game.vfs.files.get(path);if(!entry)throw Error(`Cached game is missing tile ${path}`);game.paint.cache.set(path,readTileImage(entry.data));}
  game.paint.tiles=tiles.map(tile=>{const image=game.paint.cache.get(tile.path);if(!image)throw Error(`Missing cached tile ${tile.path}`);return {...image,...tile};});
  game.paint.tileIds=new Map(game.paint.tiles.map(tile=>[tile.id,tile]));
  game.configureDisplay();
  // Collision pixels are derived data. Rebuild with the 2.4 frame-clipping fix
  // without running room scripts, moving the player or touching quest state.
  game.refreshMaterial();
  game.localization.restore(state.localization);
  upgradeSavedConditionals(game.env,name=>game.vfs.text(name));
  game.audio.restoreSession(state.audio);
  game.collectibles?.restore(state.collectibles);
  game.journal?.restore(state.journal);
  return state.clock;
}
