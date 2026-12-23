// PNG sample decoding, without canvas colour conversion or premultiplied alpha.
// https://www.w3.org/TR/png-3/ (filters, transparency and Adam7)
const signature=[137,80,78,71,13,10,26,10];
const crcTable=Uint32Array.from({length:256},(_,n)=>{for(let i=0;i<8;i++)n=(n>>>1)^((n&1)?0xedb88320:0);return n>>>0;});
function crc(bytes){let n=0xffffffff;for(const b of bytes)n=(n>>>8)^crcTable[(n^b)&255];return(n^0xffffffff)>>>0;}
const paeth=(a,b,c)=>{const p=a+b-c,da=Math.abs(p-a),db=Math.abs(p-b),dc=Math.abs(p-c);return da<=db&&da<=dc?a:db<=dc?b:c;};
export const isPNG=bytes=>signature.every((b,i)=>bytes[i]===b);
export async function readPNG(bytes){
  if(!isPNG(bytes))throw Error('Not a PNG image');
  const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),parts=[];let header,palette,alpha,end=false,total=0;
  for(let p=8;p<bytes.length;){
    if(p+12>bytes.length)throw Error('Truncated PNG chunk');
    const n=v.getUint32(p),type=String.fromCharCode(...bytes.subarray(p+4,p+8));
    if(p+12+n>bytes.length||crc(bytes.subarray(p+4,p+8+n))!==v.getUint32(p+8+n))throw Error('PNG chunk checksum or length mismatch');
    const data=bytes.subarray(p+8,p+8+n);
    if(!header&&type!=='IHDR')throw Error('PNG header must be first');
    if(type==='IHDR'){if(header||n!==13)throw Error('Invalid PNG header');header=data;}
    else if(type==='PLTE')palette=data;
    else if(type==='tRNS')alpha=data;
    else if(type==='IDAT'){parts.push(data);total+=n;}
    else if(type==='IEND'){end=true;break;}
    else if(!(type.charCodeAt(0)&32))throw Error('Unsupported critical PNG chunk: '+type);
    p+=12+n;
  }
  if(!header||!end||!parts.length)throw Error('Incomplete PNG');
  const h=new DataView(header.buffer,header.byteOffset,header.byteLength),width=h.getUint32(0),height=h.getUint32(4),depth=header[8],type=header[9],interlace=header[12];
  const channels={0:1,2:3,3:1,4:2,6:4}[type];
  if(!width||!height||width*height>32*1024*1024||!channels||header[10]||header[11]||interlace>1||!([0,3].includes(type)?[1,2,4,8,...(type===0?[16]:[])]:[8,16]).includes(depth))throw Error('Unsupported PNG dimensions or sample format');
  if(type===3&&(!palette||palette.length%3||palette.length>768))throw Error('Invalid PNG palette');
  const passes=interlace?[[0,0,8,8],[4,0,8,8],[0,4,4,8],[2,0,4,4],[0,2,2,4],[1,0,2,2],[0,1,1,2]]:[[0,0,1,1]];
  const layouts=passes.map(([x,y,dx,dy])=>{const w=Math.max(0,Math.ceil((width-x)/dx)),hh=Math.max(0,Math.ceil((height-y)/dy));return{x,y,dx,dy,w,h:hh,row:Math.ceil(w*channels*depth/8)};});
  const expected=layouts.reduce((n,l)=>n+(l.w&&l.h?(l.row+1)*l.h:0),0),packed=new Uint8Array(total);let at=0;
  for(const part of parts){packed.set(part,at);at+=part.length;}
  const reader=new Blob([packed]).stream().pipeThrough(new DecompressionStream('deflate')).getReader(),raw=new Uint8Array(expected);at=0;
  for(;;){const{value,done}=await reader.read();if(done)break;if(at+value.length>expected){await reader.cancel();throw Error('PNG expansion exceeds dimensions');}raw.set(value,at);at+=value.length;}
  if(at!==expected)throw Error('Truncated PNG image data');
  const pixels=new Uint8ClampedArray(width*height*4),bpp=Math.max(1,Math.ceil(channels*depth/8)),max=2**depth-1;
  const transparent=alpha&&type!==3?new DataView(alpha.buffer,alpha.byteOffset,alpha.byteLength):null;
  if(transparent&&alpha.length!==({0:2,2:6}[type]??-1))throw Error('Invalid PNG transparency');
  at=0;
  for(const l of layouts){
    if(!l.w||!l.h)continue;let previous=new Uint8Array(l.row);
    for(let y=0;y<l.h;y++){
      const filter=raw[at++],row=raw.slice(at,at+l.row);at+=l.row;if(filter>4)throw Error('Invalid PNG filter');
      for(let i=0;i<row.length;i++){const a=i>=bpp?row[i-bpp]:0,b=previous[i],c=i>=bpp?previous[i-bpp]:0;row[i]+=filter===1?a:filter===2?b:filter===3?(a+b)>>1:filter===4?paeth(a,b,c):0;}
      const sample=i=>depth===16?(row[i*2]<<8)|row[i*2+1]:depth===8?row[i]:(row[(i*depth)>>3]>>(8-depth-(i*depth%8)))&max;
      const scale=s=>depth===16?s>>>8:Math.round(s*255/max);
      for(let x=0;x<l.w;x++){
        const k=x*channels,p=((l.y+y*l.dy)*width+l.x+x*l.dx)*4,s=sample(k);let r,g,b,a=255;
        if(type===3){if(s*3+2>=palette.length)throw Error('PNG palette index out of bounds');r=palette[s*3];g=palette[s*3+1];b=palette[s*3+2];a=alpha?.[s]??255;}
        else if(type===0||type===4){r=g=b=scale(s);if(type===4)a=scale(sample(k+1));else if(transparent&&s===transparent.getUint16(0))a=0;}
        else{const ss=sample(k+1),st=sample(k+2);r=scale(s);g=scale(ss);b=scale(st);if(type===6)a=scale(sample(k+3));else if(transparent&&s===transparent.getUint16(0)&&ss===transparent.getUint16(2)&&st===transparent.getUint16(4))a=0;}
        pixels[p]=r;pixels[p+1]=g;pixels[p+2]=b;pixels[p+3]=a;
      }
      previous=row;
    }
  }
  return{width,height,pixels};
}
