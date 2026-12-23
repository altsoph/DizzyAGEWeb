import test from 'node:test';
import assert from 'node:assert/strict';
import {deflateSync} from 'node:zlib';
import {Runtime} from '../src/engine/runtime.js';
import {VFS,stringToBytes} from '../src/engine/assets.js';
import {Paint} from '../src/engine/paint.js';
import {C} from '../src/engine/abi.js';
import {SCROLL_CONSTANTS as S,gameDisplay} from '../src/engine/display.js';
import {configPath,gameConfig,iniInteger} from '../src/engine/config.js';
import {openGameFiles} from '../src/engine/game-source.js';
import {captureSession,restoreSession} from '../src/engine/session.js';
import {attachInput} from '../src/engine/input.js';
import {AudioEngine} from '../src/engine/sound.js';
import {nil,ref} from '../src/engine/value.js';
import {supportPixels} from '../src/navigation-assist.js';

const vfs=(data={})=>new VFS(Object.entries(data).map(([name,data])=>({name,data:stringToBytes(data)})));
const pixel=(p,x,y)=>Array.from(p.pixels.slice((y*p.width+x)*4,(y*p.width+x)*4+4));
const tile={id:1,width:2,height:2,frames:1,frameWidth:2,pixels:Uint8ClampedArray.of(255,0,0,255,0,255,0,255,0,0,255,255,255,255,0,255)};
function scene(version='2.2'){
  const g=new Runtime(vfs({'data/dizzy.inf':`dizzyage_version=${version}`}));g.compiled=true;
  g.paint.configure({width:20,height:16,originX:3,originY:2});g.paint.tileIds.set(1,tile);
  Object.assign(g.map,{width:3,height:3,roomW:8,roomH:6,partitions:Array.from({length:9},()=>[])});
  const b=new Int32Array(48);b[1]=9;b[2]=7;b[3]=b[4]=b[9]=b[10]=2;b[5]=1;b[12]=-1;b[13]=1;b[14]=100;b[18]=7;b[19]=3;
  g.map.brushes=[b];g.map.partitions[4]=[0];g.g[C.G_VIEWX]=1;g.g[C.G_VIEWY]=1;g.player.set(C.P_DISABLE,1);g.material={};g.setRoom(1,1);
  return g;
}
test('2.4 viewport constants, 3x3 collision and camera mode work for old/no declared versions',()=>{
  for(const version of ['2.0','2.2','2.4','']){
    const g=scene(version);for(const [name,slot] of Object.entries(S))assert.equal(g.env.globals.get(name).value.v,slot);
    g.g[S.G_FULLMATERIALMAP]=1;g.refreshMaterial();assert.equal(g.material.full,true);
    assert.deepEqual([g.material.width,g.material.height],[24,18]);
    g.g[S.G_VIEWPORTX]=3;assert.deepEqual(g.viewOffset(),[0,0]);
    g.g[S.G_VIEWPORTMODE]=1;assert.deepEqual(g.viewOffset(),[3,0]);
    g.g[S.G_FULLMATERIALMAP]=0;g.refreshMaterial();assert.equal(g.material.full,false,'mode and full material are independent');
  }
});
test('world flip reflects X, Y and both around the native viewport, without moving physics or HUD',()=>{
  const g=scene(),p=g.paint;g.draw();const original=p.pixels.slice(),state=g.snapshot();
  for(const flags of [1,2,3]){
    g.g[S.G_VIEWPORTFLIP]=flags;g.draw();
    for(let y=3;y<9;y++)for(let x=4;x<12;x++){
      const sx=flags&1?15-x:x,sy=flags&2?11-y:y;
      assert.deepEqual(pixel(p,x,y),Array.from(original.slice((sy*20+sx)*4,(sy*20+sx)*4+4)));
    }
    assert.deepEqual(g.snapshot().player,state.player);assert.equal(g.frame,state.frame);
    assert.deepEqual(pixel(p,0,0),[0,0,0,255]);
  }
  g.env.compile('func HandlerDrawHud(){HudDrawTile(1,2,2,2,2,0,0,2,2,0,0);}','<hud>');
  g.draw();assert.deepEqual(pixel(p,5,4),[255,0,0,255],'HUD is drawn after world reflection');
});
test('flip composes with scrolling and shake and survives translated-world replay',()=>{
  const g=scene();g.g[S.G_VIEWPORTMODE]=1;g.g[S.G_VIEWPORTX]=-1;g.g[C.G_SHAKEY]=1;g.draw();const before=g.paint.pixels.slice();
  g.paint.traceWorld=true;g.g[S.G_VIEWPORTFLIP]=3;g.draw();const expected=g.paint.pixels.slice(),commands=g.paint.worldCommands;
  assert.notDeepEqual(before,expected);g.paint.pixels.fill(0);g.paint.replayWorld(commands);assert.deepEqual(g.paint.pixels,expected);
});
test('support overlay follows reflection while collision queries retain world coordinates',()=>{
  const g=scene();g.density[7]=2;g.draw();const original=supportPixels(g);g.g[S.G_VIEWPORTFLIP]=3;
  const flipped=supportPixels(g);assert.equal(g.materialAt(1,1),7);
  for(let y=3;y<9;y++)for(let x=4;x<12;x++)assert.deepEqual([...flipped.slice((y*20+x)*4,(y*20+x)*4+4)],[...original.slice(((11-y)*20+15-x)*4,((11-y)*20+15-x)*4+4)]);
});
test('native 2.4 collision clipping retains later frames, rotations, scaling and the alpha threshold',()=>{
  const p=new Paint(new VFS()),t={width:4,height:1,frames:2,frameWidth:2,pixels:Uint8ClampedArray.of(0,0,0,128,0,0,0,129,255,255,255,255,255,255,255,128)};
  for(const [flip,scale,expected] of [[0,1,[7,0,0,0]],[1,1,[0,7,0,0]],[4,1,[7,0,0,0]],[0,2,[7,7,0,0]]]){
    const target={width:4,height:4,pixels:new Uint8Array(16),clip:[0,0,4,4],material:7};
    p.sprite(t,0,0,[0,0,2,1],flip,1,0,1,scale,target);assert.deepEqual([...target.pixels.slice(0,4)],expected);
  }
});
test('legacy restore upgrades constant cells without renumbering and rebuilds stale collision pixels',()=>{
  const g=scene(),cell=g.env.globals.get('G_VIEWPORTFLIP');cell.value=nil();g.env.define('alias',ref(cell));
  // Persist the fixture exactly like a real loaded tile, including its source.
  const data=new Uint8Array(34);data[2]=2;data[12]=data[14]=2;data[16]=32;data[17]=40;
  for(let i=0;i<4;i++)data.set([tile.pixels[i*4+2],tile.pixels[i*4+1],tile.pixels[i*4],255],18+i*4);
  const path='data/tiles/1 fixture.tga',entry={name:path,data};g.vfs.entries.push(entry);g.vfs.files.set(path,entry);
  g.paint.cache.set(path,tile);g.paint.tiles=[{...tile,path}];
  g.env.compile('func pending(){stop;GameSet(G_VIEWPORTFLIP,3);}','<legacy>');g.latent.start('pending');g.latent.run();
  g.material.pixels.fill(0);const saved=captureSession(g),oldIds=[...saved.env.ids],oldNames=[...saved.env.globalNames],player=g.player.data.slice();
  const fresh=new Runtime(g.vfs);restoreSession(fresh,saved);
  assert.deepEqual([...fresh.env.ids],oldIds);assert.deepEqual(fresh.env.globalNames,oldNames);
  assert.equal(fresh.env.globals.get('alias').value.v,fresh.env.globals.get('G_VIEWPORTFLIP'));
  assert.equal(fresh.materialAt(1,1),7);assert.deepEqual(fresh.player.data,player);assert.equal(fresh.frame,g.frame);
  fresh.latent.run();assert.equal(fresh.viewFlip(),3);
  assert.equal(saved.env.globals.get('G_VIEWPORTFLIP').value.t,0,'input snapshot remains untouched');
});

