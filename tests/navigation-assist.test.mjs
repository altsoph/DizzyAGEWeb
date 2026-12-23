import test from 'node:test';
import assert from 'node:assert/strict';
import {C} from '../src/engine/abi.js';
import {VFS} from '../src/engine/assets.js';
import {Runtime} from '../src/engine/runtime.js';
import {captureSession,restoreSession} from '../src/engine/session.js';
import {supportPixels,mapPoint,DoubleTap,teleportPlayer,teleportPoint} from '../src/navigation-assist.js';

function fixture(){
  const game=new Runtime(new VFS());game.compiled=true;
  Object.assign(game.map,{width:2,height:1,roomW:80,roomH:64,partitions:[[],[]],roomNames:['A','B']});
  game.paint.configure({width:100,height:90,originX:3,originY:2});
  game.g[C.G_VIEWX]=7;game.g[C.G_VIEWY]=6;
  game.density.set([0,2,1,3]);
  game.paint.tileIds.set(1,{id:1,width:2,height:2,frameWidth:2,frames:1,pixels:new Uint8ClampedArray([255,255,255,255,255,255,255,0,255,255,255,255,255,255,255,255])});
  game.paint.tileIds.set(2,{id:2,width:1,height:1,frameWidth:1,frames:1,pixels:new Uint8ClampedArray([255,255,255,255])});
  game.material={};game.setRoom(0,0);game.player.set(C.P_X,30);game.player.set(C.P_Y,30);
  return game;
}
function brush(x,y,w,h,material,tile=2){
  const b=new Int32Array(48);b[C.B_X]=x;b[C.B_Y]=y;b[C.B_W]=w;b[C.B_H]=h;b[C.B_TILE]=tile;
  b[9]=tile===1?2:1;b[10]=tile===1?2:1;b[C.B_COLOR]=-1;b[C.B_SHADER]=1;b[C.B_DRAW]=2;b[C.B_MATERIAL]=material;return b;
}
function addBrush(game,b){game.map.brushes.push(b);game.map.partitions.forEach(p=>p.push(game.map.brushes.length-1));game.refreshMaterial();}
const rgba=(pixels,width,x,y)=>Array.from(pixels.slice((y*width+x)*4,(y*width+x)*4+4));

test('overlay follows pixel masks, supports invisible terrain and excludes non-support materials',()=>{
  const game=fixture();addBrush(game,brush(20,20,2,2,1,1));addBrush(game,brush(30,20,3,2,2));addBrush(game,brush(40,20,3,2,3));
  game.density[4]=0;addBrush(game,brush(50,20,2,2,4));
  const before=captureSession(game),pixels=supportPixels(game);
  assert.deepEqual(rgba(pixels,100,30,28),[73,225,255,245]);
  assert.equal(rgba(pixels,100,31,28)[3],0,'transparent sprite pixel is not a collider');
  assert.deepEqual(rgba(pixels,100,40,28),[255,205,74,245]);
  assert.deepEqual(rgba(pixels,100,50,28),[255,114,221,245]);
  assert.equal(rgba(pixels,100,60,28)[3],0,'water/hazards without density are not supports');
  assert.deepEqual(captureSession(game),before,'drawing overlays does not alter game state or pixels');
});

