import test from 'node:test';
import assert from 'node:assert/strict';
import {overviewLayout,fittingOverviewLayout,renderOverview,overviewPosition} from '../src/engine/overview.js';
import {OverviewView} from '../src/overview-view.js';
import {mapPoint} from '../src/navigation-assist.js';
import {C} from '../src/engine/abi.js';

const pirate={columns:43,rows:44,roomWidth:240,roomHeight:136};

test('half and three-quarter size retain area averaging at their original-pixel scales',()=>{
  const pixels=new Uint8ClampedArray(4*4*4);
  for(let y=0;y<4;y++)for(let x=0;x<4;x++)pixels.set([x*50,y*50,0,255],(y*4+x)*4);
  const b=new Int32Array(48);b[3]=b[4]=b[9]=b[10]=4;b[5]=1;b[C.B_COLOR]=-1;b[19]=1;
  const snapshot={columns:1,rows:1,roomWidth:4,roomHeight:4,frame:0,background:0,resolution:'half',brushes:[b],objects:[],tiles:[{id:1,width:4,height:4,frameWidth:4,frames:1,pixels}]};
  const before=structuredClone(snapshot),result=renderOverview(snapshot);
  assert.equal(result.width,2);assert.equal(result.height,2);
  assert.deepEqual([...result.pixels],[25,25,0,255,125,25,0,255,25,125,0,255,125,125,0,255]);
  const larger=renderOverview({...snapshot,resolution:'three-quarter'});
  assert.deepEqual([larger.width,larger.height],[3,3]);
  assert.deepEqual([...larger.pixels],[0,50,125].flatMap(y=>[0,50,125].flatMap(x=>[x,y,0,255])));
  assert.deepEqual(snapshot,before);
});

test('oversized native maps select the largest supported smaller resolution',()=>{
  assert.throws(()=>overviewLayout({...pirate,resolution:'native'}),{code:'OVERVIEW_RESOLUTION_LIMIT'});
  const fitted=fittingOverviewLayout({...pirate,resolution:'native'});
  assert.equal(fitted.requestedResolution,'native');assert.equal(fitted.resolution,'three-quarter');
  assert.deepEqual([fitted.width,fitted.height,fitted.cellWidth,fitted.cellHeight],[7740,4488,180,102]);
  assert.equal(fittingOverviewLayout({...pirate,resolution:'quarter'}).resolution,'quarter','never increase a chosen scale');
  assert.equal(fittingOverviewLayout({...pirate,rows:10,resolution:'native'}).resolution,'native');
  assert.equal(fittingOverviewLayout({columns:80,rows:40,roomWidth:320,roomHeight:200,resolution:'native'}).resolution,'quarter');
  assert.equal(fittingOverviewLayout({columns:100,rows:100,roomWidth:256,roomHeight:256,resolution:'half'}).resolution,'overview');
  assert.equal(fittingOverviewLayout({columns:80,rows:1,roomWidth:256,roomHeight:192,resolution:'native'}).resolution,'three-quarter','side length limit also triggers fallback');
});

test('bitmap budget permits 36 million pixels but still rejects larger allocations',()=>{
  const edge={columns:100,rows:40,roomWidth:90,roomHeight:100,resolution:'native'};
  const layout=overviewLayout(edge);assert.equal(layout.width*layout.height,36e6);
  assert.throws(()=>overviewLayout({...edge,roomHeight:101}),{code:'OVERVIEW_RESOLUTION_LIMIT'});
});

test('invalid maps and unknown resolutions stay errors, independent of automatic reduction',()=>{
  assert.throws(()=>fittingOverviewLayout({...pirate,columns:0}),/No loaded map/);
  assert.throws(()=>fittingOverviewLayout({...pirate,resolution:'typo'}),/Unknown map resolution/);
  assert.throws(()=>fittingOverviewLayout({...pirate,columns:101,rows:100,resolution:'native'}),/too many room slots/);
});

test('fractional-size room marker and cursor use original world coordinates',()=>{
  const x=7*240+80,y=2*136+64;
  for(const [resolution,scale] of [['half',0.5],['three-quarter',0.75]]){
  const layout=overviewLayout({...pirate,resolution});
  const marker=overviewPosition(layout,7,2,x,y);
  assert.deepEqual([marker.playerX,marker.playerY],[x*scale,y*scale]);
  const rect={left:10,top:20,width:layout.width,height:layout.height};
  assert.deepEqual(mapPoint(layout,rect,10+x*scale,20+y*scale),{x,y});
  assert.equal(OverviewView.prototype.resolution.call({zoom:{value:resolution}}),resolution);
  }
  assert.equal(OverviewView.prototype.resolution.call({zoom:{value:'2'}}),'overview','CSS enlargement remains separate');
});

test('view updates the selector before starting one worker and retains the reduction notice',()=>{
  const oldWorker=globalThis.Worker,oldPrograms=globalThis.__DIZZY_WORKERS__,workers=[];
  try{
    globalThis.__DIZZY_WORKERS__={overview:'test'};
    globalThis.Worker=class{constructor(){workers.push(this);}postMessage(snapshot){this.snapshot=snapshot;}terminate(){this.terminated=true;}};
    const game={map:{width:43,height:44,roomW:240,roomH:136,brushes:[],objects:[],roomNames:[]},paint:{tiles:[]},g:new Int32Array(64),frame:0};
    const before=structuredClone(game),view=Object.create(OverviewView.prototype);
    Object.assign(view,{game,zoom:{value:'native'},canvas:{},scroll:{},save:{},refresh:{},status:{},location:{},hover:{},base:{},discovery:{rooms:new Set([7]),revision:1},showAll:{checked:false},baseContext:{putImageData(){}},resize(){},drawMarker(){}});
    view.generate();assert.equal(view.zoom.value,'three-quarter');assert.equal(view.requestedResolution,'three-quarter');assert.equal(workers.length,1);
    assert.equal(workers[0].snapshot.resolution,'three-quarter');assert.match(view.resolutionNote,/100%.*75%/);
    workers[0].onmessage({data:{type:'progress',done:1,total:2}});assert.match(view.status.textContent,/100%.*75%.*Generating map/);
    // Completion rendering is exercised separately in the real browser; this
    // test verifies selector/worker state without allocating a large bitmap.
    view.updateVisibility=()=>{view.status.textContent=view.resolutionNote;};
    workers[0].onmessage({data:{type:'complete',result:{...overviewLayout({...pirate,resolution:'three-quarter'}),pixels:new Uint8ClampedArray()}}});
    assert.equal(view.canvas.hidden,false);assert.equal(view.zoom.disabled,false);assert.equal(view.worker,null);
    assert.equal(view.result.resolution,'three-quarter');assert.match(view.status.textContent,/100%.*75%/);
    assert.deepEqual([...view.discovery.rooms],[7]);assert.deepEqual(game,before,'preflight does not alter game state or exploration');
  }finally{if(oldWorker===undefined)delete globalThis.Worker;else globalThis.Worker=oldWorker;if(oldPrograms===undefined)delete globalThis.__DIZZY_WORKERS__;else globalThis.__DIZZY_WORKERS__=oldPrograms;}
});
