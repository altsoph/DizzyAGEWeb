import {VFS,readTGA,assetName,prepareTileImages} from './assets.js';
import {LOCALE_PATH} from './localization.js';

const hash=async data=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),n=>n.toString(16).padStart(2,'0')).join('');
const encoder=new TextEncoder();
export async function assetFingerprint(vfs){
  const lines=[];for(const e of [...vfs.entries].filter(e=>!e.name.startsWith('__player__/')).sort((a,b)=>a.name<b.name?-1:a.name>b.name?1:0))lines.push(e.name+'\0'+await hash(e.data));
  return hash(encoder.encode(lines.join('\n')));
}

// Only an explicit manifest enables multi-game packages. Ordinary ZIPs still
// reject ambiguous multiple PAKs. No game executable is ever used.
export async function openBilingual(files,manifestPath,label,openFiles,readZip){
  const prefix=manifestPath.slice(0,-'bundle.json'.length),manifest=JSON.parse(new TextDecoder().decode(await files.get(manifestPath).arrayBuffer()));
  if(manifest.format!=='dizzyage-bilingual-1')throw Error('Unsupported bilingual package version.');
  const read=async key=>{
    const entry=manifest[key];if(!entry||typeof entry.path!=='string'||!/^[a-z0-9_./-]+$/.test(entry.path)||entry.path.split('/').some(p=>p==='..'||p==='.')||entry.path.startsWith('/'))throw Error('Invalid bilingual member path.');
    const file=files.get(prefix+entry.path);if(!file)throw Error('Bilingual package is missing '+entry.path);
    if(file.size>128*1024*1024)throw Error('Bilingual member exceeds the size limit.');
    const bytes=await file.arrayBuffer();if(await hash(bytes)!==entry.sha256)throw Error('Bilingual checksum mismatch: '+entry.path);return bytes;
  };
  const original=await openFiles(await readZip(await read('original')),label,false);
  const translated=await openFiles(await readZip(await read('translated')),label,false);
  const spec=JSON.parse(new TextDecoder().decode(await read('catalogue')));
  if(spec.format!=='dizzyage-locales-1'||!Array.isArray(spec.texts)||spec.texts.length>100000||!Array.isArray(spec.fonts)||spec.fonts.length>64)throw Error('Invalid bilingual catalogue.');
  if(original.vfs.entries.some(e=>e.name.startsWith('__player__/')))throw Error('Reserved paths in original game.');
  const ids=new Set(),texts=new Set();for(const t of spec.texts){
    if(!Number.isSafeInteger(t.id)||ids.has(t.id)||typeof t.en!=='string'||typeof t.ru!=='string'||texts.has(t.en)||/[^\x00-\xff]/.test(t.en+t.ru))throw Error('Invalid bilingual text entry.');
    ids.add(t.id);texts.add(t.en);
  }
  if(await assetFingerprint(original.vfs)!==manifest.originalFingerprint)throw Error('Original game fingerprint does not match the bilingual manifest.');
  const entries=[...original.vfs.entries],fonts=[];
  for(const [i,f] of spec.fonts.entries()){
    if(!Number.isSafeInteger(f.id)||typeof f.font!=='string'||typeof f.atlas!=='string'||!f.font.endsWith('.fnt')||!/\.(tga|png)$/.test(f.atlas))throw Error('Invalid bilingual font.');
    const font=translated.vfs.get(f.font),atlas=translated.vfs.get(f.atlas);if(!font||!atlas)throw Error('Bilingual font is missing.');
    const target={id:f.id,font:`__player__/fonts/${i}.fnt`,atlas:`__player__/fonts/${i}.${f.atlas.endsWith('.png')?'png':'tga'}`};fonts.push(target);
    entries.push({name:target.font,data:font},{name:target.atlas,data:atlas});
  }
  const tiles=[],tilePaths=new Set();
  if(spec.tiles!==undefined&&(!Array.isArray(spec.tiles)||spec.tiles.length>4096))throw Error('Invalid bilingual bitmap catalogue.');
  for(const [i,t] of (spec.tiles??[]).entries()){
    if(typeof t.original!=='string'||typeof t.atlas!=='string'||!t.original.endsWith('.tga')||!t.atlas.endsWith('.tga')||!Number.isSafeInteger(t.id)||assetName(t.original)?.id!==t.id||tilePaths.has(t.original))throw Error('Invalid bilingual bitmap.');
    const source=original.vfs.get(t.original),localized=translated.vfs.get(t.atlas);if(!source||!localized)throw Error('Bilingual bitmap is missing.');
    const a=readTGA(source),b=readTGA(localized);if(a.width!==b.width||a.height!==b.height)throw Error('Bilingual bitmap geometry changed.');
    for(let p=3;p<a.pixels.length;p+=4)if((a.pixels[p]>128)!==(b.pixels[p]>128))throw Error('Bilingual bitmap collision mask changed.');
    tilePaths.add(t.original);const target={...t,atlas:`__player__/tiles/${i}.tga`};tiles.push(target);entries.push({name:target.atlas,data:localized});
  }
  entries.push({name:LOCALE_PATH,data:encoder.encode(JSON.stringify({...spec,fonts,tiles,originalFingerprint:manifest.originalFingerprint}))});
  const vfs=new VFS(entries);vfs.writable=original.vfs.writable;vfs.modified=original.vfs.modified;vfs.configPath=original.vfs.configPath;
  await prepareTileImages(vfs);
  return {vfs,label};
}