test('overlay uses camera/shake offsets, clips to viewport, tracks platform movement and ignores disabled objects',()=>{
  const game=fixture();game.g[C.G_SHAKEX]=2;game.g[C.G_SHAKEY]=-1;game.viewOffset=()=>[-5,3];
  addBrush(game,brush(20,20,2,2,1));
  const platform=brush(40,30,12,8,0);platform[C.O_COLLIDER]=2;platform[C.B_DRAW]=0;
  const disabled=brush(20,40,12,8,0);disabled[C.O_COLLIDER]=2;disabled[C.O_DISABLE]=1;
  const trigger=brush(30,40,12,8,0);trigger[C.O_COLLIDER]=1;
  game.map.objects=[platform,disabled,trigger];game.gather();
  let pixels=supportPixels(game);
  assert.deepEqual(rgba(pixels,100,27,30),[73,225,255,245]);
  assert.deepEqual(rgba(pixels,100,47,40),[134,255,124,255]);
  assert.equal(rgba(pixels,100,27,50)[3],0);assert.equal(rgba(pixels,100,37,50)[3],0);
  platform[C.O_X]+=4;pixels=supportPixels(game,pixels);
  assert.equal(rgba(pixels,100,47,40)[3],0);assert.deepEqual(rgba(pixels,100,51,40),[134,255,124,255]);
  assert.equal(rgba(pixels,100,9,40)[3],0,'HUD/border remains clear');
});

test('map targeting is independent of bitmap resolution, CSS scale and room-label origin',()=>{
  for(const [width,height]of [[48,38],[96,76],[160,64],[321.25,99.5]]){
    const layout={columns:2,rows:1,roomWidth:80,roomHeight:64};
    const rect={left:-41,top:123,width,height};
    assert.deepEqual(mapPoint(layout,rect,rect.left+width*.75,rect.top+height*.5),{x:120,y:32});
    assert.equal(mapPoint(layout,rect,rect.left+width,rect.top),null);
    assert.equal(mapPoint(layout,rect,rect.left-1,rect.top),null);
  }
});

test('double T requires distinct presses, current authorization and no text entry/modifiers',()=>{
  const tap=new DoubleTap(),event={code:'KeyT',target:{closest:()=>false}};
  assert.equal(tap.press(event,true,0),false);
  assert.equal(tap.press({...event,repeat:true},true,10),false);
  assert.equal(tap.press(event,true,200),true);
  assert.equal(tap.press(event,true,210),false);assert.equal(tap.press(event,true,900),false);
  assert.equal(tap.press(event,false,950),false);assert.equal(tap.press(event,true,980),false);
  tap.reset();assert.equal(tap.press(event,true,1000),false);
  for(const extra of [{ctrlKey:true},{metaKey:true},{altKey:true},{shiftKey:true},{isComposing:true},{code:'KeyA'},{target:{closest:()=>true}}]){
    assert.equal(tap.press({...event,...extra},true,1100),false);
    assert.equal(tap.press(event,true,1200),false);tap.reset();
  }
});

test('double T accepts focused map options only while the host authorises map hover',()=>{
  for(const id of ['map-zoom','map-coordinates','map-show-all']){
    const tap=new DoubleTap(),event={code:'KeyT',target:{closest:()=>true,matches:selector=>selector.split(',').includes('#'+id)}};
    assert.equal(tap.press(event,true,0),false);
    assert.equal(tap.press(event,true,100),true,`focused ${id} must not suppress the map shortcut`);
    assert.equal(tap.press(event,true,200),false);
    assert.equal(tap.press(event,false,300),false,'leaving the map/closing advanced mode cancels the gesture');
    assert.equal(tap.press(event,true,400),false);
    assert.equal(tap.press({...event,ctrlKey:true},true,500),false);
    assert.equal(tap.press(event,true,600),false);
    assert.equal(tap.press({...event,repeat:true},true,650),false);
    assert.equal(tap.press(event,true,700),true);
  }
  for(const id of ['journal-search','game-language','archive-url']){
    const tap=new DoubleTap(),event={code:'KeyT',target:{closest:()=>true,matches:selector=>selector.split(',').includes('#'+id)}};
    assert.equal(tap.press(event,true,0),false);assert.equal(tap.press(event,true,100),false);
  }
});

