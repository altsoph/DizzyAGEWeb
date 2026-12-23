import {VFS,prepareTileImages} from './assets.js';
import {Runtime} from './runtime.js';
import {restoreSession} from './session.js';
import {GSVM} from './gs.js';
import {str} from './value.js';
import {mergeSaveFiles} from '../save-store.js';

const path='data/save-compatibility.json';
const value=(globals,name)=>globals.get(name)?.value?.v;
export function sameGamePackage(a,b){
  if(a===b)return true;
  if(a.length!==b.length)return false;
  const files=new Map(a.map(e=>[e.name,e.data]));
  return b.every(({name,data})=>{const bytes=files.get(name);return bytes?.length===data.length&&(bytes===data||bytes.every((v,i)=>v===data[i]));});
}
export function saveCompatibility(vfs){
  const bytes=vfs.get(path);if(!bytes)return null;
  const c=JSON.parse(new TextDecoder().decode(bytes));
  if(c.format!=='dizzyage-save-compatibility-1'||typeof c.id!=='string'||!c.id||!Number.isSafeInteger(c.schema)||c.schema<1||
    !['export','import'].every(k=>/^[A-Za-z_]\w*$/.test(c[k]??''))||c.canExport!==undefined&&!/^[A-Za-z_]\w*$/.test(c.canExport))throw Error('Invalid save compatibility declaration.');
  return c;
}
// Declarations belong to the game author. Matching filenames or titles are not
// evidence of compatibility; arbitrary games retain their exact snapshots.
export function compatibleUpdate(next,previous){
  const target=saveCompatibility(next.vfs);if(!target)return null;
  const globals=previous.session.state.env.globals;
  if(typeof value(next.env.globals,'GAME_ID')!=='string'||!value(next.env.globals,'GAME_ID'))throw Error('A save compatibility declaration needs a stable GAME_ID.');
  if(value(next.env.globals,'GAME_ID')!==value(globals,'GAME_ID'))return null;
  const source=saveCompatibility(new VFS(previous.game.entries));
  if(source){
    if(source.id!==target.id||source.schema!==target.schema)throw Error('Save schema changed. The current session has been kept. Use an explicitly migrated save for this version.');
    return {source,target};
  }
  // A new declaration may explicitly support older releases made before this
  // protocol existed. The native loader still validates the entire save file.
  const legacy=target.legacy?.find(c=>c.gameId===value(globals,'GAME_ID')&&Array.isArray(c.values)&&c.values.includes(value(globals,c.global)));
  if(!legacy)throw Error('This older release has no declared save compatibility. The current session has been kept.');
  return {source:target,target};
}
function invoke(game,name,args=[]){
  const vm=new GSVM(game.env);vm.start(name,args);
  // The contract requires synchronous, bounded SaveGame/LoadGame functions.
  // No game ticks, input, audio callbacks or latent scripts run during transfer.
  vm.run(32000000);
  if(vm.frames.length)throw Error('Save transfer yielded. Finish the active save or dialogue first.');
  return vm.result?.v;
}
export async function transferProgress(next,previous,plan){
  const saved=previous.session.state;
  if(saved.latent.frames.length||saved.runtime.request!==-1||[...saved.vfs.handles.values()].some(h=>h.mode))throw Error('A script or file operation is still running. Finish it before updating the game.');
  // Execute the old exporter in an isolated copy. Even a failed exporter cannot
  // modify the live game, its files or the original checkpoint.
  const old=new Runtime(new VFS(previous.game.entries),{clock:()=>saved.clock});
  try{
    await prepareTileImages(old.vfs);
    restoreSession(old,saved);
    // The isolated exporter has no AudioContext. Read the saved cursor without
    // decoding/playing old audio or letting its music callbacks advance quests.
    old.audio.musicPlaying=()=>saved.audio.next?.id??-1;
    old.audio.musicPosition=()=>!saved.audio.next?-1:saved.audio.current?.proto===saved.audio.next?Math.trunc(Math.fround(saved.audio.current.position*1000)):saved.audio.start;
    if(plan.source.canExport&&!invoke(old,plan.source.canExport))return false;
    const file='__player_transfer__.gam';
    if(!invoke(old,plan.source.export,[str(file)]))throw Error('The old game could not export its progress. The current session has been kept.');
    const bytes=old.vfs.writable.get(file);
    if(!bytes?.length||bytes.length>32*1024*1024)throw Error('The game produced an invalid transfer save.');
    next.infiniteLives=Boolean(saved.runtime.infiniteLives);next.freezeEnergy=Boolean(saved.runtime.freezeEnergy);next.boot();
    const existing=next.vfs.writable.get(file),modified=next.vfs.modified.get(file);
    next.vfs.writable.set(file,bytes);
    try{
      if(!invoke(next,plan.target.import,[str(file)]))throw Error('The new game rejected the save. The current session has been kept.');
    }finally{
      if(existing)next.vfs.writable.set(file,existing);else next.vfs.writable.delete(file);
      if(modified!==undefined)next.vfs.modified.set(file,modified);else next.vfs.modified.delete(file);
    }
    mergeSaveFiles(next.vfs,saved.vfs);
    // Player features are independent of compiled GS code. Keep their history,
    // timing and random stream; the game loader rebuilds all native progress.
    for(const key of ['frame','outerFrame','accumulator','randomState','infiniteLives','freezeEnergy'])if(saved.runtime[key]!==undefined)next[key]=saved.runtime[key];
    next.input.clear();next.oldKeys=0;
    next.journal.restore(structuredClone(saved.journal));
    for(let i=0;i<next.dialogs.length;i++)if(next.dialogs[i].text===saved.dialogs[i]?.text&&saved.dialogs[i]?.journal)next.dialogs[i].journal=structuredClone(saved.dialogs[i].journal);
    next.collectibles.restore(structuredClone(saved.collectibles));
    next.localization.restore(structuredClone(saved.localization));
    next.refreshMaterial();next.gather();next.draw();
    return true;
  }finally{old.audio.dispose?.();}
}
