import {normalize,readPak,VFS,prepareTileImages} from './assets.js';
import {openBilingual} from './bilingual-package.js';

const MAX_FILE=128*1024*1024,MAX_TOTAL=512*1024*1024;
function safePath(path){
  path=normalize(path);
  if(!path||path.startsWith('/')||path.includes(':')||path.split('/').some(p=>p==='..'||p==='.'))throw Error('Invalid path in game package.');
  return path;
}
const crcTable=Uint32Array.from({length:256},(_,n)=>{for(let i=0;i<8;i++)n=(n>>>1)^((n&1)?0xedb88320:0);return n>>>0;});
function crc32(bytes){let n=0xffffffff;for(const b of bytes)n=(n>>>8)^crcTable[(n^b)&255];return (n^0xffffffff)>>>0;}

// Central-directory sizes also support ZIPs that use data descriptors.
// Only stored and DEFLATE members are needed for ordinary game distributions.
export async function readZip(buffer){
  const bytes=new Uint8Array(buffer),v=new DataView(buffer);
  if(bytes.length>MAX_TOTAL)throw Error('ZIP exceeds the 512 MiB size limit.');
  const rarPrefix=[0x52,0x61,0x72,0x21,0x1a,0x07];
  if(rarPrefix.every((b,i)=>bytes[i]===b)&&(bytes[6]===0||bytes[6]===1&&bytes[7]===0)){
    throw Error('This file is a RAR archive with a ZIP filename. Extract it and choose the game folder, or repack it as ZIP.');
  }
  let end=-1;
  for(let p=bytes.length-22;p>=Math.max(0,bytes.length-65557);p--){
    if(v.getUint32(p,true)===0x06054b50&&p+22+v.getUint16(p+20,true)===bytes.length){end=p;break;}
  }
  if(end<0)throw Error('Invalid ZIP directory.');
  const count=v.getUint16(end+10,true),size=v.getUint32(end+12,true),offset=v.getUint32(end+16,true);
  if(v.getUint16(end+4,true)||v.getUint16(end+6,true)||v.getUint16(end+8,true)!==count)throw Error('Split ZIP files are not supported.');
  if(count===65535||size===0xffffffff||offset===0xffffffff)throw Error('ZIP64 files are not supported.');
  if(offset+size>end)throw Error('Invalid ZIP directory bounds.');
  const entries=[],names=new Set();let p=offset,total=0;
  for(let i=0;i<count;i++){
    if(p+46>offset+size||v.getUint32(p,true)!==0x02014b50)throw Error('Truncated ZIP directory.');
    const flags=v.getUint16(p+8,true),method=v.getUint16(p+10,true),crc=v.getUint32(p+16,true),packed=v.getUint32(p+20,true),length=v.getUint32(p+24,true);
    const nameLength=v.getUint16(p+28,true),extra=v.getUint16(p+30,true),comment=v.getUint16(p+32,true),local=v.getUint32(p+42,true);
    if(p+46+nameLength+extra+comment>offset+size)throw Error('Truncated ZIP filename.');
    const name=safePath(new TextDecoder(flags&0x800?'utf-8':'windows-1252').decode(bytes.subarray(p+46,p+46+nameLength)));
    const date=v.getUint16(p+14,true),time=v.getUint16(p+12,true);
    const modified=new Date(1980+(date>>>9),((date>>>5)&15)-1,date&31,time>>>11,(time>>>5)&63,(time&31)*2).getTime();
    p+=46+nameLength+extra+comment;
    if(flags&1)throw Error('Password-protected ZIP files are not supported.');
    if(![0,8].includes(method))throw Error(`Unsupported ZIP compression for ${name}. Use a standard DEFLATE ZIP.`);
    if(local+30>offset||v.getUint32(local,true)!==0x04034b50)throw Error('Invalid ZIP member header.');
    const start=local+30+v.getUint16(local+26,true)+v.getUint16(local+28,true);
    total+=length;
    if(length>MAX_FILE||total>MAX_TOTAL||start+packed>offset)throw Error('ZIP member is too large or truncated.');
    if(name.endsWith('/'))continue;
    if(names.has(name))throw Error(`Duplicate ZIP filename: ${name}`);names.add(name);
    const compressed=bytes.subarray(start,start+packed);
    const data=method===0?compressed.slice():new Uint8Array(await new Response(new Blob([compressed]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
    if(data.length!==length||crc32(data)!==crc)throw Error(`ZIP checksum mismatch: ${name}`);
    entries.push({name,size:length,lastModified:modified,arrayBuffer:async()=>data.buffer});
  }
  return entries;
}

export async function openGameFiles(files,label='Selected game',allowBundle=true){
  const all=new Map();
  for(const file of files){const name=safePath(file.name);if(all.has(name))throw Error(`Duplicate game filename: ${name}`);all.set(name,file);}
  const manifests=[...all.keys()].filter(n=>n==='bundle.json'||n.endsWith('/bundle.json'));
  if(manifests.length){if(!allowBundle||manifests.length!==1)throw Error('Nested or ambiguous bilingual package.');return openBilingual(all,manifests[0],label,openGameFiles,readZip);}
  const pakNames=[...all.keys()].filter(n=>n.endsWith('.pak')&&!n.startsWith('__macosx/'));
  // 2.4 mounts <executable-basename>.pak. Executables are naming metadata only:
  // never load or run them. Prefer a unique EXE/PAK pair over unrelated archives.
  const paired=pakNames.filter(n=>all.has(n.slice(0,-4)+'.exe'));
  const standard=pakNames.filter(n=>n.split('/').at(-1)==='dizzy.pak');
  const candidates=paired.length?paired:standard.length?standard:pakNames;
  if(candidates.length>1)throw Error('More than one game found. Select the folder or ZIP for just one game.');
  let root='',packed=[];
  if(candidates.length){
    const name=candidates[0],file=all.get(name);root=name.slice(0,name.lastIndexOf('/')+1);
    if(file.size>MAX_FILE)throw Error('PAK exceeds the 128 MiB size limit.');
    packed=await readPak(await file.arrayBuffer());
  }else{
    const main=[...all.keys()].filter(n=>n.endsWith('data/scripts/dizzy.gs'));
    if(main.length>1)throw Error('More than one unpacked game found. Select just one game folder.');
    if(main.length)root=main[0].slice(0,-'data/scripts/dizzy.gs'.length);
    else if(all.has('scripts/dizzy.gs')){ // The selected directory was Data itself.
      const prefixed=[...all].map(([name,file])=>({name:'data/'+name,size:file.size,lastModified:file.lastModified,arrayBuffer:()=>file.arrayBuffer()}));
      return openGameFiles(prefixed,label);
    }else throw Error('No game found. Choose a folder or ZIP containing dizzy.pak or Data/Scripts/dizzy.gs.');
  }
  // F9_FileOpen searches the archive before disk. Keep the same precedence.
  const mounted=new Map(packed.map(e=>[safePath(e.name),e]));let total=packed.reduce((sum,e)=>sum+e.data.length,0);
  const saves=[];
  for(const [path,file] of all){
    if(!path.startsWith(root))continue;
    const name=path.slice(root.length);
    if(!name||name.endsWith('.pak')||mounted.has(name)&&!name.endsWith('.ini'))continue;
    // Executables, readmes and other distribution extras are not runtime assets.
    if(!name.startsWith('data/')&&!/\.(gam|ini|inf)$/i.test(name))continue;
    total+=file.size;
    if(file.size>MAX_FILE||total>MAX_TOTAL)throw Error('Game files exceed the loading size limit.');
    const data=new Uint8Array(await file.arrayBuffer());
    if(/\.(gam|ini)$/i.test(name))saves.push({name,data,modified:file.lastModified});
    else mounted.set(name,{name,data,flags:0,backend:'disk'});
  }
  if(!mounted.has('data/scripts/dizzy.gs'))throw Error('The game package has no Data/Scripts/dizzy.gs.');
  const vfs=new VFS([...mounted.values()]);
  await prepareTileImages(vfs);
  for(const save of saves){vfs.writable.set(save.name,save.data);vfs.modified.set(save.name,save.modified);}
  const pakBase=candidates[0]?.slice(root.length,-4),executables=[...all.keys()]
    .filter(n=>n.startsWith(root)&&/^[^/]+\.exe$/.test(n.slice(root.length)))
    .map(n=>n.slice(root.length,-4)).filter(n=>!/^(?:setup|unins\d*|uninstall|dizzyedit|dizzypack|install)$/i.test(n));
  if(pakBase&&(all.has(root+pakBase+'.exe')||vfs.get(pakBase+'.ini')))vfs.configPath=pakBase+'.ini';
  else if(!pakBase){
    const withIni=executables.filter(n=>vfs.get(n+'.ini')),choices=withIni.length?withIni:executables;
    if(choices.length===1)vfs.configPath=choices[0]+'.ini';
    else if(choices.length>1)throw Error('Multiple game executables/configurations found. Select one game folder.');
  }
  return {vfs,label};
}

export function openGameFolder(fileList){
  const files=Array.from(fileList);
  if(!files.length)throw Error('The selected folder is empty.');
  const first=files[0].webkitRelativePath??'',slash=first.indexOf('/');
  if(slash<0)throw Error('This browser did not provide folder paths. Choose a ZIP file instead.');
  const label=first.slice(0,slash),prefix=label+'/';
  return openGameFiles(files.map(file=>{
    if(!file.webkitRelativePath.startsWith(prefix))throw Error('Choose a single game folder.');
    return {name:file.webkitRelativePath.slice(prefix.length),size:file.size,lastModified:file.lastModified,arrayBuffer:()=>file.arrayBuffer()};
  }),label);
}

export async function openGameFile(file){
  if(file.size>MAX_TOTAL)throw Error('Game file exceeds the 512 MiB size limit.');
  if(/\.zip$/i.test(file.name))return openGameFiles(await readZip(await file.arrayBuffer()),file.name);
  if(/\.pak$/i.test(file.name))return openGameFiles([file],file.name);
  throw Error('Choose a DizzyAGE ZIP or PAK file, or open its game folder.');
}

export async function gameStorageKey(game){
  const id=game.env.globals.get('GAME_ID')?.value?.v;
  if(typeof id==='string'&&id)return `dizzyage.${encodeURIComponent(id==='YTTR030909'?id.toLowerCase():id)}.saves.v1`;
  // Non-template games may omit GAME_ID: isolate them by their compiled sources.
  const sources=game.env.files.map(name=>name+'\0'+game.vfs.text(name)).join('\0');
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(sources));
  return `dizzyage.source-${Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('')}.saves.v1`;
}
