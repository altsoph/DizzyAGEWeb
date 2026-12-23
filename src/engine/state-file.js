import {SESSION_VERSION} from './session.js';

const magic=new TextEncoder().encode('DIZZYAGE-STATE\n'),format='dizzyage-state-file-2',legacyFormat='dizzyage-state-file-1';
const maxBytes=512*1024*1024,maxHeader=192*1024*1024,maxNodes=8000000;
const views={Int8Array,Uint8Array,Uint8ClampedArray,Int16Array,Uint16Array,Int32Array,Uint32Array,Float32Array,Float64Array,BigInt64Array,BigUint64Array,DataView};
const invalid=()=>Error('This is not a complete player state file. Choose a .dizzy-state file made with Save state.');
const integer=n=>Number.isSafeInteger(n)&&n>=0;

// Portable structured graph: references (including cycles) remain shared, and
// typed views retain their backing buffers. No JS code or constructors from
// the file are evaluated. Binary data is stored directly, not as JSON numbers.
export function packStateGraph(root){
  const ids=new Map(),queue=[],nodes=[],buffers=[],records=[],shapes=new Map();
  const token=value=>{
    if(value===undefined)return ['u'];
    if(typeof value==='number'&&(!Number.isFinite(value)||Object.is(value,-0)))return ['n',Object.is(value,-0)?'-0':String(value)];
    if(typeof value==='bigint')return ['b',String(value)];
    if(value===null||['string','boolean','number'].includes(typeof value))return value;
    if(typeof value!=='object')throw Error('Unsupported value in player state.');
    if(!ids.has(value)){if(queue.length>=maxNodes)throw Error('Player state has too many objects.');ids.set(value,queue.length);queue.push(value);}
    return ['r',ids.get(value)];
  };
  const rootToken=token(root);
  for(let i=0;i<queue.length;i++){
    const v=queue[i],node=(...parts)=>nodes.push([i,...parts]);
    if(v instanceof ArrayBuffer){node('buffer',buffers.length);buffers.push(v);}
    else if(ArrayBuffer.isView(v)){
      const name=v.constructor.name;if(!Object.hasOwn(views,name))throw Error('Unsupported binary view in player state.');
      node('view',name,token(v.buffer),v.byteOffset,v instanceof DataView?v.byteLength:v.length);
    }else if(Array.isArray(v))node('array',Array.from(v,token));
    else if(v instanceof Map)node('map',[...v].map(([k,x])=>[token(k),token(x)]));
    else if(v instanceof Set)node('set',[...v].map(token));
    else if(v instanceof Date)node('date',v.toISOString());
    else{
      if(Object.getPrototypeOf(v)!==Object.prototype&&Object.getPrototypeOf(v)!==null)throw Error('Unsupported object in player state.');
      // GS tables have millions of small cells with the same property names.
      // Group records by shape, keeping a distinct ID for EVERY object: unlike
      // value deduplication this preserves mutable aliases and reference identity.
      const keys=Object.keys(v),shape=JSON.stringify(keys);let rows=shapes.get(shape);
      if(!rows){rows=[];shapes.set(shape,rows);records.push([keys,rows]);}
      rows.push(i);for(const key of keys)rows.push(token(v[key]));
    }
  }
  const header=new TextEncoder().encode(JSON.stringify({format,root:rootToken,nodeCount:queue.length,nodes,records,buffers:buffers.map(b=>b.byteLength)}));
  const size=magic.length+4+header.length+buffers.reduce((s,b)=>s+b.byteLength,0);
  if(header.length>maxHeader||size>maxBytes)throw Error('Player state is too large to export.');
  const prefix=new Uint8Array(magic.length+4);prefix.set(magic);new DataView(prefix.buffer).setUint32(magic.length,header.length,true);
  return new Blob([prefix,header,...buffers],{type:'application/octet-stream'});
}