function pak(files){
  const header=Buffer.alloc(24),parts=[],fat=[];let offset=24;
  for(const [name,value] of Object.entries(files)){
    const data=Buffer.from(value),n=Buffer.from(name),entry=Buffer.alloc(17+n.length);
    entry.writeUInt32LE(offset,4);entry.writeUInt32LE(data.length,8);entry.writeUInt32LE(data.length,12);n.copy(entry,16);fat.push(entry);parts.push(data);offset+=data.length;
  }
  const raw=Buffer.concat(fat),directory=deflateSync(raw);header.writeUInt32LE(0x024b4150);header.writeUInt32LE(fat.length,4);header.writeUInt32LE(offset,8);header.writeUInt32LE(directory.length,12);header.writeUInt32LE(raw.length,16);header.writeUInt32LE(directory.reduce((a,b)=>(a+b)>>>0,0),20);
  return Buffer.concat([header,...parts,directory]);
}
const file=(name,value)=>{const b=typeof value==='string'?Buffer.from(value):value;return {name,size:b.length,arrayBuffer:async()=>b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength)};};
const main={'data/scripts/dizzy.gs':'func HandlerGameInit(){}','data/dizzy.inf':'game_screen_bw=400\ngame_screen_bh=250\ngame_screen_w=400\ngame_screen_h=250'};
test('renamed EXE/PAK/INI pairing wins over an unrelated dizzy.pak and survives checkpoint restoration',async()=>{
  const {vfs:v}=await openGameFiles([file('Wrap/Adventure.EXE','metadata only'),file('Wrap/Adventure.PAK',pak({...main,'adventure.ini':'[VIDEO]\nwidth=400\nheight=250\nscale=1'})),file('Wrap/Adventure.INI','[VIDEO]\nwidth=800\nheight=592\nscale=2'),file('Wrap/dizzy.pak',pak({'unrelated':'data'})),file('Wrap/dizzy.ini','[VIDEO]\nwidth=320\nheight=240\nscale=1')]);
  assert.equal(configPath(v),'adventure.ini');assert.equal(gameDisplay(v).height,296,'disk INI wins over archive copy');
  const g=new Runtime(v),saved=captureSession(g),fresh=new Runtime(new VFS(v.entries));restoreSession(fresh,saved);
  assert.equal(fresh.vfs.configPath,'adventure.ini');assert.equal(fresh.paint.height,296);
});
test('unpacked custom executable, bare PAK with custom INI, unique legacy INI and ambiguous packages',async()=>{
  const entries=Object.entries(main).map(([name,data])=>file('Root/'+name,data));
  const {vfs:v}=await openGameFiles([...entries,file('Root/Game.exe','x'),file('Root/setup.exe','x'),file('Root/Game.ini','[AUDIO]\nvolfx=35')]);
  assert.equal(configPath(v),'game.ini');assert.equal(gameConfig(v).fxVolume,35);
  const bare=await openGameFiles([file('alone.pak',pak({...main,'alone.ini':'[AUDIO]\nvolmusic=25'}))]);assert.equal(configPath(bare.vfs),'alone.ini');
  assert.equal(configPath(vfs({'special.ini':'[VIDEO]\nscale=2'})),'special.ini');
  assert.throws(()=>configPath(vfs({'one.ini':'','two.ini':''})),/Multiple game INI/);
  await assert.rejects(openGameFiles([...entries,file('Root/one.exe',''),file('Root/two.exe',''),file('Root/one.ini',''),file('Root/two.ini','')]),/Multiple game executables/);
});
test('native INI integer notation, named audio settings and keyboard settings are applied',()=>{
  assert.equal(iniInteger('010',-1),8);assert.equal(iniInteger('0x20',-1),32);assert.equal(iniInteger('broken',7),7);
  assert.deepEqual(gameDisplay(vfs({'custom.ini':'[VIDEO]\nwidth=800\nheight=600\nscale=2'})),{width:400,height:300,originX:72,originY:54,scrolling:true});
  const v=vfs({'custom.ini':'[AUDIO]\nvolfx=25\nvolmusic=60\n[INPUT]\nkey1_left=20\nkey2_left=0\n'});v.configPath='custom.ini';
  const audio=new AudioEngine(v);assert.equal(audio.fxVolume,25);assert.equal(audio.musicVolume,60);
  const g=new Runtime(v),handlers={},el={addEventListener:(n,f)=>handlers[n]=f,removeEventListener:n=>delete handlers[n],contains:()=>false};const detach=attachInput(g,el);
  const emit=(kind,code)=>handlers[kind]({target:el,code,preventDefault(){}});
  emit('keydown','ArrowLeft');assert.equal(g.input.held,0);emit('keyup','ArrowLeft');emit('keydown','KeyT');assert.equal(g.input.held,1);emit('keyup','KeyT');
  emit('keydown','Space');assert.equal(g.input.held,1<<C.KEY_ACTION,'requested browser Space alias remains action');emit('keyup','Space');
  emit('keydown','KeyA');assert.equal(g.input.held,1);detach();assert.equal(g.input.held,0);
});
