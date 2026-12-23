import {isPNG,readPNG} from './png.js';
const preparedImages=new WeakMap();
// Decode asynchronous formats before the first simulation tick. Derived pixels
// stay outside VFS entries, source fingerprints and persisted game packages.
export async function prepareTileImages(vfs){
  for(const e of vfs.entries)if(e.name.endsWith('.png')&&!preparedImages.has(e.data))preparedImages.set(e.data,await readPNG(e.data));
}
export function readTileImage(bytes){
  if(!isPNG(bytes))return readTGA(bytes);
  const image=preparedImages.get(bytes);if(!image)throw Error('PNG tiles must be prepared before starting the game');return image;
}
export const normalize=p=>p.replaceAll('\\','/').toLowerCase();
export const bytesToString=bytes=>{let s='';for(let i=0;i<bytes.length;i+=8192)s+=String.fromCharCode(...bytes.subarray(i,i+8192));return s;};
export const stringToBytes=s=>Uint8Array.from(s,c=>c.charCodeAt(0)&255);
async function inflate(bytes,size){
  if(!size)return new Uint8Array();
  const stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate'));
  const out=new Uint8Array(await new Response(stream).arrayBuffer());
  if(out.length!==size)throw Error(`Decompressed size ${out.length}, expected ${size}`);return out;
}
export async function readPak(buffer){
  const bytes=new Uint8Array(buffer),v=new DataView(buffer);
  // PakUtil.cpp::UnpakReadHeader: v1 has the same directory/member format,
  // but its header ends after the directory checksum (no v2 crc2 field).
  if(bytes.length<24 || ![0x014b4150,0x024b4150].includes(v.getUint32(0,true)) || bytes[3]===2&&bytes.length<28)throw Error('Not a DizzyAGE v1/v2 PAK');
  const count=v.getUint32(4,true),offset=v.getUint32(8,true),packed=v.getUint32(12,true),length=v.getUint32(16,true);
  if(count>100000||length>64e6||offset+packed>bytes.length)throw Error('Invalid PAK directory');
  const compressed=bytes.subarray(offset,offset+packed);
  if(compressed.reduce((sum,x)=>(sum+x)>>>0,0)!==v.getUint32(20,true))throw Error('PAK checksum mismatch or protected directory');
  const fat=await inflate(compressed,length),f=new DataView(fat.buffer);const entries=[];let p=0,total=0;
  while(p<fat.length){
    if(p+17>fat.length)throw Error('Truncated PAK entry');
    const flags=f.getUint32(p,true),start=f.getUint32(p+4,true),sizec=f.getUint32(p+8,true),size=f.getUint32(p+12,true);
    const end=fat.indexOf(0,p+16);if(end<0||start+sizec>bytes.length)throw Error('Invalid PAK member');
    const name=bytesToString(fat.subarray(p+16,end));p=end+1;total+=size;
    if(size>128e6||total>512e6)throw Error('PAK expansion limit exceeded');
    const data=flags&1?await inflate(bytes.subarray(start,start+sizec),size):bytes.slice(start,start+size);
    if(data.length!==size)throw Error(`Truncated member ${name}`);
    entries.push({name:normalize(name),data,flags,backend:flags&1?'pakz':'pak'});
  }
  if(entries.length!==count)throw Error('PAK file count mismatch');
  return entries;
}
export class VFS{
  constructor(entries=[]){this.entries=entries;this.files=new Map(entries.map(e=>[e.name,e]));this.writable=new Map();this.modified=new Map();this.handles=new Map();this.next=1;}
  get(name){name=normalize(name);return this.writable.get(name)??this.files.get(name)?.data;}
  text(name){const data=this.get(name);if(!data)throw Error(`Missing game file: ${name}`);return bytesToString(data);}
  list(path){path=normalize(path).replace(/\/?$/,'/');return this.entries.filter(e=>e.name.startsWith(path));}
  open(name,mode=0){name=normalize(name);let data=this.get(name);if(mode!==1&&!data)return null;if(mode===1)data=new Uint8Array();if(!data)data=new Uint8Array();const h={id:this.next++,name,mode,data:data.slice(),pos:0,backend:mode||this.writable.has(name)?'disk':this.files.get(name)?.backend??'disk'};this.handles.set(h.id,h);return h;}
  close(h){if(!h||!this.handles.has(h.id))return 0;if(h.mode){h.data=h.data.slice();this.writable.set(h.name,h.data);this.modified.set(h.name,Math.max(Date.now(),(this.modified.get(h.name)??0)+1));this.onWrite?.(h.name,h.data);}this.handles.delete(h.id);return 1;}
  read(h,n){if(!h)return new Uint8Array();const out=h.data.slice(h.pos,h.pos+n);h.pos+=out.length;return out;}
  write(h,data){
    if(!h||!h.mode)return 0;
    const length=Math.max(h.data.length,h.pos+data.length),capacity=h.data.buffer.byteLength-h.data.byteOffset;
    // Save scripts write one integer at a time. Keep spare capacity behind a
    // logical-length view instead of copying the entire file for every word.
    let out;
    if(length>capacity){out=new Uint8Array(Math.max(length,capacity*2,256));out.set(h.data);}
    else out=new Uint8Array(h.data.buffer,h.data.byteOffset,Math.max(length,h.data.length));
    out.set(data,h.pos);h.pos+=data.length;h.data=out.subarray(0,length);return data.length;
  }
  seek(h,n,origin){if(!h)return 0;let p=origin===1?h.pos+n:origin===2?h.data.length+(h.backend.startsWith('pak')?-n:n):n;if(h.backend.startsWith('pak'))p=Math.min(h.data.length,Math.max(0,p));if(p<0)return 0;h.pos=p;return 1;}
}
export function readTGA(bytes){
  const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);if(bytes.length<18)throw Error('TGA header truncated');
  const type=bytes[2],w=v.getUint16(12,true),h=v.getUint16(14,true),depth=bytes[16],bpp=depth/8;
  if(!w||!h||![8,24,32].includes(depth)||![2,3].includes(type)||18+w*h*bpp>bytes.length)throw Error('Unsupported or truncated TGA');
  const pixels=new Uint8ClampedArray(w*h*4);for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const src=18+(x+(bytes[17]&32?y:h-y-1)*w)*bpp,dst=(x+y*w)*4;
    if(depth===8){pixels[dst]=pixels[dst+1]=pixels[dst+2]=255;pixels[dst+3]=bytes[src];}
    else {pixels[dst]=bytes[src+2];pixels[dst+1]=bytes[src+1];pixels[dst+2]=bytes[src];pixels[dst+3]=depth===32?bytes[src+3]:255;}
  }return {width:w,height:h,pixels};
}
// DizPaint/DizSound use sscanf("%i %s %i"). Format whitespace may match
// zero characters: e.g. 1018_inside_1_left.tga is a valid tile with ID 1018.
function scanAssetInteger(text){
  const m=/^[ \t\r\n\v\f]*([+-]?)(0[xX][\da-fA-F]*|0[0-7]*|[1-9]\d*)/.exec(text);
  if(!m)return null;
  const digits=m[2],base=/^0x/i.test(digits)?16:digits[0]==='0'?8:10;
  return {value:((m[1]==='-'?-1:1)*(parseInt(digits,base)||0))|0,length:m[0].length};
}
export function assetName(name){
  const base=name.split(/[\\/]/).at(-1),id=scanAssetInteger(base);if(!id||id.value===-1)return null;
  const tail=base.slice(id.length),word=/^[ \t\r\n\v\f]*([^ \t\r\n\v\f]+)/.exec(tail);
  const frames=word?scanAssetInteger(tail.slice(word[0].length)):null;
  return {id:id.value,name:word?.[1]??'',frames:Math.max(1,frames?.value??1)};
}
export function readFont(bytes){
  if(bytesToString(bytes.subarray(0,4))!=='FNT0'||bytes.length<24)throw Error('Invalid FNT0 font');
  const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),glyphs=Array.from({length:256},()=>({x:0,y:0,w:0}));
  for(let i=32;i<160;i++)glyphs[i]={x:(i-32)%8*8,y:Math.trunc((i-32)/8)*8,w:8};
  for(let p=24;p+6<=bytes.length;p+=6)glyphs[bytes[p]]={x:v.getUint16(p+1,true),y:v.getUint16(p+3,true),w:bytes[p+5]};
  return {chrw:v.getUint16(4,true),chrh:v.getUint16(6,true),ofsx:v.getInt16(8,true),ofsy:v.getInt16(10,true),scale:v.getUint16(16,true)/100,aspect:v.getUint16(18,true)/100,italic:v.getUint16(20,true),glyphs};
}
