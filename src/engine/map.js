import {brushBox,overlaps} from './paint.js';
import {bytesToString} from './assets.js';
export class GameMap{
  constructor(){this.roomW=240;this.roomH=136;this.reset();}
  reset(){this.sourceName='';this.width=0;this.height=0;this.brushes=[];this.objects=[];this.brushIds=new Map();this.objectIds=new Map();this.partitions=[];this.roomNames=[];this.objectNames=[];delete this.roomNameValues;delete this.objectNameValues;this.props=new Int32Array();}
  load(bytes){
    const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);this.reset();let p=0,valid=false;
    while(p<bytes.length){
      if(p+8>bytes.length)throw Error('Truncated map chunk');const id=v.getUint32(p,true),size=v.getInt32(p+4,true);p+=8;
      if(size<0||p+size>bytes.length)throw Error('Invalid map chunk size');
      if(id===0x11111111){if(bytesToString(bytes.subarray(p,p+size))!=='dizzymap')throw Error('Invalid map signature');valid=true;}
      if(id===0x22222223){if(size!==24)throw Error('Invalid map info');this.roomW=v.getInt32(p+8,true);this.roomH=v.getInt32(p+12,true);if(this.roomW<32||this.roomH<32||this.roomW>1024||this.roomH>1024)throw Error('Invalid room dimensions');this.width=Math.trunc(v.getInt32(p,true)/this.roomW);this.height=Math.trunc(v.getInt32(p+4,true)/this.roomH);}
      if(id===0x88888889){if(size%192)throw Error('Invalid brushes');for(let q=p;q<p+size;q+=192){const b=Int32Array.from({length:48},(_,i)=>v.getInt32(q+i*4,true));const list=b[16]===0?this.brushes:b[16]===1?this.objects:null;if(!list)continue;if(b[16]===1)b[31]=0;const hash=b[16]===0?this.brushIds:this.objectIds;if(b[17])hash.set(b[17],list.length);list.push(b);}}
      p+=size;
    }
    if(!valid||this.width<1||this.height<1||this.width*this.height>100000)throw Error('Map metadata missing or invalid');
    this.props=new Int32Array(this.width*this.height*8);this.roomNames=Array(this.width*this.height).fill('');this.objectNames=Array(this.objects.length).fill('');
    for(let ry=0;ry<this.height;ry++)for(let rx=0;rx<this.width;rx++){const r=[rx*this.roomW-16,ry*this.roomH-16,(rx+1)*this.roomW+16,(ry+1)*this.roomH+16];this.partitions.push(this.brushes.map((b,i)=>overlaps(brushBox(b),r)?i:-1).filter(i=>i>=0));}
    return true;
  }
  partition(rx,ry){return rx>=0&&ry>=0&&rx<this.width&&ry<this.height?this.partitions[ry*this.width+rx]:[];}
}
