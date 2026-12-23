import test from 'node:test';
import assert from 'node:assert/strict';
import {Worker} from 'node:worker_threads';
import {Runtime} from '../src/engine/runtime.js';
import {VFS} from '../src/engine/assets.js';
import {C} from '../src/engine/abi.js';
import {int} from '../src/engine/value.js';
import {captureSession,restoreSession} from '../src/engine/session.js';
import {collectibleAnalysisInput,analyzeCollectibles,collectibleAnalysisSteps} from '../src/engine/collectible-analysis.js';

function fixture(){
  const g=new Runtime(new VFS());g.compiled=true;
  g.env.compile(`
    #def CLASS_ITEM 4
    #def CLASS_COIN 5
    #def CLASS_LIFE 19
    #def P_GEMS 65
    #def MAXGEMS 4
    #def MAXCOINS 2
    #def MAXINVENTORY 2
    func DoPickupObject(idx){
      class=ObjGet(idx,O_CLASS);
      if(class==CLASS_COIN){coins=PlayerGet(P_COINS)+1;ObjSet(idx,O_DISABLE,1);PlayerSet(P_COINS,coins);if(coins==MAXCOINS)OpenDialogMessage("YOU HAVE FOUND ALL THE COAL");}
      else if(class==CLASS_LIFE){gems=PlayerGet(P_GEMS)+1;ObjSet(idx,O_DISABLE,1);PlayerSet(P_GEMS,gems);if(gems==MAXGEMS)OpenDialogMessage("YOU HAVE FOUND ALL THE GEMS");}
    }
    func UseObject_100(tool){Dust(100,tool);}
    func Dust(gem,tool){if(tool==900){idx=ObjFind(gem);ObjSet(idx,O_CLASS,19);}}
    func UseObject_200(tool){Dig(200,201,tool);}
    func Dig(mark,gem,tool){if(tool==901){idx=ObjFind(gem);ObjSet(idx,O_CLASS,19);ObjSet(idx,O_DRAW,3);ObjSet(ObjFind(mark),O_DISABLE,1);}}
  `,'<collectible-transitions>');
  Object.assign(g.map,{width:3,height:1,roomW:256,roomH:192,sourceName:'test.map'});
  g.map.objects=[[100,1,1],[200,1,2],[201,0,1],[300,19,1],[301,19,1],[400,5,3],[401,5,3]].map(([id,cl,tile],i)=>{
    const b=new Int32Array(48);b[C.O_ID]=id;b[C.O_CLASS]=cl;b[C.O_TILE]=tile;b[C.O_X]=i*70;b[C.O_Y]=40;b[C.O_W]=b[C.O_H]=b[9]=b[10]=16;b[C.O_DRAW]=cl?3:0;return b;
  });
  g.map.objectNames=g.map.objects.map(()=> '');g.map.objectIds=new Map(g.map.objects.map((b,i)=>[b[C.O_ID],i]));
  g.g.fill(-1,50,52);g.collectibles.mapLoaded();g.collectibles.setAnalysis(analyzeCollectibles(collectibleAnalysisInput(g)));return g;
}
const gems=g=>g.collectibles.groups.find(s=>s.label==='GEMS');
const entry=(g,id)=>g.collectibles.entries(gems(g).key).find(e=>e.index===g.map.objectIds.get(id));
function invoke(g,name,...args){g.env.invoke(name,args.map(int));g.collectibles.flush();}

test('independent counters include dirty and buried forms without counting reveal markers as gems',()=>{
  const g=fixture(),before=captureSession(g),result=analyzeCollectibles(collectibleAnalysisInput(g));
  assert.deepEqual(result.counterPickups.map(p=>[p.classId,p.playerCounter,p.total,p.label]),[[5,C.P_COINS,2,'COAL'],[19,65,4,'GEMS']]);
  assert.deepEqual(g.collectibles.summary(gems(g).key),{total:4,found:0,carried:0,available:2,hidden:2,unknown:0});
  assert.equal(entry(g,100).interaction,true);assert.equal(entry(g,201).interaction,true);
  assert.equal(entry(g,201).x,g.map.objects[g.map.objectIds.get(200)][C.O_X]);
  assert.ok(!gems(g).indices.includes(g.map.objectIds.get(200)));
  assert.deepEqual(captureSession(g),before,'static discovery never executes the reveal scripts');
});

