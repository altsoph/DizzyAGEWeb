import {C} from './abi.js';
import {GSEnvironment,GSVM} from './gs.js';
import {gameDisplay,SCROLL_CONSTANTS} from './display.js';
import {Paint,brushBox,overlaps,computeFrame,intersect} from './paint.js';
import {GameMap} from './map.js';
import {Player} from './player.js';
import {installBindings} from './bindings.js';
import {AudioEngine} from './sound.js';
import {CollectibleTracker} from './collectibles.js';
import {Localization} from './localization.js';
import {EventJournal} from './journal.js';
import {applyRingElevatorInputLock} from './compatibility.js';

export class Runtime{
  constructor(vfs,{clock=()=>0,systemTime=()=>new Date(),audio=null,log=()=>{},infiniteLives=false,freezeEnergy=false}={}){
    this.infiniteLives=Boolean(infiniteLives);
    this.freezeEnergy=Boolean(freezeEnergy);
    this.vfs=vfs;this.clock=clock;this.systemTime=systemTime;this.log=log;this.g=new Int32Array(256);this.g[C.G_FPS]=36;this.g[C.G_VIEWX]=8;this.g[C.G_VIEWY]=48;
    this.density=new Int32Array(32);this.materialColors=new Int32Array(32);this.handlerData=new Int32Array(8);
    this.paint=new Paint(vfs);this.configureDisplay();this.map=new GameMap();this.player=new Player(this);this.audio=audio??new AudioEngine(vfs);
    this.frame=0;this.outerFrame=0;this.accumulator=0;this.oldKeys=0;this.command=0;this.request=-1;this.running=-1;this.kill=0;this.dialogs=[];this.present=[];this.colliders=[];this.material=null;
    this.input={held:0,keys:new Set(),queue:[],clear:()=>{this.input.held=0;this.input.keys.clear();this.input.queue=[];}};
    this.exited=false;this.externalWebsite=null;this.trace=[];this.traceEnabled=false;this.bindingCalls=new Map();
    this.localization=new Localization(vfs);
    this.paint.locale=this.localization;this.paint.traceWorld=!!this.localization.tiles?.size;
    this.env=new GSEnvironment(name=>this.vfs.text(name));this.env.localization=this.localization;
    this.env.extendedInstructionBudget=()=>{
      if(![...this.vfs.handles.values()].some(h=>h.name.endsWith('.gam')))return 2000000;
      // GS save/load loops serialize map-sized state. DizzysChallenge has
      // 1,855 objects and legitimately exceeds the usual two-million limit.
      // Leave ordinary handlers unchanged; bound even a runaway save script.
      const words=C.G_MAX+C.P_MAX+this.map.objects.length*C.O_MAX+this.map.brushIds.size*C.B_MAX+this.map.props.length;
      return Math.min(32000000,Math.max(2000000,words*64));
    };
    this.collectibles=new CollectibleTracker(this);this.journal=new EventJournal(this);installBindings(this);this.latent=new GSVM(this.env);
    this.audio.onLoop=()=>this.handler('HandlerMusicLoop');
  }
  compile(){if(!this.compiled){this.env.compileFile('Data/Scripts/dizzy.gs');this.compiled=true;}}
  boot(){this.compile();this.handler('HandlerGameInit');this.start();}
  setInfiniteLives(enabled){
    this.infiniteLives=Boolean(enabled);
    // Rescue retains (credits - 1) in a local before testing for game over.
    // A floor of TWO keeps that local positive; a post-death refill is too late.
    if(this.infiniteLives)this.player.set(C.P_CREDITS,this.player.get(C.P_CREDITS));
    this.record('infinite-lives',this.infiniteLives);
  }
  setFreezeEnergy(enabled){this.freezeEnergy=Boolean(enabled);this.record('freeze-energy',this.freezeEnergy);}
  handler(name){if(this.env.ids.has(name)){this.record('handler',name);return this.env.invoke(name);}return null;}
  record(type,data){if(this.traceEnabled){this.trace.push({type,data,outer:this.outerFrame,frame:this.frame});if(this.trace.length>50000)this.trace.shift();}}
  start(){this.collectibles?.restart();this.journal?.reset();this.dialogs=[];this.map.reset();this.frame=0;this.colliders=[];this.player.reset();this.player.set(C.P_DISABLE,1);this.setRoom(0,0);this.request=-1;this.running=-1;this.kill=0;this.latent=new GSVM(this.env);this.handler('HandlerGameStart');this.exited=false;}
  isUpdate(delay){return delay===0||this.frame%delay===0;}
  loadMap(name){const b=this.vfs.get(name);if(!b)return 0;this.map.load(b);this.map.sourceName=name.replaceAll('\\','/').toLowerCase();this.collectibles?.mapLoaded();this.material={};this.g[C.G_MAPW]=this.map.width;this.g[C.G_MAPH]=this.map.height;this.g[C.G_ROOMW]=this.map.roomW;this.g[C.G_ROOMH]=this.map.roomH;this.setRoom(this.g[C.G_ROOMX],this.g[C.G_ROOMY]);return 1;}
  setRoom(x,y){this.g[C.G_ROOMX]=x;this.g[C.G_ROOMY]=y;this.refreshMaterial();this.gather();}
  configureDisplay(){this.display=gameDisplay(this.vfs);this.paint.configure(this.display);}
  scrolling(){return !!this.g[SCROLL_CONSTANTS.G_VIEWPORTMODE];}
  viewFlip(){return this.g[SCROLL_CONSTANTS.G_VIEWPORTFLIP]&3;}
  viewOffset(){return this.scrolling()?[this.g[SCROLL_CONSTANTS.G_VIEWPORTX],this.g[SCROLL_CONSTANTS.G_VIEWPORTY]]:[0,0];}
  refreshMaterial(){
    if(!this.material)return;
    this.renderMaterial(this.g[C.G_ROOMX],this.g[C.G_ROOMY],this.material);
  }
  // The same software collision renderer can inspect a destination without
  // entering it, invoking scripts or replacing the live collision buffer.
  renderMaterial(rx,ry,m={}){
    const w=this.map.roomW,h=this.map.roomH;
    const full=!!this.g[SCROLL_CONSTANTS.G_FULLMATERIALMAP];
    const width=full?w*3:w+32,height=full?h*3:h+32,ox=full?w:16,oy=full?h:16;
    if(m.width!==width||m.height!==height)Object.assign(m,{width,height,pixels:new Uint8Array(width*height)});
    m.full=full;m.clip=[0,0,width,height];m.pixels.fill(0);
    const range=full?1:0;
    for(let layer=0;layer<8;layer++)for(let dy=-range;dy<=range;dy++)for(let dx=-range;dx<=range;dx++){
      m.clip=full?[ox+dx*w,oy+dy*h,ox+(dx+1)*w,oy+(dy+1)*h]:[0,0,width,height];
      for(const i of this.map.partition(rx+dx,ry+dy)){
        const b=this.map.brushes[i];if(b[0]!==layer||!(b[19]&2))continue;
        m.material=b[18];this.paint.brush(b,b[1]-rx*w+ox,b[2]-ry*h+oy,b[6],m);
      }
    }
    m.clip=[0,0,width,height];
    return m;
  }
  materialAt(x,y){
    const m=this.material;if(!m)return 0;
    if(m.full){const w=this.map.roomW,h=this.map.roomH;return x>=-w&&x<2*w&&y>=-h&&y<2*h?m.pixels[x+w+(y+h)*m.width]??0:0;}
    return x>=-16&&x<this.map.roomW+16&&y>-16&&y<this.map.roomH+16?m.pixels[x+16+(y+16)*m.width]??0:0;
  }
  addPresent(i){const b=this.map.objects[i];if(!b)return;this.present.push(i);b[31]=0;if(b[23])this.colliders.push(i);}
  gather(){this.present=[];this.colliders=[];const rx=this.g[C.G_ROOMX],ry=this.g[C.G_ROOMY],bx=this.scrolling()?this.map.roomW:16,by=this.scrolling()?this.map.roomH:16,r=[rx*this.map.roomW-bx,ry*this.map.roomH-by,(rx+1)*this.map.roomW+bx,(ry+1)*this.map.roomH+by];for(let i=0;i<this.map.objects.length;i++)if(overlaps(brushBox(this.map.objects[i]),r))this.addPresent(i);}
  updateScript(){
    if(this.running!==-1&&this.kill){this.kill=0;this.running=-1;this.latent=new GSVM(this.env);}
    if(this.running===-1&&this.request!==-1){this.running=this.request;this.latent=new GSVM(this.env);this.latent.start(this.running);}
    this.request=-1;
    if(this.latent.frames.length){this.latent.run();if(!this.latent.frames.length)this.running=-1;}
  }
  tick(){
    if(this.command===1)this.start();else if(this.command===2){this.exited=true;return;}if(this.command===3)this.refreshMaterial();this.command=0;
    this.frame=(this.frame+1)|0;const g=this.g,p=this.player.data;const keys=this.player.debug?0:this.input.held;
    g[C.G_KEYS]=keys;g[C.G_KEYSHIT]=(keys^this.oldKeys)&keys;this.oldKeys=keys;
    this.handler('HandlerGameUpdate');this.updateScript();applyRingElevatorInputLock(this);
    if(!g[C.G_PAUSE])for(const idx of this.present){const b=this.map.objects[idx];if(!b[20]&&b[22]&&this.isUpdate(b[21]))b[6]++;}
    if(!g[C.G_PAUSE])this.player.update();
    if(this.map.width>0&&this.map.height>0){let rx=g[C.G_ROOMX],ry=g[C.G_ROOMY],w=this.map.roomW,h=this.map.roomH;
      if(p[C.P_X]<rx*w||p[C.P_X]>=(rx+1)*w||p[C.P_Y]<ry*h||p[C.P_Y]>=(ry+1)*h)this.handler('HandlerRoomOut');
      rx=Math.floor(p[C.P_X]/w);ry=Math.floor(p[C.P_Y]/h);
      if(rx<0){rx=0;p[C.P_X]=0;}if(rx>=this.map.width){rx=this.map.width-1;p[C.P_X]=this.map.width*w-4;}
      if(ry<0){ry=0;p[C.P_Y]=0;}if(ry>=this.map.height){ry=this.map.height-1;p[C.P_Y]=this.map.height*h-1;}
      if(rx!==g[C.G_ROOMX]||ry!==g[C.G_ROOMY]){this.handler('HandlerRoomClose');this.setRoom(rx,ry);this.handler('HandlerRoomOpen');}
    }
    if((g[C.G_KEYSHIT]&(1<<C.KEY_MENU))&&!this.dialogs.length&&!g[C.G_PAUSE])this.handler('HandlerMenu');
    if((g[C.G_KEYSHIT]&(1<<C.KEY_ACTION))&&!this.dialogs.length&&!g[C.G_PAUSE]&&p[C.P_LIFE]>0&&(p[C.P_STATUS]===0||p[C.P_STATUS]===1)&&!p[C.P_DISABLE])this.handler('HandlerAction');
    this.handler('HandlerGameAfterUpdate');this.collectibles?.flush();this.record('tick',{keys:g[C.G_KEYS],hits:g[C.G_KEYSHIT],player:Array.from(p)});
  }
  outer(delta,{draw=true}={}){
    if(this.exited)return false;this.outerFrame++;delta=Math.trunc(delta);if(delta<0)throw Error('Negative outer delta');
    if(delta>4000)this.input.clear();this.audio.update(Math.fround(delta/1000));
    this.accumulator=(this.accumulator+delta)|0;const interval=Math.trunc(1000/Math.max(1,this.g[C.G_FPS]));if(interval===0)throw Error('Invalid G_FPS > 1000');
    let ran=false;if(this.accumulator>=interval){this.accumulator%=interval;this.tick();ran=true;}
    if(draw&&!this.exited)this.draw();this.input.queue=[];this.record('outer',{delta,interval,remainder:this.accumulator,ran});return ran;
  }
  draw(){
    const paint=this.paint,g=this.g,rx=g[C.G_ROOMX],ry=g[C.G_ROOMY],w=this.map.roomW,h=this.map.roomH;
    const [offsetX,offsetY]=this.viewOffset(),vx=g[C.G_VIEWX]+g[C.G_SHAKEX]+offsetX,vy=g[C.G_VIEWY]+g[C.G_SHAKEY]+offsetY;
    const ox=paint.originX,oy=paint.originY,room=[ox+g[C.G_VIEWX],oy+g[C.G_VIEWY],ox+g[C.G_VIEWX]+w,oy+g[C.G_VIEWY]+h];
    paint.clear(g[C.G_MAPCOLOR]);const range=this.scrolling()?1:0;
    for(let layer=0;layer<8;layer++){
      for(let dy=-range;dy<=range;dy++)for(let dx=-range;dx<=range;dx++){
        // Clip each neighbor separately so shared brushes are never blended twice.
        paint.clip=range?intersect(room,[ox+vx+dx*w,oy+vy+dy*h,ox+vx+(dx+1)*w,oy+vy+(dy+1)*h]):room;
        if(paint.clip[0]>=paint.clip[2]||paint.clip[1]>=paint.clip[3])continue;
        for(const idx of this.map.partition(rx+dx,ry+dy)){
          const b=this.map.brushes[idx];if(b[0]!==layer||!(b[19]&1))continue;
          const frame=b[6]+(b[22]===2?(b[21]>0?Math.trunc(this.frame/b[21]):this.frame):0);
          paint.brush(b,ox+vx+b[1]-rx*w,oy+vy+b[2]-ry*h,frame);
        }
      }
      paint.clip=room;
      for(const idx of this.present){const b=this.map.objects[idx],tile=paint.tileIds.get(b[5]);if(!tile||b[0]!==layer||b[20]||!(b[19]&1))continue;paint.brush(b,ox+vx+b[1]-rx*w,oy+vy+b[2]-ry*h,computeFrame(b[6],tile.frames,b[22]));}
      if(this.player.get(C.P_LAYER)===layer)this.player.draw(vx,vy);
    }
    if(this.viewFlip())paint.flipWorld(room,this.viewFlip());
    paint.clip=[0,0,paint.width,paint.height];const color=g[C.G_BORDERCOLOR]|0xff000000;
    paint.bar([0,0,paint.width,room[1]],color);paint.bar([0,room[3],paint.width,paint.height],color);paint.bar([0,room[1],room[0],room[3]],color);paint.bar([room[2],room[1],paint.width,room[3]],color);
    this.localization.beginFrame(paint);this.journal?.beginFrame();paint.hud=true;this.handler('HandlerDrawHud');paint.hud=false;this.journal?.endFrame();paint.clip=[0,0,paint.width,paint.height];
  }
  snapshot(){return {infiniteLives:this.infiniteLives,freezeEnergy:this.freezeEnergy,frame:this.frame,outer:this.outerFrame,remainder:this.accumulator,game:Array.from(this.g),player:Array.from(this.player.data),room:[this.g[C.G_ROOMX],this.g[C.G_ROOMY]],present:[...this.present],colliders:[...this.colliders],latent:this.running,latentStack:this.latent.frames.map(f=>({name:f.fn.name,pc:f.pc})),dialogs:this.dialogs.map(d=>({data:Array.from(d.data),text:d.text})),bindingCalls:Object.fromEntries(this.bindingCalls)};}
}
