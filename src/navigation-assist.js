import {C} from './engine/abi.js';
import {brushBox} from './engine/paint.js';

// Match the gameplay viewport, including widescreen origins, camera scrolling
// and screen shake. UI borders never become part of the collision overlay.
export function supportPixels(game,pixels=new Uint8ClampedArray(game.paint.width*game.paint.height*4)){
  pixels.fill(0);
  const {paint,g,map}=game,[scrollX,scrollY]=game.viewOffset();
  const left=paint.originX+g[C.G_VIEWX],top=paint.originY+g[C.G_VIEWY];
  const vx=left+g[C.G_SHAKEX]+scrollX,vy=top+g[C.G_SHAKEY]+scrollY;
  const colors={1:[255,205,74],2:[73,225,255],3:[255,114,221]};
  const density=(x,y)=>game.density[game.materialAt(x,y)]??0;
  const put=(x,y,color,alpha)=>{
    const flip=game.viewFlip?.()??0;
    if(flip&1)x=2*left+map.roomW-1-x;if(flip&2)y=2*top+map.roomH-1-y;
    if(x<0||y<0||x>=paint.width||y>=paint.height||x<left||x>=left+map.roomW||y<top||y>=top+map.roomH)return;
    const i=(y*paint.width+x)*4;
    pixels[i]=color[0];pixels[i+1]=color[1];pixels[i+2]=color[2];pixels[i+3]=alpha;
  };
  for(let y=Math.max(0,top);y<Math.min(paint.height,top+map.roomH);y++)for(let x=Math.max(0,left);x<Math.min(paint.width,left+map.roomW);x++){
    const mx=x-vx,my=y-vy,d=density(mx,my);if(!d)continue;
    const edge=!density(mx,my-1);
    put(x,y,colors[d]??colors[1],edge?245:65);
  }
  // Object platforms use a top-edge box, independently of sprite opacity or
  // draw flags. Disabled platforms and ordinary collision triggers are excluded.
  for(const index of game.colliders){
    const b=map.objects[index];if(!b||b[C.O_DISABLE]||!(b[C.O_COLLIDER]&2))continue;
    const [x1,y1,x2]=brushBox(b),y=Math.trunc(vy+y1-g[C.G_ROOMY]*map.roomH);
    for(let x=Math.trunc(vx+x1-g[C.G_ROOMX]*map.roomW);x<vx+x2-g[C.G_ROOMX]*map.roomW;x++){
      put(x,y,[134,255,124],255);put(x,y+1,[134,255,124],120);
    }
  }
  return pixels;
}

// CSS zoom and map resolution are separate. Work from the displayed rectangle
// and the original room dimensions, independent of the coordinate-label base.
export function mapPoint(layout,rect,clientX,clientY){
  if(!layout||rect.width<=0||rect.height<=0)return null;
  const u=(clientX-rect.left)/rect.width,v=(clientY-rect.top)/rect.height;
  if(!Number.isFinite(u)||!Number.isFinite(v)||u<0||v<0||u>=1||v>=1)return null;
  return {x:Math.floor(u*layout.columns*layout.roomWidth),y:Math.floor(v*layout.rows*layout.roomHeight)};
}

export class DoubleTap{
  constructor(interval=450){this.interval=interval;this.reset();}
  reset(){this.last=null;}
  press(event,allowed,now){
    const field=event.target?.closest?.('input,textarea,select,[contenteditable]:not([contenteditable="false"])');
    // Hovering the map does not blur its zoom/coordinate selectors or the full
    // map checkbox. They must not swallow T after the user changes a map option.
    // The host authorises this shortcut only with the pointer on the map canvas.
    const mapControl=event.target?.matches?.('#map-zoom,#map-coordinates,#map-show-all');
    if(!allowed||event.isComposing||event.ctrlKey||event.metaKey||event.altKey||event.shiftKey||(field&&!mapControl)){this.reset();return false;}
    if(event.code!=='KeyT'){this.reset();return false;}
    if(event.repeat)return false;
    const hit=this.last!==null&&now>=this.last&&now-this.last<=this.interval;
    this.last=hit?null:now;return hit;
  }
}

export class TeleportTargetError extends Error{}

