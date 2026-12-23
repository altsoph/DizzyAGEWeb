import {bytesToString,normalize} from './assets.js';

export function iniSettings(vfs,path){
  const bytes=vfs.get(path),out=new Map();let section='';
  const text=bytes?.[0]===255&&bytes[1]===254?new TextDecoder('utf-16le').decode(bytes):bytes?.[0]===239&&bytes[1]===187&&bytes[2]===191?new TextDecoder().decode(bytes):bytes?bytesToString(bytes):'';
  for(const line of text.split(/\r?\n/)){
    const group=/^\s*\[([^\]]+)\]/.exec(line);if(group){section=group[1].trim().toLowerCase()+'/';continue;}
    const entry=/^\s*([^=;#]+?)\s*=\s*(.*)/.exec(line);if(entry){const key=section+entry[1].trim().toLowerCase();if(!out.has(key))out.set(key,entry[2].trim().replace(/^(["'])(.*)\1$/,'$2'));}
  }
  return out;
}
// E9System::ini_getint uses scanf("%i"): decimal, hexadecimal and leading-zero
// octal; a malformed value leaves the caller's default untouched.
export function iniInteger(value,fallback){
  const m=/^\s*([+-]?)(0[xX][\da-fA-F]+|0[0-7]*|[1-9]\d*)/.exec(value??'');
  if(!m)return fallback;
  const n=m[2],base=/^0x/i.test(n)?16:n.startsWith('0')?8:10;
  return ((m[1]==='-'?-1:1)*parseInt(n,base))|0;
}
export function configPath(vfs){
  // Loader metadata preserves the original EXE/PAK basename across sessions.
  const explicit=vfs.configPath;
  if(explicit!==undefined){if(typeof explicit!=='string'||!/^[^/\\:]+\.ini$/i.test(explicit))throw Error('Invalid game INI filename.');return normalize(explicit);}
  if(vfs.get('dizzy.ini'))return 'dizzy.ini';
  const candidates=[...new Set([...vfs.entries.map(e=>e.name),...vfs.writable.keys()])].filter(n=>/^[^/]+\.ini$/i.test(n));
  if(candidates.length>1)throw Error('Multiple game INI files: reopen the original ZIP so its EXE/PAK basename can identify the configuration.');
  return candidates[0]??'dizzy.ini';
}
export function gameConfig(vfs){
  const path=configPath(vfs),values=iniSettings(vfs,path);
  const get=(key,fallback)=>iniInteger(values.get(key),fallback);
  const actions=['left','right','up','down','jump','action','menu'];
  const defaults=[[203,44],[205,45],[200,37],[208,50],[57,57],[28,28],[1,1]];
  return {path,values,inputEnabled:!!get('input/enabled',1)&&!!get('input/keyboard',1),audioEnabled:!!get('audio/enabled',1),
    fxVolume:get('audio/volfx',100),musicVolume:get('audio/volmusic',100),
    keys:actions.map((action,i)=>defaults[i].map((n,j)=>get(`input/key${j+1}_${action}`,n)))};
}