export function unpackStateGraph(buffer){
  const bytes=new Uint8Array(buffer);
  if(bytes.length>maxBytes||bytes.length<magic.length+4||!magic.every((v,i)=>bytes[i]===v))throw invalid();
  const length=new DataView(buffer).getUint32(magic.length,true),start=magic.length+4;
  if(length>maxHeader||start+length>bytes.length)throw invalid();
  const h=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes.subarray(start,start+length)));
  if(![format,legacyFormat].includes(h.format)||!Array.isArray(h.nodes)||h.nodes.length>maxNodes||!Array.isArray(h.buffers)||h.buffers.length>maxNodes)throw invalid();
  const legacy=h.format===legacyFormat,count=legacy?h.nodes.length:h.nodeCount;
  if(!integer(count)||count>maxNodes||!legacy&&(!Array.isArray(h.records)||h.records.length>count||h.nodes.length>count))throw invalid();
  const records=legacy?[]:h.records;
  let offset=start+length;const buffers=h.buffers.map(n=>{if(!integer(n)||n>bytes.length-offset)throw invalid();const b=buffer.slice(offset,offset+n);offset+=n;return b;});
  if(offset!==bytes.length)throw invalid();
  const objects=new Array(count),assigned=new Uint8Array(count);
  const assign=(id,object)=>{if(!integer(id)||id>=count||assigned[id])throw invalid();assigned[id]=1;objects[id]=object;};
  // Legacy files number nodes by array position. V2 gives the (much smaller)
  // non-record list explicit IDs; record IDs share this same reference space.
  const nodeAt=i=>legacy?h.nodes[i]:h.nodes[i].slice(1);
  const nodeId=i=>legacy?i:h.nodes[i][0];
  for(let i=0;i<h.nodes.length;i++){
    if(!Array.isArray(h.nodes[i]))throw invalid();
    const n=nodeAt(i);let object;
    switch(n[0]){
      case 'array':object=[];break;
      case 'object':object={};break;
      case 'map':object=new Map();break;
      case 'set':object=new Set();break;
      case 'date':object=new Date(n[1]);if(!Number.isFinite(object.valueOf()))throw invalid();break;
      case 'buffer':if(!integer(n[1])||!buffers[n[1]])throw invalid();object=buffers[n[1]];break;
      case 'view':object=null;break;
      default:throw invalid();
    }
    assign(nodeId(i),object);
  }
  for(const group of records){
    if(!Array.isArray(group)||group.length!==2)throw invalid();const [keys,rows]=group;
    if(!Array.isArray(keys)||!Array.isArray(rows)||keys.some(k=>typeof k!=='string'||k==='__proto__')||new Set(keys).size!==keys.length||rows.length%(keys.length+1))throw invalid();
    for(let i=0;i<rows.length;i+=keys.length+1)assign(rows[i],{});
  }
  if(assigned.some(v=>!v))throw invalid();
  const value=t=>{
    if(t===null||['string','number','boolean'].includes(typeof t))return t;
    if(!Array.isArray(t))throw invalid();
    if(t[0]==='r'&&t.length===2&&integer(t[1])&&t[1]<objects.length)return objects[t[1]];
    if(t[0]==='u'&&t.length===1)return undefined;
    if(t[0]==='n'&&t.length===2&&['NaN','Infinity','-Infinity','-0'].includes(t[1]))return Number(t[1]);
    if(t[0]==='b'&&t.length===2&&typeof t[1]==='string'&&/^-?\d{1,1000}$/.test(t[1]))return BigInt(t[1]);
    throw invalid();
  };
  for(let i=0;i<h.nodes.length;i++){
    const n=nodeAt(i);if(n[0]!=='view')continue;
    if(!Object.hasOwn(views,n[1])||!integer(n[3])||!integer(n[4]))throw invalid();
    const b=value(n[2]);if(!(b instanceof ArrayBuffer))throw invalid();
    objects[nodeId(i)]=new views[n[1]](b,n[3],n[4]);
  }
  for(let i=0;i<h.nodes.length;i++){
    const n=nodeAt(i),o=objects[nodeId(i)];if(['view','buffer','date'].includes(n[0]))continue;
    if(!Array.isArray(n[1]))throw invalid();
    if(n[0]==='array')for(const t of n[1])o.push(value(t));
    else if(n[0]==='set')for(const t of n[1])o.add(value(t));
    else for(const pair of n[1]){
      if(!Array.isArray(pair)||pair.length!==2)throw invalid();const [k,v]=pair;
      if(n[0]==='map')o.set(value(k),value(v));
      else{if(typeof k!=='string'||k==='__proto__')throw invalid();Object.defineProperty(o,k,{value:value(v),writable:true,enumerable:true,configurable:true});}
    }
  }
  for(const [keys,rows]of records)for(let i=0;i<rows.length;i+=keys.length+1){
    const o=objects[rows[i]];
    for(let k=0;k<keys.length;k++)Object.defineProperty(o,keys[k],{value:value(rows[i+k+1]),writable:true,enumerable:true,configurable:true});
  }
  return value(h.root);
}

function validate(record){
  const p=record?.game,s=record?.session;
  if(p?.engine)throw Error('This saved state uses a different game engine. Choose a DizzyAGE game state.');
  if(!p||!s||!Array.isArray(p.entries)||!p.entries.length||p.entries.length>100000||typeof p.label!=='string'||typeof p.storageKey!=='string'||!p.storageKey.startsWith('dizzyage.')||!p.storageKey.endsWith('.saves.v1'))throw invalid();
  if(s.state?.version!==SESSION_VERSION)throw Error('This state was saved by an incompatible player version.');
  if(!(p.writable instanceof Map)||!(p.modified instanceof Map)||!s.ui||typeof s.ui!=='object'||!(s.state.env?.globals instanceof Map)||!(s.state.g instanceof Int32Array)||s.state.g.length!==256)throw invalid();
  const names=new Set();for(const e of p.entries){
    if(typeof e?.name!=='string'||e.name.startsWith('/')||e.name.includes(':')||e.name.includes('\\')||e.name.split('/').some(p=>p==='..'||p==='.')||names.has(e.name)||!(e.data instanceof Uint8Array))throw invalid();names.add(e.name);
  }
  if(!names.has('data/scripts/dizzy.gs'))throw invalid();return record;
}
export async function encodeStateFile(record){
  const raw=packStateGraph(validate(record));
  return typeof CompressionStream==='function'?new Response(raw.stream().pipeThrough(new CompressionStream('gzip'))).blob():raw;
}
export async function decodeStateFile(file){
  if(file.size>maxBytes)throw Error('This player state file is too large.');
  let bytes=await file.arrayBuffer();
  if(new Uint8Array(bytes)[0]===31&&new Uint8Array(bytes)[1]===139){
    if(typeof DecompressionStream!=='function')throw Error('This browser cannot open compressed player states.');
    const reader=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')).getReader(),chunks=[];let size=0;
    try{for(;;){const r=await reader.read();if(r.done)break;size+=r.value.byteLength;if(size>maxBytes)throw Error('This player state file is too large.');chunks.push(r.value);}}
    finally{await reader.cancel().catch(()=>{});}
    bytes=await new Blob(chunks).arrayBuffer();
  }
  try{return validate(unpackStateGraph(bytes));}catch(error){if(/incompatible/.test(error.message))throw error;throw invalid();}
}
