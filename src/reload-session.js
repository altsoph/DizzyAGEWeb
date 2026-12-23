import {SessionStore} from './session-store.js';
import {captureSession} from './engine/session.js';

const preference='dizzyage-player.remember-session';
export class ReloadSession{
  constructor(getContext,{capture=captureSession,now=()=>performance.now()}={}){
    this.getContext=getContext;this.store=new SessionStore();this.owner=null;this.ready=false;this.sequence=0;this.generation=0;
    this.capture=capture;this.now=now;this.captureCost=0;this.slowCheckpoint=false;this.pending=null;this.lastAutoFrame=null;
    this.checkbox=document.getElementById('remember-session');this.status=document.getElementById('session-status');
    try{this.checkbox.checked=localStorage.getItem(preference)!=='false';}catch{this.checkbox.checked=true;}
    this.checkbox.onchange=()=>this.setRemember();
    this.timer=setInterval(()=>this.checkpoint({automatic:true}),5000);
    window.addEventListener('pagehide',()=>this.checkpoint({force:true}));
    document.addEventListener('visibilitychange',()=>{if(document.hidden)this.checkpoint({force:true});});
  }
  get enabled(){return this.checkbox.checked;}
  say(text){this.status.textContent=text;}
  failure(error){this.saveError=error.message;this.say('Reload recovery unavailable');this.status.title=error.message;}
  activityChanged(){
    if(this.enabled&&this.ready&&this.slowCheckpoint&&!this.saveError){
      this.say(this.getContext().active?'Saves when paused':this.pending?'Saving for reload…':'Saved for reload');
      this.status.title='This game has a large state. Click outside the game to pause and save a reload checkpoint. Leaving the page also saves. This avoids interrupting gameplay.';
    }
  }
  async read(){
    if(!this.enabled)return null;
    try{return await this.store.read();}catch(error){this.failure(error);return null;}
  }
  record(context=this.getContext()){
    const start=this.now(),state=this.capture(context.game),elapsed=this.now()-start;
    if(context.game===this.owner){this.captureCost=Math.max(this.captureCost,elapsed);this.slowCheckpoint=this.captureCost>=40;}
    return {savedAt:Date.now(),state,ui:{last:context.last,muted:context.muted,volume:context.volume,overview:context.overview?.capture(),hints:context.hints?.capture(),journal:context.journal?.capture(),
      musicWasPaused:context.active?context.game.audio.paused:context.musicWasPaused,audioOutput:context.game.audio.diagnostics?.(),
      mapOpen:!document.getElementById('map-panel').hidden,mapZoom:document.getElementById('map-zoom').value}};
  }
  async adopt(game,label,existing=null){
    const generation=++this.generation;this.owner=game;this.ready=false;
    this.captureCost=existing?.checkpointCost??0;this.slowCheckpoint=this.captureCost>=40;this.pending=null;this.lastAutoFrame=null;this.saveError=null;
    this.package=existing??{id:crypto.randomUUID(),label,storageKey:this.getContext().storageKey,entries:game.vfs.entries,writable:game.vfs.writable,modified:game.vfs.modified,configPath:game.vfs.configPath};
    if(!this.enabled){this.say('Reload recovery off');return;}
    try{
      if(!existing){const context=this.getContext(),record=this.record(context);this.package.checkpointCost=this.captureCost;await this.store.replace(this.package,record);}
      else{
        // Old remembered packages lack a timing measurement. Measure once while
        // loading is still paused, never discover a large state mid-jump.
        if(existing.checkpointCost===undefined)this.record(this.getContext());
        await this.store.open();
      }
      if(generation!==this.generation||!this.enabled)return;
      this.ready=true;this.lastAutoFrame=game.frame+':'+game.outerFrame;this.say(existing?'Session restored':'Saved for reload');
    }catch(error){if(generation===this.generation)this.failure(error);}
  }
  checkpoint({automatic=false,force=false}={}){
    const context=this.getContext();
    if(!this.enabled||!this.ready||!context.game||context.game!==this.owner||context.loading||context.fault)return Promise.resolve(false);
    // Full GS graphs must be captured atomically to preserve references and
    // latent continuations. Expensive graphs are captured only while paused;
    // splitting them across live frames would produce an inconsistent save.
    if(this.slowCheckpoint&&context.active&&!force){this.activityChanged();return Promise.resolve(false);}
    if(this.pending)return this.pending;
    const frame=context.game.frame+':'+context.game.outerFrame;
    if(automatic&&this.lastAutoFrame===frame)return Promise.resolve(false);
    const owner=this.owner,id=this.package.id,sequence=++this.sequence;
    try{
      const record=this.record(context);
      const pending=this.store.save(id,record).then(saved=>{
        if(saved&&this.owner===owner&&this.enabled&&sequence===this.sequence){this.saveError=null;this.lastAutoFrame=frame;this.say('Saved for reload');this.status.title='Last checkpoint: '+new Date(record.savedAt).toLocaleTimeString();if(this.slowCheckpoint&&this.getContext().active)this.activityChanged();}
        if(!saved&&this.owner===owner&&this.enabled){this.ready=false;this.say('Another tab replaced this session');}
        return saved;
      }).catch(error=>{if(this.owner===owner)this.failure(error);return false;}).finally(()=>{if(this.pending===pending)this.pending=null;});
      this.pending=pending;return pending;
    }catch(error){this.failure(error);return Promise.resolve(false);}
  }
  async setRemember(){
    try{localStorage.setItem(preference,String(this.enabled));}catch{}
    if(!this.enabled){
      const generation=++this.generation;this.ready=false;
      try{await this.store.clear();if(generation===this.generation)this.say('Reload recovery off');}catch(error){this.failure(error);}
    }else{
      const context=this.getContext();
      if(context.game&&!context.loading)await this.adopt(context.game,this.package?.label??context.game.title);
      else this.say('Next game will be remembered');
    }
  }
  async forget(){
    const previous={owner:this.owner,ready:this.ready,package:this.package};
    ++this.generation;++this.sequence;this.ready=false;this.owner=null;
    // Let any queued checkpoint finish, then remove its package identity too.
    // Late pagehide/autosave calls cannot recreate a cleared session.
    try{
      await this.pending;
      await this.store.clear();
      this.package=null;this.pending=null;this.lastAutoFrame=null;this.saveError=null;
      this.say(this.enabled?'Next game will be remembered':'Reload recovery off');
    }catch(error){
      Object.assign(this,previous);this.failure(error);throw error;
    }
  }
}