test('wrong tools do nothing; cleaning and digging retain the group and switch to pickup outlines',()=>{
  const g=fixture(),key=gems(g).key;
  for(const [id,tool] of [[100,900],[200,901]]){
    const gem=id===200?201:id,index=g.map.objectIds.get(gem);
    invoke(g,'UseObject_'+id,999);assert.equal(entry(g,gem).state,'hidden');
    invoke(g,'UseObject_'+id,tool);assert.equal(gems(g).key,key);assert.equal(entry(g,gem).state,'available');assert.equal(entry(g,gem).interaction,false);
    invoke(g,'DoPickupObject',index);assert.equal(entry(g,gem).state,'found');
    assert.ok(!g.collectibles.targets(key,null,true).some(e=>e.index===index));
  }
  assert.equal(g.player.get(65),2);assert.equal(g.collectibles.summary(key).found,2);assert.equal(g.collectibles.summary(key).total,4);
});

test('old snapshots recover each counter separately and keep unrevealed gems as hidden',()=>{
  const g=fixture();
  invoke(g,'UseObject_100',900);invoke(g,'DoPickupObject',g.map.objectIds.get(100));invoke(g,'DoPickupObject',g.map.objectIds.get(300));
  const saved=captureSession(g);delete saved.collectibles;
  const restored=new Runtime(new VFS());restoreSession(restored,saved);restored.collectibles.setAnalysis(analyzeCollectibles(collectibleAnalysisInput(restored)));
  assert.deepEqual(restored.collectibles.summary(gems(restored).key),{total:4,found:2,carried:0,available:1,hidden:1,unknown:0});
  assert.equal(restored.player.get(C.P_COINS),0);assert.equal(entry(restored,201).state,'hidden');
  g.player.set(65,1);const inconsistent=captureSession(g);delete inconsistent.collectibles;
  const uncertain=new Runtime(new VFS());restoreSession(uncertain,inconsistent);uncertain.collectibles.setAnalysis(analyzeCollectibles(collectibleAnalysisInput(uncertain)));
  assert.equal(uncertain.collectibles.summary(gems(uncertain).key).found,0,'inconsistent counter cannot certify collection');
  assert.equal(uncertain.collectibles.summary(gems(uncertain).key).unknown,2);
});

test('analysis declines energy/life pickups, non-unit counters and ambiguous helper parameters',()=>{
  const g=fixture();g.env.compile(`
    func UseObject_800(tool){Maybe(100,tool);}
    func Maybe(id,tool){if(tool==900)id=300;ObjSet(ObjFind(id),O_CLASS,19);}
    func UseObject_801(tool){Loop(100);}
    func Loop(id){Loop(id);}
  `,'<ambiguous>');
  let input=collectibleAnalysisInput(g),result=analyzeCollectibles(input);
  assert.ok(!result.links.some(l=>l.triggerId===800||l.triggerId===801));
  const fn=input.functions.find(f=>f.name==='DoPickupObject');
  for(const i of fn.code)if(i.op==='ref'&&i.a==='P_GEMS')i.a='P_LIFE';
  assert.deepEqual(analyzeCollectibles(input).counterPickups.map(p=>p.classId),[5]);
  input=collectibleAnalysisInput(g);const code=input.functions.find(f=>f.name==='DoPickupObject').code;
  for(let i=0;i<code.length;i++)if(code[i].op==='call'&&code[i].a==='PlayerGet')code[i+1]={op:'push',a:int(2)};
  assert.deepEqual(analyzeCollectibles(input).counterPickups,[]);
});

test('disabling an unconverted object never certifies it as a collected gem',()=>{
  const g=fixture();g.map.objects[0][C.O_DISABLE]=1;g.player.set(65,1);
  const saved=captureSession(g);delete saved.collectibles;
  const restored=new Runtime(new VFS());restoreSession(restored,saved);restored.collectibles.setAnalysis(analyzeCollectibles(collectibleAnalysisInput(restored)));
  assert.equal(entry(restored,100).state,'unknown');assert.equal(restored.collectibles.summary(gems(restored).key).found,0);
});

test('worker and incremental fallback produce identical helper links and profiles',async()=>{
  const input=collectibleAnalysisInput(fixture()),expected=analyzeCollectibles(input),steps=collectibleAnalysisSteps(input);let step;
  do{step=steps.next();}while(!step.done);assert.deepEqual(step.value,expected);
  const worker=new Worker('const {parentPort,workerData}=require("node:worker_threads");globalThis.self={postMessage:x=>parentPort.postMessage(x)};import(workerData).then(()=>{parentPort.on("message",data=>self.onmessage({data}));parentPort.postMessage({ready:true});});',{eval:true,workerData:new URL('../src/collectible-worker.js',import.meta.url).href});
  try{const result=await new Promise((resolve,reject)=>{worker.on('error',reject);worker.on('message',data=>{if(data.ready)worker.postMessage(input);else resolve(data);});});assert.deepEqual(result,{type:'complete',result:expected});}
  finally{await worker.terminate();}
});