function scriptedPositionStep(game){
  // Some custom movers require a grid too. Read only the simple, side-effect
  // free PlayerSetPos(x,y) contract: PlayerSet(P_X,(x/n)*n); PlayerSet(P_Y,y).
  // Do not call arbitrary GS code or infer a grid from a familiar constant name.
  const fn=game.env.functions[game.env.ids.get('PlayerSetPos')],code=fn?.code;
  if(fn?.params?.length!==2||code?.length!==18)return null;
  const [x,y]=fn.params,n=code[4]?.a;
  if(n?.t!==1||!Number.isInteger(n.v)||n.v<2||n.v>64)return null;
  if(game.env.globals.get('P_X')?.value?.v!==C.P_X||game.env.globals.get('P_Y')?.value?.v!==C.P_Y)return null;
  const operations=code.map(({op,a,b})=>[op,a?.t===1?['int',a.v]:a?.t===0?['nil']:a,b]);
  const expected=[
    ['ref','P_X','global'],['get'],['ref',x,'local'],['get'],['push',['int',n.v]],['binary','/'],['push',['int',n.v]],['binary','*'],['call','PlayerSet',2],['pop'],
    ['ref','P_Y','global'],['get'],['ref',y,'local'],['get'],['call','PlayerSet',2],['pop'],['push',['nil']],['return']
  ].map(([op,a,b])=>[op,a,b]);
  return JSON.stringify(operations)===JSON.stringify(expected)?n.v:null;
}

export function teleportPoint(game,point){
  if(!Number.isInteger(point?.x)||!Number.isInteger(point?.y))throw new TeleportTargetError('Point inside the map, leaving room for the player.');
  if(game.player.get(C.P_CUSTOMMOVE)){
    const step=scriptedPositionStep(game);
    return step?{x:Math.round(point.x/step)*step,y:point.y}:{...point};
  }
  // Standard DizzyAGE motion advances X by four pixels. Changing its phase can
  // trap the player on scenery that was passable before the teleport. Use the
  // game's declared start-position phase (normally zero), not an already broken
  // current X. Unknown custom GS movement keeps its unsnapped coordinates.
  const start=game.env.globals.get('PLAYER_BEGINX')?.value?.v;
  const phase=Number.isInteger(start)?((start%4)+4)%4:0;
  return {x:Math.round((point.x-phase)/4)*4+phase,y:point.y};
}

export function teleportPlayer(game,point){
  if(!game?.map.width||!game.material||game.exited)throw new TeleportTargetError('Start a game first.');
  const p=game.player,g=game.g,map=game.map;
  if(g[C.G_PAUSE]||game.dialogs.length||p.get(C.P_DISABLE)||p.get(C.P_LIFE)<=0||p.get(C.P_STATUS)===C.STATUS_SCRIPTED||game.latent.frames.length||game.request!==-1||game.command)
    throw new TeleportTargetError('Finish the dialogue, menu or scripted action before teleporting.');
  const {x,y}=teleportPoint(game,point),hw=Math.trunc(p.get(C.P_W)/2),hh=Math.trunc(p.get(C.P_H)/2);
  if(!Number.isInteger(x)||!Number.isInteger(y)||hw<=0||hh<=0||x-hw<0||y-hh<0||x+hw>map.width*map.roomW||y+hh>map.height*map.roomH)
    throw new TeleportTargetError('Point inside the map, leaving room for the player.');
  const rx=Math.floor(x/map.roomW),ry=Math.floor(y/map.roomH),materials=new Map();
  // Inspect the entire body, not just its centre. Render into isolated buffers;
  // an invalid target must not run room handlers or change any game state.
  for(let py=y-hh;py<y+hh;py++)for(let px=x-hw;px<x+hw;px++){
    const cx=Math.floor(px/map.roomW),cy=Math.floor(py/map.roomH),key=cy*map.width+cx;
    if(!materials.has(key))materials.set(key,game.renderMaterial(cx,cy));
    const m=materials.get(key),mx=px-cx*map.roomW+(m.full?map.roomW:16),my=py-cy*map.roomH+(m.full?map.roomH:16);
    if(game.density[m.pixels[my*m.width+mx]]===C.MATD_HARD)
      throw new TeleportTargetError('Target overlaps a solid surface. Point into the space above or beside it.');
  }
  p.set(C.P_X,x);p.set(C.P_Y,y);
  p.enterIdle();p.set(C.P_STUNLEVEL,0);
  game.input.clear();game.oldKeys=0;g[C.G_KEYS]=g[C.G_KEYSHIT]=0;
  if(rx!==g[C.G_ROOMX]||ry!==g[C.G_ROOMY]){
    game.handler('HandlerRoomClose');game.setRoom(rx,ry);game.handler('HandlerRoomOpen');
  }
  game.refreshMaterial();game.gather();p.readMaterial();
  game.record('map-teleport',{x,y});
  return {x:p.get(C.P_X),y:p.get(C.P_Y)};
}

export class SupportOverlay{
  constructor(canvas){this.canvas=canvas;this.context=canvas.getContext('2d');}
  update(game,enabled){
    this.canvas.hidden=!(enabled&&game?.material&&game.map.width&&!game.exited);
    if(this.canvas.hidden)return;
    const {width,height}=game.paint;
    if(this.canvas.width!==width||this.canvas.height!==height){this.canvas.width=width;this.canvas.height=height;}
    if(this.pixels?.length!==width*height*4)this.pixels=new Uint8ClampedArray(width*height*4);
    supportPixels(game,this.pixels);this.context.putImageData(new ImageData(this.pixels,width,height),0,0);
  }
}
