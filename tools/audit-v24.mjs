import fs from 'node:fs';
import path from 'node:path';
import {Runtime} from '../src/engine/runtime.js';
import {VFS,stringToBytes} from '../src/engine/assets.js';
import {C} from '../src/engine/abi.js';

const root=path.resolve(process.argv[2]??'');
if(!process.argv[2]||!fs.existsSync(path.join(root,'Game/DizScript.cpp')))throw Error('Usage: node tools/audit-v24.mjs /path/to/extracted/dizzyage-src');
const read=p=>fs.readFileSync(path.join(root,p),'utf8');
const strip=s=>s.replace(/\/\*[\s\S]*?\*\//g,'').replace(/\/\/[^\n]*/g,'');
const engine=strip(read('Game/DizScript.cpp'));
const names=new Set([...engine.matchAll(/GS_REGFN\s*\(\s*(\w+)\s*\)/g)].map(m=>m[1]).filter(x=>x!=='fn'));
for(const n of ['default','math','file','win'])for(const m of strip(read(`Engine/Gs/gslib_${n}.cpp`)).matchAll(/gs_regfn\s*\(\s*vm\s*,\s*"([^"]+)"/g))names.add(m[1]);
const game=(version='2.4')=>{const v=new VFS();v.writable.set('data/dizzy.inf',stringToBytes(`dizzyage_version=${version}`));return new Runtime(v);};
const r=game();const required=[...names].sort();
const result={sourceVersion:'2.4',scope:'Registered API inventory and small synthetic renderer probes; not full native replay',api:{required:required.length,registered:required.filter(n=>r.env.ids.has(n)).length,implemented:required.filter(n=>r.implementedBindings.includes(n)).length,missing:required.filter(n=>!r.env.ids.has(n)),unimplemented:required.filter(n=>r.env.ids.has(n)&&!r.implementedBindings.includes(n))},probes:{}};
result.probes.viewportConstant={registered:r.env.globals.has('G_VIEWPORTFLIP'),expected:true};
try{r.env.compile('func probe(){return JoystickAxe(0);}','<v24-audit>');result.probes.joystickAxis={value:r.env.invoke('probe')};}catch(e){result.probes.joystickAxis={error:e.message,expected:'0 with no joystick attached'};}
const tile={id:1,width:2,height:1,frameWidth:1,frames:2,pixels:Uint8ClampedArray.of(0,0,0,0,255,0,0,255)};
for(const flip of [0,4]){
 const target={width:4,height:4,pixels:new Uint8Array(16),clip:[0,0,4,4],material:7};
 r.paint.sprite(tile,0,0,[0,0,1,1],flip,1,-1,1,1,target);
 result.probes[`blockingBrushFrame1${flip?'Rotated':''}`]={material:target.pixels[0],expected:7};
}
for(const version of ['2.2','2.4']){
 const g=game(version);g.g[22]=1;g.map.roomW=g.map.roomH=32;
 result.probes[`fullMaterialWithDeclared${version}`]={full:g.renderMaterial(0,0).full,expected:true};
 g.g[19]=12;result.probes[`viewportOffsetWithoutMode${version}`]={offset:g.viewOffset(),expected:[0,0]};
 g.g[18]=1;result.probes[`viewportOffsetWithMode${version}`]={offset:g.viewOffset(),expected:[12,0]};
}
// Set the raw numeric slot as well as checking constant registration.
const g=game();g.paint.configure({width:32,height:32,originX:0,originY:0});g.map.width=g.map.height=1;g.map.roomW=g.map.roomH=32;g.g[C.G_VIEWX]=g.g[C.G_VIEWY]=0;g.player.set(C.P_DISABLE,1);
g.paint.tileIds.set(1,{id:1,width:1,height:1,frameWidth:1,frames:1,pixels:Uint8ClampedArray.of(255,0,0,255)});
const b=new Int32Array(48);b[1]=3;b[2]=4;b[3]=b[4]=b[9]=b[10]=1;b[5]=1;b[12]=-1;b[13]=1;b[14]=100;b[19]=1;g.map.brushes=[b];g.map.partitions=[[0]];g.draw();const original=g.paint.pixels.slice();g.g[21]=1;g.draw();result.probes.viewportFlipPixels={changed:original.some((v,i)=>v!==g.paint.pixels[i]),expected:true};
console.log(JSON.stringify(result,null,2));
