import {C} from './engine/abi.js';
import {collectibleAnalysisInput,collectibleAnalysisSteps} from './engine/collectible-analysis.js';
import {gameText} from './game-text.js';
import {roomLabel} from './room-coordinates.js';
import {createPlayerWorker} from './worker-factory.js';

export class CollectibleView{
  constructor(overview,onChange=()=>{}){
    const $=id=>document.getElementById(id);this.overview=overview;this.onChange=onChange;
    this.panel=$('collectible-panel');this.enabled=$('hint-enabled');this.select=$('hint-collection');this.mode=$('hint-mode');
    this.reveal=$('hint-unexplored');this.all=$('hint-all-groups');this.status=$('hint-status');this.nudge=$('hint-nudge');this.rooms=$('hint-rooms');
    this.overlay=$('hint-overlay');this.context=this.overlay.getContext('2d');this.preview=$('hint-preview');this.previewContext=this.preview.getContext('2d');
    for(const input of [this.enabled,this.select,this.mode,this.reveal,this.all])input.addEventListener('change',()=>{if(input===this.select)this.selection=input.value;this.update(true);this.onChange();});
    this.panel.addEventListener('tabchange',()=>this.update(true));this.generation=0;this.attach(null);
  }
  attach(game,saved={}){
    this.worker?.terminate();this.worker=null;this.generation++;this.game=game;this.lastTime=-Infinity;this.catalog='';this.lastPreview='';
    this.enabled.checked=saved?.enabled===true;this.reveal.checked=saved?.reveal===true;this.all.checked=saved?.all===true;
    this.mode.value=['nudge','room','spot'].includes(saved?.mode)?saved.mode:'nudge';this.selection=saved?.selection??'';
    this.analysis='';this.overlay.hidden=true;this.targets=[];
    for(const input of [this.enabled,this.select,this.mode,this.reveal,this.all])input.disabled=!game;
    this.overview.setCollectibleHints([]);this.update(true);if(game){try{this.analyze();}catch(error){this.failure(error);}}
  }
  capture(){return {enabled:this.enabled.checked,reveal:this.reveal.checked,all:this.all.checked,mode:this.mode.value,selection:this.selection,open:!this.panel.hidden};}
  relocalize(){
    if(!this.game)return;this.worker?.terminate();this.worker=null;this.generation++;this.catalog='';this.lastPreview='';
    try{this.analyze();}catch(error){this.failure(error);}this.update(true);
  }
  analyze(){
    const generation=this.generation,input=collectibleAnalysisInput(this.game);this.analysis='Reading hidden-item actions...';
    const done=result=>{if(generation!==this.generation)return;this.game.collectibles.setAnalysis(result);this.analysis='';this.update(true);};
    const failed=error=>{if(generation===this.generation)this.failure(error);};
    const fallback=async()=>{
      const steps=collectibleAnalysisSteps(input);let step,i=0;
      // Bounded, cancellable fallback if a browser cannot start a worker.
      while(!(step=steps.next()).done){
        if(generation!==this.generation)return;
        if(++i%8===0)await new Promise(resolve=>setTimeout(resolve,0));
      }
      done(step.value);
    };
    try{
      const worker=createPlayerWorker('collectibles');this.worker=worker;
      worker.onmessage=event=>{if(generation!==this.generation)return;worker.terminate();this.worker=null;if(event.data.type==='complete')done(event.data.result);else fallback().catch(failed);};
      worker.onerror=event=>{event.preventDefault();worker.terminate();if(generation!==this.generation)return;this.worker=null;fallback().catch(failed);};
      worker.postMessage(input);
    }catch{fallback().catch(failed);}
  }
  failure(error){this.analysis='Hidden-action analysis unavailable: '+error.message;this.update(true);}
  update(force=false){
    try{
      if(!this.game){this.status.textContent='Load a game to find collectible groups.';this.select.replaceChildren();this.nudge.textContent='';this.rooms.replaceChildren();return;}
      this.drawSpots();
      const now=performance.now();if(!force&&now-this.lastTime<200)return;this.lastTime=now;
      const tracker=this.game.collectibles;if(tracker.error){this.status.textContent='Collectible hints unavailable: '+tracker.error;this.overlay.hidden=true;this.overview.setCollectibleHints([]);return;}
      const groups=tracker.groups.filter(g=>this.all.checked||g.suggested);
      const catalog=JSON.stringify([this.game.localization.language,groups.map(g=>[g.key,g.label,g.indices.length,g.confidence])]);
      if(catalog!==this.catalog){
        this.catalog=catalog;this.select.replaceChildren();
        for(const group of groups){const option=document.createElement('option');option.value=group.key;option.textContent=gameText(this.game,group.label)+' / '+group.indices.length+' detected'+(group.known?'':group.learned?' / learned':' / unverified');this.select.append(option);}
      }
      if(!groups.some(g=>g.key===this.selection))this.selection=groups[0]?.key??'';
      this.select.value=this.selection;this.select.disabled=!groups.length;
      const group=tracker.group(this.selection);
      if(!group){
        this.status.textContent=tracker.source?'No collection suggested yet. Collect an item, or enable Show all object groups to choose manually.':'Waiting for the game map...';
        this.previewContext.clearRect(0,0,32,32);this.nudge.textContent='';this.rooms.replaceChildren();this.targets=[];this.overview.setCollectibleHints([]);this.drawSpots();return;
      }
      this.drawPreview(group);
      const counts=tracker.summary(group.key);
      this.status.textContent=group.confidence+' / '+counts.total+' detected / '+counts.found+' found / '+counts.carried+' carried / '+counts.available+' available / '+counts.hidden+' hidden / '+counts.unknown+' uncertain'+(this.analysis?' / '+this.analysis:'');
      this.targets=this.enabled.checked?tracker.targets(group.key,this.overview.discovery,this.reveal.checked):[];
      const current=this.targets.filter(t=>t.roomX===this.game.g[C.G_ROOMX]&&t.roomY===this.game.g[C.G_ROOMY]),known=new Set(current.filter(t=>t.state!=='unknown').map(t=>t.locationKey??t.index)),unknown=new Set(current.filter(t=>t.state==='unknown').map(t=>t.locationKey??t.index));
      this.nudge.textContent=!this.enabled.checked?'Enable hints when you want help.':known.size?known.size+' place'+(known.size===1?'':'s')+' to check in this room.'+(current.some(t=>t.interaction)?' Examine the scenery; a reveal action may have conditions.':''):unknown.size?'There are possible locations here, but their collection state is unknown.':'No known remaining locations in this room.';
      this.rooms.replaceChildren();const buckets=new Map();
      for(const target of this.targets){const key=target.roomX+','+target.roomY;if(!buckets.has(key))buckets.set(key,{x:target.roomX,y:target.roomY,items:new Set(),notes:new Set(),uncertain:false});const room=buckets.get(key);room.items.add(target.locationKey??target.index);if(target.note)room.notes.add(target.note);room.uncertain||=target.state==='unknown'||target.conditional||target.confidence==='Unverified objects';}
      if(this.mode.value!=='nudge'&&this.enabled.checked){
        for(const room of buckets.values()){
          const li=document.createElement('li'),name=gameText(this.game,this.game.map.roomNames[room.y*this.game.map.width+room.x]).replace(/\{[aAcCfFtT]:[^}]*\}/g,'');
          li.textContent=roomLabel(room.x,room.y,this.overview.coordinates?.value)+(name?' / '+name:'')+' / '+room.items.size+' location'+(room.items.size===1?'':'s')+(room.uncertain?' (possible / uncertain)':'')+(room.notes.size?' — '+[...room.notes].join(' '):'');this.rooms.append(li);
        }
        if(!buckets.size){const li=document.createElement('li');li.textContent=this.reveal.checked?'No remaining locations identified on this map.':'No remaining locations identified in explored rooms.';this.rooms.append(li);}
      }
      this.overview.setCollectibleHints(this.enabled.checked&&this.mode.value!=='nudge'?[...buckets.values()].map(r=>({x:r.x,y:r.y,count:r.items.size,uncertain:r.uncertain})):[]);
      this.drawSpots();
    }catch(error){this.status.textContent='Collectible hints unavailable: '+error.message;this.overlay.hidden=true;this.overview.setCollectibleHints([]);}
  }
  drawPreview(group){
    const key=group.key+':'+group.label+':'+this.game.paint.tiles.length;if(key===this.lastPreview)return;this.lastPreview=key;
    const ctx=this.previewContext;ctx.clearRect(0,0,32,32);const tile=this.game.paint.tileIds.get(group.tile);if(!tile)return;
    const [x,y,x2,y2]=group.crop,w=Math.min(128,x2-x),h=Math.min(128,y2-y);if(w<=0||h<=0)return;
    const data=new Uint8ClampedArray(w*h*4);
    for(let yy=0;yy<h;yy++)for(let xx=0;xx<w;xx++)if(x+xx>=0&&y+yy>=0&&x+xx<tile.width&&y+yy<tile.height){const p=((y+yy)*tile.width+x+xx)*4;data.set(tile.pixels.subarray(p,p+4),(yy*w+xx)*4);}
    const source=document.createElement('canvas');source.width=w;source.height=h;source.getContext('2d').putImageData(new ImageData(data,w,h),0,0);
    const scale=Math.min(30/w,30/h);ctx.imageSmoothingEnabled=false;ctx.drawImage(source,(32-w*scale)/2,(32-h*scale)/2,w*scale,h*scale);
    this.preview.setAttribute('aria-label',gameText(this.game,group.label)+' appearance');
  }
  drawSpots(){
    if(this.game&&(this.overlay.width!==this.game.paint.width||this.overlay.height!==this.game.paint.height)){this.overlay.width=this.game.paint.width;this.overlay.height=this.game.paint.height;}
    const hidden=!this.game||!this.enabled.checked||this.mode.value!=='spot';
    if(hidden&&this.overlay.hidden)return;
    const ctx=this.context;ctx.clearRect(0,0,this.overlay.width,this.overlay.height);this.overlay.hidden=hidden;if(hidden)return;
    const game=this.game,g=game.g,rx=g[C.G_ROOMX],ry=g[C.G_ROOMY],vx=game.paint.originX+g[C.G_VIEWX],vy=game.paint.originY+g[C.G_VIEWY];
    const [offsetX,offsetY]=game.viewOffset();
    ctx.save();ctx.beginPath();ctx.rect(vx,vy,game.map.roomW,game.map.roomH);ctx.clip();ctx.lineWidth=1;
    const flip=game.viewFlip?.()??0;
    if(flip){ctx.translate(flip&1?2*vx+game.map.roomW:0,flip&2?2*vy+game.map.roomH:0);ctx.scale(flip&1?-1:1,flip&2?-1:1);}
    const spots=new Map();
    for(const target of this.targets??[]){
      const key=target.locationKey??target,previous=spots.get(key);
      // Several future rewards can share one position. Prefer a pickup which
      // is present now over the conditional outline for a later reward.
      if(!previous||(previous.interaction&&!target.interaction))spots.set(key,target);
    }
    for(const target of spots.values()){
      if(target.state==='unknown')continue;
      const x=vx+offsetX+g[C.G_SHAKEX]+target.x-rx*game.map.roomW,y=vy+offsetY+g[C.G_SHAKEY]+target.y-ry*game.map.roomH;
      if(x+target.w<=vx||y+target.h<=vy||x>=vx+game.map.roomW||y>=vy+game.map.roomH)continue;
      ctx.strokeStyle=target.interaction?'#ffe286':'#8affd0';ctx.setLineDash(target.interaction?[3,2]:[]);ctx.strokeRect(x-2.5,y-2.5,Math.max(5,target.w)+5,Math.max(5,target.h)+5);
    }
    ctx.restore();
  }
}
