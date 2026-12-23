import {C} from './abi.js';
import {brushBox,overlaps,computeFrame} from './paint.js';
import {ringElevatorArrival,applyRingElevatorInputLock} from './compatibility.js';
const tr=Math.trunc;
export class Player{
  constructor(game){this.game=game;this.data=new Int32Array(128);this.reset();}
  get(i){return this.data[i]??0;}
  set(i,v,replaceState=false){
    if(!(i>=0&&i<128))return;
    if(i===C.P_LIFE&&this.game.freezeEnergy&&!replaceState&&this.data[i]>0)v=Math.max(this.data[i],v|0);
    this.data[i]=i===C.P_CREDITS&&this.game.infiniteLives?Math.max(2,v|0):v;
  }
  reset(){const p=this.data;p.fill(0);Object.entries({P_SHADER:1,P_STATUS:0,P_DELAY:3,P_LAYER:7,P_W:16,P_H:20,P_TILE:10,P_ANIM:2,P_COLOR:-1,P_TILEIDLE:10,P_TILEWALK:11,P_TILEUP:12,P_TILEJUMP:13,P_LIFE:100,P_CREDITS:3}).forEach(([k,v])=>p[C[k]]=v);this.input=true;this.debug=false;}
  bb(world=true){const p=this.data,g=this.game;const x=p[C.P_X]-(world?0:g.g[C.G_ROOMX]*g.map.roomW),y=p[C.P_Y]-(world?0:g.g[C.G_ROOMY]*g.map.roomH),w=tr(p[C.P_W]/2),h=tr(p[C.P_H]/2);return [x-w,y-h,x+w,y+h];}
  key(k){return this.input&&!!(this.game.g[C.G_KEYS]&(1<<k));}
  tile(){return this.game.paint.tileIds.get(this.data[C.P_TILE]);}
  enterIdle(){const p=this.data;p[C.P_STATUS]=C.STATUS_IDLE;p[C.P_DIR]=0;p[C.P_POW]=0;p[C.P_FLIP]&=2;const tile=p[C.P_COSTUME]+p[C.P_TILEIDLE]+p[C.P_EMOTION];if(p[C.P_TILE]!==tile){p[C.P_FRAME]=0;p[C.P_TILE]=tile;}}
  enterWalk(dir){const p=this.data;p[C.P_STATUS]=C.STATUS_WALK;p[C.P_DIR]=dir;p[C.P_POW]=0;p[C.P_FLIP]=(p[C.P_FLIP]&2)|(dir===-1?1:0);const tile=p[C.P_COSTUME]+p[C.P_TILEWALK];if(p[C.P_TILE]!==tile){p[C.P_FRAME]=0;p[C.P_TILE]=tile;}}
  enterJump(dir,power){const p=this.data;p[C.P_STATUS]=C.STATUS_JUMP;p[C.P_DIR]=dir;p[C.P_POW]=power;p[C.P_FLIP]=(p[C.P_FLIP]&2)|(dir===-1?1:0);const tile=p[C.P_COSTUME]+p[dir===0?C.P_TILEUP:C.P_TILEJUMP];if(p[C.P_TILE]!==tile){p[C.P_FRAME]=0;p[C.P_TILE]=tile;}}
  enterFall(){this.data[C.P_STATUS]=C.STATUS_FALL;this.data[C.P_POW]=1;}
  enterSpin(dir){this.enterFall();const p=this.data;p[C.P_DIR]=dir;p[C.P_TILE]=p[C.P_COSTUME]+p[C.P_TILEJUMP];p[C.P_FLIP]=(p[C.P_FLIP]&2)|(dir===-1?1:0);p[C.P_FRAME]=1;}
  enterRoll(){const p=this.data;p[C.P_POW]=1;if(p[C.P_TILE]===p[C.P_COSTUME]+p[C.P_TILEUP]||p[C.P_TILE]===p[C.P_COSTUME]+p[C.P_TILEJUMP]){const tile=this.tile();if(tile&&computeFrame(p[C.P_FRAME],tile.frames,p[C.P_ANIM])!==0)return;}this.enterKeyState();this.game.handler('HandlerFall');p[C.P_STUNLEVEL]=0;}
  enterJumper(mat){const p=this.data,g=this.game;if(p[C.P_LIFE]===0){this.enterIdle();return;}const dir=Number(this.key(C.KEY_RIGHT))-Number(this.key(C.KEY_LEFT));g.handlerData[0]=mat;g.handlerData[1]=0;g.handler('HandlerJump');if(g.handlerData[1]>0)this.enterJump(dir,g.handlerData[1]);else this.enterRoll();}
  enterKeyState(){const p=this.data,g=this.game;if(p[C.P_LIFE]<=0){this.enterIdle();return;}const dir=Number(this.key(C.KEY_RIGHT))-Number(this.key(C.KEY_LEFT));if(this.key(C.KEY_JUMP)){g.handlerData[0]=-1;g.handlerData[1]=0;g.handler('HandlerJump');if(g.handlerData[1]>0)this.enterJump(dir,g.handlerData[1]);}else if(dir)this.enterWalk(dir);else this.enterIdle();}
  density(x,y){return this.game.density[this.game.materialAt(x,y)];}
  free(x1,y1,x2,y2){for(let y=y1;y<y2;y++)for(let x=x1;x<x2;x++)if(this.density(x,y)===2)return false;return true;}
  checkX(){const [x1,y1,x2,y2]=this.bb(false),dir=this.data[C.P_DIR];return dir===1?this.free(x2,y1,x2+4,y2-8):dir===-1?this.free(x1-4,y1,x1,y2-8):false;}
  checkJumpY(step){const [x1,y1,x2]=this.bb(false);for(let y=y1-1;y>y1-1-step;y--)for(let x=x1;x<x2;x++)if(this.density(x,y)===2)return y1-1-y;return step;}
  checkFallY(step){const [x1,,x2,y2]=this.bb(false);for(let y=y2;y<y2+step;y++)for(let x=x1;x<x2;x++)if(this.density(x,y)!==0)return y-y2;return step;}
  checkCollision(){const [x1,,x2,y2]=this.bb(false);for(let y=y2-4;y<y2;y++)for(let x=x1;x<x2;x++)if(this.density(x,y)===2){this.data[C.P_Y]-=y2-y;return;}}
  checkJumper(){const [x1,,x2,y2]=this.bb(false);for(let x=x1;x<x2;x++){const mat=this.game.materialAt(x,y2);if(this.game.density[mat]===3)return mat;}return -1;}
  readMaterial(){const p=this.data,g=this.game,[x1,y1,x2,y2]=this.bb(false);p[C.P_MATINSIDE]=0;p[C.P_MATUNDER]=0;for(let y=y1;y<y2;y++)for(let x=x1;x<x2;x++)p[C.P_MATINSIDE]|=1<<g.materialAt(x,y);for(let x=x1;x<x2;x++)p[C.P_MATUNDER]|=1<<g.materialAt(x,y2);p[C.P_MATCENTER]=g.materialAt(tr((x1+x2)/2),tr((y1+y2)/2));}
  checkColliders(){const g=this.game,box=this.bb();for(let i=0;i<g.colliders.length;i++){const idx=g.colliders[i],b=g.map.objects[idx];if(b[20]||!(b[23]&1))continue;const hit=overlaps(box,brushBox(b))||ringElevatorArrival(g,idx,box);if(!hit&&!b[31])continue;g.handlerData[0]=idx;g.handlerData[1]=!hit?0:b[31]?2:1;g.handler('HandlerCollision');b[31]=Number(hit);}}
  snap(){const p=this.data,g=this.game,[x1,y1,x2,y2]=this.bb();let up=0,down=5,snap=false;for(const idx of g.colliders){const b=g.map.objects[idx];if(b[20]||!(b[23]&2))continue;const [cx1,cy1,cx2]=brushBox(b);if(x2<=cx1||x1>=cx2)continue;if(y2<=cy1&&cy1<y2+5)down=Math.min(down,cy1-y2);if(y1<=cy1&&cy1<y2)up=Math.max(up,y2-cy1);}if(up>0){snap=true;p[C.P_Y]-=Math.min(up,4);}else if(down<=4&&this.checkFallY(down)===down){snap=true;p[C.P_Y]+=down;}if(snap&&p[C.P_STATUS]===C.STATUS_FALL)this.enterRoll();return snap;}
  update(){
    const p=this.data,g=this.game;if(p[C.P_DISABLE]||this.debug||!g.isUpdate(p[C.P_DELAY]))return;
    this.readMaterial();this.checkColliders();g.handler('HandlerPlayerUpdate');if(p[C.P_CUSTOMMOVE])return;
    applyRingElevatorInputLock(g);
    if(p[C.P_STATUS]===C.STATUS_IDLE||p[C.P_STATUS]===C.STATUS_WALK)this.enterKeyState();
    const status=p[C.P_STATUS];
    if(status===C.STATUS_IDLE)p[C.P_FRAME]++;
    else if(status===C.STATUS_WALK){if(this.checkX())p[C.P_X]+=p[C.P_DIR]*4;p[C.P_FRAME]++;}
    else if(status===C.STATUS_JUMP){if(this.checkX())p[C.P_X]+=p[C.P_DIR]*4;p[C.P_Y]-=this.checkJumpY(Math.min(p[C.P_POW],7));p[C.P_POW]--;p[C.P_FRAME]++;if(p[C.P_POW]<0){if(this.checkFallY(1)===0)this.enterKeyState();else this.enterFall();}}
    else if(status===C.STATUS_FALL){if(this.checkX())p[C.P_X]+=p[C.P_DIR]*4;const step=Math.min(p[C.P_POW],7),actual=this.checkFallY(step);p[C.P_Y]+=actual;p[C.P_FRAME]++;p[C.P_STUNLEVEL]++;if(actual<step){const mat=this.checkJumper();if(mat>=0)this.enterJumper(mat);else this.enterRoll();}else p[C.P_POW]++;}
    else if(status===C.STATUS_SCRIPTED&&p[C.P_ANIM])p[C.P_FRAME]++;
    if(p[C.P_STATUS]!==C.STATUS_SCRIPTED){const snap=this.snap();if(!snap&&(p[C.P_STATUS]===C.STATUS_IDLE||p[C.P_STATUS]===C.STATUS_WALK)&&this.checkFallY(1)>0){this.enterFall();p[C.P_Y]++;p[C.P_POW]++;}this.checkCollision();}
  }
  draw(vx,vy){const p=this.data,tile=this.tile(),g=this.game;if(p[C.P_DISABLE]||!tile)return;const rx=Math.floor(p[C.P_X]/g.map.roomW),ry=Math.floor(p[C.P_Y]/g.map.roomH);g.paint.sprite(tile,g.paint.originX+vx+p[C.P_X]-rx*g.map.roomW-tr(tile.frameWidth/2),g.paint.originY+vy+p[C.P_Y]-ry*g.map.roomH+tr(p[C.P_H]/2)-tile.height,[0,0,tile.frameWidth,tile.height],p[C.P_FLIP],computeFrame(p[C.P_FRAME],tile.frames,p[C.P_ANIM]),p[C.P_COLOR],p[C.P_SHADER]);}
}
