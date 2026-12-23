import {C} from './abi.js';
import {Paint,brushBox,computeFrame} from './paint.js';
import {reviewedRoomInventory} from './room-inventory.js';

// Copy map data needed by the preview. Never move the player, enter rooms, invoke handlers, or
// transfer a buffer owned by the running game to the background renderer.
export function captureOverview(game,resolution='overview'){
  const map=game.map,brushes=map.brushes.map(b=>b.slice()),objects=map.objects.map(b=>b.slice());
  const ids=new Set([...brushes,...objects].filter(b=>b[19]&1).map(b=>b[5]));
  const tiles=game.paint.tiles.filter(t=>ids.has(t.id)).map(t=>({
    id:t.id,width:t.width,height:t.height,frameWidth:t.frameWidth,frames:t.frames,pixels:t.pixels.slice()
  }));
  const roomInventory=reviewedRoomInventory(game);
  return {columns:map.width,rows:map.height,roomWidth:map.roomW,roomHeight:map.roomH,resolution,
    roomInventory,roomCountBasis:roomInventory?'reviewed':'occupancy',
    background:game.g[C.G_MAPCOLOR],frame:game.frame,brushes,objects,tiles,roomNames:[...map.roomNames]};
}

export function overviewTransfers(snapshot){
  return [...snapshot.brushes,...snapshot.objects,...snapshot.tiles.map(t=>t.pixels)].map(a=>a.buffer);
}

export function overviewLayout({columns,rows,roomWidth,roomHeight,resolution='overview'}){
  if(![columns,rows,roomWidth,roomHeight].every(n=>Number.isInteger(n)&&n>0))throw Error('No loaded map to preview.');
  if(!['overview','quarter','half','three-quarter','native'].includes(resolution))throw Error('Unknown map resolution.');
  if(columns*rows>10000)throw Error('This map has too many room slots to preview.');
  const scale=resolution==='native'?1:resolution==='three-quarter'?0.75:resolution==='half'?0.5:resolution==='quarter'?0.25:Math.min(24/roomWidth,704/(columns*roomWidth),320/(rows*roomHeight));
  const cellWidth=Math.max(1,Math.floor(roomWidth*scale)),cellHeight=Math.max(1,Math.floor(roomHeight*scale));
  const width=columns*cellWidth,height=rows*cellHeight;
  if(width>16384||height>16384||width*height>36e6){
    const error=Error('This map is too large at this resolution. Choose a smaller scale.');error.code='OVERVIEW_RESOLUTION_LIMIT';throw error;
  }
  return {columns,rows,roomWidth,roomHeight,cellWidth,cellHeight,width,height,resolution};
}

// Select before copying assets or starting a worker. Keep the renderer's hard
// allocation limits; a saved native-size preference must not hide a large map.
export function fittingOverviewLayout(snapshot){
  const requested=snapshot.resolution??'overview',resolutions=['native','three-quarter','half','quarter','overview'],start=resolutions.indexOf(requested);
  if(start<0)return overviewLayout(snapshot); // Preserve validation errors.
  for(const resolution of resolutions.slice(start)){
    try{return {...overviewLayout({...snapshot,resolution}),requestedResolution:requested};}
    catch(error){if(error.code!=='OVERVIEW_RESOLUTION_LIMIT'||resolution==='overview')throw error;}
  }
}

// Bucket by intersecting room, retaining the original brush/object order.
function partition(records,map,isObject){
  const rooms=Array.from({length:map.columns*map.rows},()=>[]);
  for(const b of records){
    if(!(b[19]&1)||isObject&&b[20]||b[0]<0||b[0]>=8||b[3]<=0||b[4]<=0)continue;
    const [x1,y1,x2,y2]=brushBox(b);
    const left=Math.max(0,Math.floor(x1/map.roomWidth)),right=Math.min(map.columns-1,Math.ceil(x2/map.roomWidth)-1);
    const top=Math.max(0,Math.floor(y1/map.roomHeight)),bottom=Math.min(map.rows-1,Math.ceil(y2/map.roomHeight)-1);
    for(let y=top;y<=bottom;y++)for(let x=left;x<=right;x++)rooms[y*map.columns+x].push(b);
  }
  return rooms;
}