test('teleport preserves quests/inventory, calls room hooks in order, resets motion and survives checkpoint restore',()=>{
  const game=fixture();game.env.compile('int progress; func Setup(){progress=7;} func HandlerRoomClose(){ progress+=10; } func HandlerRoomOpen(){ progress+=100; }');game.env.invoke('Setup');
  game.g[C.G_INVENTORY]=3;game.player.set(100,77);game.player.enterJump(1,9);game.player.set(C.P_STUNLEVEL,55);
  game.input.held=2;game.oldKeys=2;game.g[C.G_KEYS]=2;
  const life=game.player.get(C.P_LIFE),frame=game.frame;
  teleportPlayer(game,{x:120,y:30});
  assert.equal(game.g[C.G_ROOMX],1);assert.equal(game.env.globals.get('progress').value.v,117);
  assert.equal(game.player.get(C.P_X),120);assert.equal(game.player.get(C.P_Y),30);
  assert.equal(game.player.get(C.P_LIFE),life);assert.equal(game.player.get(100),77);assert.equal(game.g[C.G_INVENTORY],3);
  assert.equal(game.player.get(C.P_STUNLEVEL),0);assert.equal(game.player.get(C.P_POW),0);assert.equal(game.input.held,0);assert.equal(game.oldKeys,0);assert.equal(game.frame,frame);
  const state=captureSession(game),restored=fixture();restoreSession(restored,state);
  assert.deepEqual(Array.from(restored.player.data),Array.from(game.player.data));assert.equal(restored.env.globals.get('progress').value.v,117);
  teleportPlayer(game,{x:130,y:30});assert.equal(game.env.globals.get('progress').value.v,117,'same-room teleport does not re-enter room');
  game.player.update();assert.ok(game.player.get(C.P_Y)>30,'normal gravity resumes');
});

test('blocked targets, edges and pending scripts leave the entire original state intact',()=>{
  const game=fixture();addBrush(game,brush(110,20,3,20,1));
  game.paint.traceWorld=true;game.paint.worldCommands=[];
  const before=captureSession(game),material=game.material,trace=structuredClone(game.paint.worldCommands);
  // The centre is clear; the left edge of the body intersects the wall.
  assert.throws(()=>teleportPlayer(game,{x:118,y:30}),/solid/);
  assert.throws(()=>teleportPlayer(game,{x:2,y:30}),/inside/);
  assert.deepEqual(captureSession(game),before);assert.equal(game.material,material);assert.deepEqual(game.paint.worldCommands,trace);
  game.env.compile('func pending(){stop;}');game.latent.start('pending');game.latent.run();
  const pending=captureSession(game);assert.throws(()=>teleportPlayer(game,{x:140,y:30}),/scripted/);assert.deepEqual(captureSession(game),pending);
});

test('standard teleports keep the four-pixel movement phase and can enter a body-width passage',()=>{
  const game=fixture();
  addBrush(game,brush(0,40,24,24,1));addBrush(game,brush(40,40,40,24,1));
  game.player.set(C.P_X,30);game.player.set(C.P_Y,30);
  game.input.held=0;
  for(let i=0;i<12;i++){game.frame++;game.player.update();}
  assert.equal(game.player.get(C.P_Y),30,'off-grid body catches the edge of a 16px shaft');
  assert.deepEqual(teleportPlayer(game,{x:30,y:30}),{x:32,y:30});
  for(let i=0;i<12;i++){game.frame++;game.player.update();}
  assert.ok(game.player.get(C.P_Y)>30,'aligned body falls through the original opening');
  assert.equal(game.player.get(C.P_X)%4,0);
  for(let x=28;x<=36;x++)assert.ok(Math.abs(teleportPoint(game,{x,y:30}).x-x)<=2);
});

test('grid snapping respects a declared starting phase and does not alter custom scripted movement',()=>{
  const game=fixture();game.env.compile('#def PLAYER_BEGINX 30\n');
  assert.deepEqual(teleportPoint(game,{x:31,y:30}),{x:30,y:30});
  assert.deepEqual(teleportPoint(game,{x:32,y:30}),{x:34,y:30});
  game.player.set(C.P_CUSTOMMOVE,1);
  assert.deepEqual(teleportPoint(game,{x:31,y:30}),{x:31,y:30});
});

