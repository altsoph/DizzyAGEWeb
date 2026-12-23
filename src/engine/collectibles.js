import {C} from './abi.js';
import {DeclaredCollectibles} from './declared-collectibles.js';

export const COLLECTIBLE_BINDINGS=new Set(['ObjSet','ObjSetName','GameSet','PlayerSet','gs_fileopen','gs_fileclose']);
const clean=text=>String(text??'').replace(/\{[aAcCfFtT]:[^}]*\}/g,'').replace(/\s+/g,' ').trim();
const mapKey=map=>JSON.stringify([map.sourceName||'<map>',map.width,map.height,map.roomW,map.roomH,map.objects.length]);
const validIndex=(game,i)=>Number.isInteger(i)&&i>=0&&i<game.map.objects.length;

export class CollectibleTracker{
  constructor(game){this.game=game;this.links=[];this.counterGlobals=[];this.counterPickup=null;this.counterPickups=[];this.transitions=new Map();this.counterGoals=[];this.globalValues=new Map();this.revision=0;try{this.declared=new DeclaredCollectibles(game);}catch(error){this.manifestError=error.message;}this.restart();}
  constant(name,fallback){const v=this.game.env?.globals.get(name)?.value;return v?.t===1?v.v:fallback;}
  restart(){this.globalValues=new Map(this.counterGlobals.map(n=>[n,this.game.env.globals.get(n)?.value?.v]));this.maps=new Map();this.source=null;this.current=null;this.groups=[];this.byIndex=new Map();this.pending=[];this.reading=new Set();this.hold=false;this.recoverPending=false;this.dirty=true;this.error=this.manifestError??null;this.revision++;}
  fail(error){this.error=error.message;this.pending=[];}
  mapLoaded(){
    const map=this.game.map;if(!map.width)return;
    this.source=map.objects;this.key=mapKey(map);
    if(!this.maps.has(this.key))this.maps.set(this.key,{found:new Set(),learned:new Set()});
    this.current=this.maps.get(this.key);this.dirty=true;this.pending=[];this.revision++;
  }
  inventory(){
    const start=this.constant('G_INVENTORY',C.G_INVENTORY),count=this.constant('MAXINVENTORY',0),items=new Set();
    if(count<1||count>64)return items;
    for(let i=0;i<count;i++){const n=this.game.g[start+i];if(n===-1)break;if(validIndex(this.game,n))items.add(n);}
    return items;
  }
  context(vm){
    for(const f of [...(vm?.frames??[])].reverse()){
      if(/Pickup|Collect/i.test(f.fn.name))return 'pickup';
      if(/^(Action|Collide|Use)Object_/.test(f.fn.name))return f.fn.name;
    }
    return '';
  }
  before(name,args,vm){
    if(this.error)return null;
    const a=args.map(v=>v?.v),g=this.game;
    if(name==='ObjSet'){
      const b=g.map.objects[a[0]];if(!b)return null;
      if(a[1]===C.O_DISABLE&&b[C.O_DISABLE]===0&&a[2]!==0)return {kind:'removed',index:a[0],context:this.context(vm),vm};
      if([C.O_CLASS,C.O_TILE,7,8,9,10].includes(a[1])&&b[a[1]]!==a[2])this.dirty=true;
    }else if(name==='ObjSetName')this.dirty=true;
    else if(name==='GameSet'||name==='PlayerSet'){
      if(args[0]?.t!==1||args[1]?.t!==1)return null;
      if(name==='GameSet'){
        const start=this.constant('G_INVENTORY',C.G_INVENTORY),count=this.constant('MAXINVENTORY',0);
        if(count>0&&count<=64&&a[0]>=start&&a[0]<start+count)return {kind:'inventory',index:a[1]};
      }
      const old=name==='GameSet'?g.g[a[0]]:g.player.get(a[0]);
      const eligible=name==='GameSet'?a[0]>=this.constant('G_USER',64):a[0]===C.P_COINS||a[0]===this.constant('P_GEMS',-1)||a[0]>=this.constant('P_USER',64);
      if(eligible&&Number.isInteger(old)&&a[1]>old)return {kind:'counter',vm,context:this.context(vm)};
    }
    return null;
  }
  after(name,args,result,event){
    if(this.error)return;
    if(name==='gs_fileopen'&&result?.v&&/\.gam$/i.test(String(args[0]?.v))&&!args[1]?.v){
      // A manual save can rewind progress. Do not keep future collection history.
      this.maps=new Map();this.source=null;this.current=null;this.pending=[];this.reading.add(result.v.id);this.hold=true;this.recoverPending=true;this.dirty=true;this.revision++;
    }
    if(name==='gs_fileclose')this.reading.delete(args[0]?.v?.id);
    if(!event||this.reading.size||this.hold)return;
    if(event.kind==='inventory'&&validIndex(this.game,event.index))this.found(event.index,true);
    else if(this.pending.length<2048)this.pending.push(event);
  }
  found(index,learn=false){
    if(!validIndex(this.game,index))return;
    if(this.source!==this.game.map.objects)this.mapLoaded();
    if(!this.current)return;
    if(!this.current.found.has(index)){this.current.found.add(index);this.revision++;}
    if(learn&&!this.current.learned.has(index)){this.current.learned.add(index);this.dirty=true;}
  }
  flush(){
    if(this.error||!this.game.map.width)return;
    try{
      if(this.source!==this.game.map.objects)this.mapLoaded();
      let globalIncrease=false;
      for(const name of this.counterGlobals){const value=this.game.env.globals.get(name)?.value,old=this.globalValues.get(name);if(value?.t===1){if(Number.isInteger(old)&&value.v>old)globalIncrease=true;this.globalValues.set(name,value.v);}}
      if(!this.reading.size&&!this.hold){
        const removed=this.pending.filter(e=>e.kind==='removed');
        for(const event of removed){
          const counters=this.pending.filter(e=>e.kind==='counter'&&e.vm===event.vm);
          if(event.context==='pickup'||(counters.length&&removed.filter(e=>e.vm===event.vm).length===1)||(globalIncrease&&removed.length===1))this.found(event.index,true);
        }
        if(this.recoverPending)this.recoverCounterHistory();
      }
      this.pending=[];this.hold=false;
      for(const i of this.inventory())this.found(i,true);
      if(this.dirty)this.rebuild();
    }catch(error){this.fail(error);}
  }
  rebuild(){
    const g=this.game,groups=new Map(),item=this.constant('CLASS_ITEM',4),coin=this.constant('CLASS_COIN',5);this.byIndex=new Map();
    for(let i=0;i<g.map.objects.length;i++){
      const b=g.map.objects[i],name=clean(g.map.objectNames[i]),visual=JSON.stringify([b[C.O_TILE],...b.slice(7,11)]);
      // A verified counter pickup can have an optional name (often only on
      // hidden rewards). Keep identical coins together regardless of that name;
      // inventory items still need their names to distinguish different uses.
      const profile=this.profileFor(i),classId=profile?.classId??b[C.O_CLASS],counter=!!profile;
      const known=counter||classId===item||classId===coin,key=name&&!counter?'name:'+name.toUpperCase()+':'+classId:'sprite:'+visual+':'+classId;
      let group=groups.get(key);
      if(!group){group={key,label:profile?.label||name||'',profile,indices:[],known:false,learned:false,tile:b[C.O_TILE],crop:Array.from(b.slice(7,11))};groups.set(key,group);}
      if(!group.label&&name)group.label=name;
      group.indices.push(i);group.known||=known;group.learned||=this.current?.learned.has(i)??false;this.byIndex.set(i,group);
    }
    let unnamed=0;
    this.groups=[...groups.values()].map(group=>({...group,label:group.label||(g.map.objects[group.indices[0]][C.O_CLASS]===coin?(this.counterPickup?.label||'Collectibles'):`Unnamed ${group.known?'pickup':'object'} group #${++unnamed}`),suggested:(group.known&&group.indices.length>=10)||group.learned,confidence:group.known?'Pickup type':group.learned?'Observed pickup':'Unverified objects'}));
    this.groups.sort((a,b)=>Number(b.suggested)-Number(a.suggested)||Number(b.known)-Number(a.known)||b.indices.length-a.indices.length||a.label.localeCompare(b.label));
    this.groups.unshift(...(this.declared?.groups()??[]));
    this.dirty=false;this.revision++;
  }
  setAnalysis({links=[],counterGlobals=[],counterPickup=null,counterPickups=counterPickup?[counterPickup]:[],counterGoals=[]}={}){
    this.counterPickups=counterPickups;this.transitions=new Map();
    this.links=links.filter(l=>l.classId===undefined||counterPickups.some(p=>p.classId===l.classId));
    for(const l of this.links)if(l.classId!==undefined){const old=this.transitions.get(l.targetId);this.transitions.set(l.targetId,old===undefined||old===l.classId?l.classId:null);}
    this.counterGlobals=counterGlobals;this.counterPickup=counterPickup;this.counterGoals=counterGoals;this.globalValues=new Map(counterGlobals.map(n=>[n,this.game.env.globals.get(n)?.value?.v]));this.recoverPending=true;this.dirty=true;this.flush();this.revision++;
  }
  profileFor(index){
    const b=this.game.map.objects[index],id=b[C.O_ID],next=this.game.map.objectIds.get(id)===index?this.transitions.get(id):undefined;
    return this.counterPickups.find(p=>p.classId===(next??b[C.O_CLASS]));
  }
  recoverCounterHistory(){
    const g=this.game;if(!this.current)return;
    for(const profile of this.counterPickups){
    const indices=g.map.objects.map((b,i)=>this.profileFor(i)===profile?i:-1).filter(i=>i>=0);
    // Only a complete collection with its own standard +1 pickup counter
    // contract is eligible. Never equate arbitrary disabled objects with pickups.
    // Some games retain a stale MAXCOINS template value. A unique, explicit
    // coin-count gate on GameEnd is stronger evidence of the actual target.
    const total=profile.playerCounter===C.P_COINS?(this.counterGoals.length===1?this.counterGoals[0]:this.constant('MAXCOINS',0)):profile.total;
    if(!indices.length||total!==indices.length||profile.perItem!==1)continue;
    const counter=g.player.get(profile.playerCounter),disabled=indices.filter(i=>g.map.objects[i][C.O_DISABLE]&&g.map.objects[i][C.O_CLASS]===profile.classId);
    // If the full verified counter equals all disabled coins, none can still
    // be hidden. Reveal objects sometimes remain active after giving a reward.
    const candidates=counter===disabled.length?disabled:indices.filter(i=>{
      const b=g.map.objects[i];if(!b[C.O_DISABLE]||b[C.O_CLASS]!==profile.classId)return false;
      if(this.current.found.has(i))return true;
      return !this.links.some(l=>l.targetId===b[C.O_ID]&&(l.classId===undefined||b[C.O_CLASS]!==l.classId)&&g.map.objectIds.get(l.targetId)===i&&validIndex(g,g.map.objectIds.get(l.triggerId))&&!g.map.objects[g.map.objectIds.get(l.triggerId)][C.O_DISABLE]);
    });
    if(counter<=0||counter!==candidates.length)continue;
    for(const i of candidates)this.found(i,true);
    this.recoverPending=false;
    }
  }
  group(key){return this.groups.find(g=>g.key===key);}
  entries(key){
    const group=this.group(key);if(!group)return [];
    if(group.provider==='declared')return this.declared.entries(group);
    const g=this.game,inventory=this.inventory(),out=[];
    for(const index of group.indices){
      const b=g.map.objects[index],found=this.current?.found.has(index)||inventory.has(index),disabled=!!b[C.O_DISABLE];
      const pending=group.profile&&b[C.O_CLASS]!==group.profile.classId;
      const reveal=this.links.filter(l=>l.targetId===b[C.O_ID]&&(l.classId===undefined||b[C.O_CLASS]!==l.classId)&&g.map.objectIds.get(l.targetId)===index).map(l=>({...l,index:g.map.objectIds.get(l.triggerId)})).filter(l=>validIndex(g,l.index)&&!g.map.objects[l.index][C.O_DISABLE]);
      const state=inventory.has(index)?'carried':found?'found':!disabled&&!pending?'available':reveal.length?'hidden':'unknown';
      // Multiple triggers can be alternatives. Do not promise accessibility.
      const targets=state==='hidden'?reveal.map(l=>({b:g.map.objects[l.index],interaction:true,conditional:l.conditional})): [{b,interaction:false,conditional:false}];
      for(const target of targets){
        const box=target.b,x=box[C.O_X],y=box[C.O_Y],w=box[C.O_W],h=box[C.O_H];
        const roomX=Math.floor((x+w/2)/g.map.roomW),roomY=Math.floor((y+h/2)/g.map.roomH);
        if(roomX<0||roomY<0||roomX>=g.map.width||roomY>=g.map.height)continue;
        out.push({index,state,found:Boolean(found),roomX,roomY,x,y,w,h,interaction:target.interaction,conditional:target.conditional,confidence:group.confidence});
      }
    }
    return out;
  }
  summary(key){
    const group=this.group(key),entries=new Map(this.entries(key).map(e=>[e.index,e]));
    const counts={total:group?.indices.length??0,found:0,carried:0,available:0,hidden:0,unknown:0};
    for(const i of group?.indices??[]){const entry=entries.get(i);if(!entry){if(this.current?.found.has(i))counts.found++;else counts.unknown++;continue;}if(entry.found)counts.found++;if(entry.state!=='found')counts[entry.state]++;}
    return counts;
  }
  targets(key,discovery,reveal=false){return this.entries(key).filter(e=>!e.found&&(reveal||discovery?.has(e.roomX,e.roomY,this.game.map.width)));}
  capture(){return {version:1,maps:[...this.maps].map(([key,data])=>[key,{found:[...data.found],learned:[...data.learned]}])};}
  restore(saved){
    this.restart();
    if(saved?.version===1&&Array.isArray(saved.maps))for(const [key,data] of saved.maps){if(typeof key==='string'&&data)this.maps.set(key,{found:new Set((data.found??[]).filter(Number.isInteger)),learned:new Set((data.learned??[]).filter(Number.isInteger))});}
    this.mapLoaded();this.recoverPending=true;this.reading=new Set([...this.game.vfs.handles.values()].filter(h=>!h.mode&&/\.gam$/i.test(h.name)).map(h=>h.id));this.flush();
  }
}