// Isolated software rendering: no Runtime instance, GS VM, input or audio.
export function renderOverview(snapshot,onProgress=()=>{}){
  const layout=overviewLayout(snapshot),{columns,rows,roomWidth,roomHeight,cellWidth,cellHeight,width,height}=layout;
  const paint=new Paint(null);paint.width=roomWidth;paint.height=roomHeight;paint.pixels=new Uint8ClampedArray(roomWidth*roomHeight*4);
  paint.tileIds=new Map(snapshot.tiles.map(t=>[t.id,t]));
  const brushes=partition(snapshot.brushes,layout,false),objects=partition(snapshot.objects,layout,true);
  const pixels=new Uint8ClampedArray(width*height*4);
  for(let ry=0;ry<rows;ry++)for(let rx=0;rx<columns;rx++){
    paint.clear(snapshot.background);paint.clip=[0,0,roomWidth,roomHeight];
    const index=ry*columns+rx;
    for(let layer=0;layer<8;layer++){
      for(const b of brushes[index])if(b[0]===layer){
        const frame=b[6]+(b[22]===2?(b[21]>0?Math.trunc(snapshot.frame/b[21]):snapshot.frame):0);
        paint.brush(b,b[1]-rx*roomWidth,b[2]-ry*roomHeight,frame);
      }
      for(const b of objects[index])if(b[0]===layer){
        const tile=paint.tileIds.get(b[5]);if(tile)paint.brush(b,b[1]-rx*roomWidth,b[2]-ry*roomHeight,computeFrame(b[6],tile.frames,b[22]));
      }
    }
    // Area averages keep narrow platforms and small details visible at low res.
    for(let y=0;y<cellHeight;y++)for(let x=0;x<cellWidth;x++){
      const x1=Math.floor(x*roomWidth/cellWidth),x2=Math.floor((x+1)*roomWidth/cellWidth);
      const y1=Math.floor(y*roomHeight/cellHeight),y2=Math.floor((y+1)*roomHeight/cellHeight);
      let r=0,g=0,b=0;
      for(let sy=y1;sy<y2;sy++)for(let sx=x1;sx<x2;sx++){
        const i=(sy*roomWidth+sx)*4;r+=paint.pixels[i];g+=paint.pixels[i+1];b+=paint.pixels[i+2];
      }
      const count=(x2-x1)*(y2-y1),i=((ry*cellHeight+y)*width+rx*cellWidth+x)*4;
      pixels[i]=Math.round(r/count);pixels[i+1]=Math.round(g/count);pixels[i+2]=Math.round(b/count);pixels[i+3]=255;
    }
    if((index+1)%32===0||index===columns*rows-1)onProgress(index+1,columns*rows);
  }
  return {...layout,pixels,usedRooms:overviewUsedRooms(snapshot),roomCountBasis:snapshot.roomCountBasis??'occupancy'};
}

export function overviewPosition(layout,roomX,roomY,playerX,playerY){
  if(roomX<0||roomY<0||roomX>=layout.columns||roomY>=layout.rows)return null;
  const x=roomX*layout.cellWidth,y=roomY*layout.cellHeight;
  const px=Math.max(0,Math.min(layout.cellWidth-1,Math.floor((playerX-roomX*layout.roomWidth)*layout.cellWidth/layout.roomWidth)));
  const py=Math.max(0,Math.min(layout.cellHeight-1,Math.floor((playerY-roomY*layout.roomHeight)*layout.cellHeight/layout.roomHeight)));
  return {x,y,width:layout.cellWidth,height:layout.cellHeight,playerX:x+px,playerY:y+py};
}


// Occupancy uses map records, not rendered colors: hidden items, invisible
// triggers and collision-only scenery still belong to real rooms.
export function overviewUsedRooms(snapshot){
  const {columns,rows,roomWidth,roomHeight}=snapshot,used=new Uint8Array(columns*rows);
  if(snapshot.roomInventory){
    for(const index of snapshot.roomInventory)if(Number.isInteger(index)&&index>=0&&index<used.length)used[index]=1;
    return used;
  }
  for(const records of [snapshot.brushes??[],snapshot.objects??[]])for(const b of records){
    if(b[3]<=0||b[4]<=0)continue;
    const [x1,y1,x2,y2]=brushBox(b);
    const left=Math.max(0,Math.floor(x1/roomWidth)),right=Math.min(columns-1,Math.ceil(x2/roomWidth)-1);
    const top=Math.max(0,Math.floor(y1/roomHeight)),bottom=Math.min(rows-1,Math.ceil(y2/roomHeight)-1);
    for(let y=top;y<=bottom;y++)for(let x=left;x<=right;x++)used[y*columns+x]=1;
  }
  for(let i=0;i<used.length;i++)if(String(snapshot.roomNames?.[i]??'').replace(/\{[aAcCfFtT]:[^}]*\}/g,'').trim())used[i]=1;
  return used;
}

// A reviewed inventory also filters old visits to title/attract screens. Keep
// the original history intact so old checkpoints need no migration. Without an
// inventory, visits remain evidence for script-only rooms, but map occupancy is
// only an estimate of room count, not a verified exploration denominator.
export function overviewRoomCounts(map,rooms){
  const size=map.columns*map.rows,visited=new Set([...rooms].filter(i=>Number.isInteger(i)&&i>=0&&i<size));
  if(map.roomCountBasis==='reviewed'&&map.usedRooms){
    let total=0,discovered=0;
    for(let i=0;i<size;i++)if(map.usedRooms[i]){total++;if(visited.has(i))discovered++;}
    return {discovered,total};
  }
  let total=0;
  for(let i=0;i<size;i++)if(!map.usedRooms||map.usedRooms[i]||visited.has(i))total++;
  return {discovered:visited.size,total};
}

// Used by both the displayed map and PNG export. Revealing artwork never marks
// rooms as discovered; turning the override off restores the same hidden areas.
export function visibleOverview(map,rooms,showAll=false){
  if(showAll)return map.pixels.slice();
  const pixels=new Uint8ClampedArray(map.pixels.length);
  for(let p=0;p<pixels.length;p+=4){pixels[p]=9;pixels[p+1]=14;pixels[p+2]=16;pixels[p+3]=255;}
  for(const room of rooms){
    if(!Number.isInteger(room)||room<0||room>=map.columns*map.rows)continue;
    const x=room%map.columns*map.cellWidth,y=Math.floor(room/map.columns)*map.cellHeight;
    for(let row=0;row<map.cellHeight;row++){
      const start=((y+row)*map.width+x)*4;pixels.set(map.pixels.subarray(start,start+map.cellWidth*4),start);
    }
  }
  return pixels;
}