test('collision validation covers the snapped body, not the unsnapped cursor position',()=>{
  const game=fixture();addBrush(game,brush(39,20,1,20,1));
  assert.equal(game.player.free(22,20,38,40),true,'raw cursor body is free');
  const before=captureSession(game);
  assert.throws(()=>teleportPlayer(game,{x:30,y:30}),/solid/);
  assert.deepEqual(captureSession(game),before);
});

test('custom two-pixel motion reaches an exact scripted target after teleporting',()=>{
  const game=fixture();game.player.set(C.P_CUSTOMMOVE,1);game.player.set(C.P_DELAY,1);
  game.env.compile(`
    func PlayerSetPos(x,y){PlayerSet(P_X,(x/2)*2);PlayerSet(P_Y,y);}
    func WalkTo(target){while(1){GameSet(G_KEYS,0);x=PlayerGet(P_X);if(x<target)GameSet(G_KEYS,2);else if(x>target)GameSet(G_KEYS,1);else return;stop;}}
    func HandlerPlayerUpdate(){keys=GameGet(G_KEYS);if(keys&1)PlayerSet(P_X,PlayerGet(P_X)-2);if(keys&2)PlayerSet(P_X,PlayerGet(P_X)+2);}
  `);
  // The old raw-coordinate teleport admits an odd X, producing a two-cycle.
  game.player.set(C.P_X,49);game.latent.start('WalkTo',[{t:1,v:50}]);
  for(let i=0;i<20;i++){game.latent.run();game.player.update();}
  assert.equal(game.latent.frames.length,1);assert.equal(game.player.get(C.P_X),49);
  game.latent.frames=[];game.latent.stack=[];game.running=-1;
  assert.deepEqual(teleportPlayer(game,{x:49,y:30}),{x:50,y:30});
  game.latent.start('WalkTo',[{t:1,v:50}]);game.latent.run();
  assert.equal(game.latent.frames.length,0,'arrival equality is now reachable');
  assert.deepEqual(teleportPoint(game,{x:47,y:31}),{x:48,y:31});
});

test('custom grid inference rejects branches, side effects, float steps and unrelated constants',()=>{
  const game=fixture();game.player.set(C.P_CUSTOMMOVE,1);
  game.env.compile('#def CM_STEPX 2\n');
  for(const body of [
    'PlayerSet(P_X,x);PlayerSet(P_Y,y);',
    'if(x>0)PlayerSet(P_X,(x/2)*2);PlayerSet(P_Y,y);',
    'GameSet(100,1);PlayerSet(P_X,(x/2)*2);PlayerSet(P_Y,y);',
    'PlayerSet(P_X,(x/2.0)*2.0);PlayerSet(P_Y,y);',
    'PlayerSet(P_X,(x/2)*4);PlayerSet(P_Y,y);'
  ]){
    game.env.compile('func PlayerSetPos(x,y){'+body+'}');
    const before=captureSession(game);
    assert.deepEqual(teleportPoint(game,{x:31,y:30}),{x:31,y:30});
    assert.deepEqual(captureSession(game),before,'inspection must not run the setter');
  }
});

test('custom grid alignment is checked against the whole body before any mutation',()=>{
  const game=fixture();game.player.set(C.P_CUSTOMMOVE,1);
  game.env.compile('func PlayerSetPos(horizontal,vertical){PlayerSet(P_X,(horizontal/2)*2);PlayerSet(P_Y,vertical);}');
  addBrush(game,brush(39,20,1,20,1));
  const before=captureSession(game);
  assert.equal(game.player.free(23,20,39,40),true);
  assert.throws(()=>teleportPlayer(game,{x:31,y:30}),/solid/);
  assert.deepEqual(captureSession(game),before);
});
