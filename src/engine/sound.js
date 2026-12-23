import {assetName,bytesToString} from './assets.js';
import {YMAudioRenderer} from './ym-audio.js';
import {TrackerAudio,isTracker} from './tracker-audio.js';
import {audioCandidate,audioExtension,supportedAudio} from './audio-formats.js';
import {gameConfig} from './config.js';
const f=Math.fround,clamp=v=>Math.max(0,Math.min(100,v));
// DirectSound's integer hundredths-of-dB conversion before Web Audio gain.
const gain=v=>v<=0?0:v>=100?1:10**(Math.trunc(-100*(20*Math.log10(100/v)))/2000);
export class AudioEngine{
  constructor(vfs,context=null,{schedule=(fn,ms)=>globalThis.setInterval(fn,ms),cancel=id=>globalThis.clearInterval(id)}={}){this.vfs=vfs;this.context=context;this.enabled=!!context;this._fx=100;this._music=100;this.onLoop=()=>{};this.decoded=new Map();this.samples=new Map();this.songs=new Map();this.voices=Array(16).fill(null);this.current=null;this.next=null;this.fadeIn=0;this.fadeOut=0;this.musicVol=0;this.start=0;this.paused=false;this.master=context?.createGain();if(this.master)this.master.connect(context.destination);
    // Explicit package capability. Existing games keep their native outer-frame
    // fade/loop semantics; opt-in games use the AudioContext clock independently.
    this.independentClock=/^\s*audio_clock\s*=\s*independent\s*$/im.test(bytesToString(vfs.get('data/dizzy.inf')??new Uint8Array()));
    this.schedule=schedule;this.cancel=cancel;this.clockTimer=null;this.clockTime=context?.currentTime??0;this.pendingLoops=0;this.clockError=null;this.disposed=false;this.tracker=new TrackerAudio(context);
    this.warnings=new Map();this.onWarning=()=>{};
    const config=gameConfig(vfs);this.enabled&&=config.audioEnabled;this.fxVolume=config.fxVolume;this.musicVolume=config.musicVolume;
    this.contextState=()=>{this.clockTime=this.context?.currentTime??0;if(this.context?.state==='closed')this.stopClock();};
    if(this.independentClock)context?.addEventListener?.('statechange',this.contextState);
  }
  startClock(){
    if(!this.independentClock||!this.enabled||this.disposed||this.clockTimer!==null||this.context.state==='closed')return;
    this.clockTime=this.context.currentTime;this.clockTimer=this.schedule(()=>this.pumpClock(),16);
  }
  stopClock(){if(this.clockTimer!==null){this.cancel(this.clockTimer);this.clockTimer=null;}}
  pumpClock(){
    const now=this.context.currentTime,dt=Math.max(0,now-this.clockTime);this.clockTime=now;
    if(this.context.state==='closed'||this.disposed){this.stopClock();return;}
    if(this.context.state==='suspended'||this.context.state==='interrupted'||this.paused)return;
    try{this.advance(f(dt),true);}catch(error){this.clockError=error;this.stopClock();}
  }
  dispose(){this.disposed=true;this.stopClock();this.pendingLoops=0;this.context?.removeEventListener?.('statechange',this.contextState);this.sampleStopAll();this.musicStop();}
  warn(code,path,message){const key=code+':'+path;if(this.warnings.has(key)||this.warnings.size>=100)return;this.warnings.set(key,{code,path,message});this.onWarning();}
  checkFormat(entry,loadingFolder=false){
    if(audioCandidate(entry.name,{loadingFolder})&&!supportedAudio(entry.name))this.warn('unsupported-format',entry.name,`Unsupported audio format ${audioExtension(entry.name)||'(no extension)'}: ${entry.name}`);
  }
  async prepare(progress=()=>{}){
    if(!this.enabled)return;
    // DizSound::SampleLoadFile/MusicLoadFile validate the numeric asset name
    // before decoding. In particular, macOS ._ sidecars are not audio files.
    for(const entry of this.vfs.entries)this.checkFormat(entry);
    const entries=this.vfs.entries.filter(e=>supportedAudio(e.name)&&assetName(e.name));
    const ym=new YMAudioRenderer();
    try{for(let i=0;i<entries.length;i++){
      const e=entries[i];let buffer,loopStart=0,tracker;
      try{
        if(isTracker(e.name)){({buffer,loopStart,tracker}=await this.tracker.prepare(e.data));}
        else if(['ym','stc'].includes(audioExtension(e.name))){const rendered=await ym.render(e.data,audioExtension(e.name));buffer=this.context.createBuffer(1,rendered.samples.length,rendered.rate);buffer.getChannelData(0).set(rendered.samples);loopStart=rendered.loopStart;}
        else buffer=await this.context.decodeAudioData(e.data.slice().buffer);
      }catch(error){throw Error(`Cannot decode audio ${e.name}: ${error.message}`,{cause:error});}
      this.decoded.set(e.name,{buffer,loopStart,...(tracker?{tracker}:{} )});progress(i+1,entries.length);
      await new Promise(resolve=>setTimeout(resolve,0));
    }}finally{ym.dispose();this.tracker.finishPrepare();}
  }
  load(path,group,map){if(!this.enabled)return 0;for(const e of this.vfs.list(path)){this.checkFormat(e,true);const meta=assetName(e.name),decoded=this.decoded.get(e.name);if(meta&&decoded&&!map.has(meta.id))map.set(meta.id,{...meta,...decoded,group,path:e.name});}return 1;}
  loadSamples(path,group=0){return this.load(path,group,this.samples);}loadMusic(path,group=0){return this.load(path,group,this.songs);}
  unloadSamples(group){for(const [id,p]of this.samples)if(p.group===group){this.sampleStopAll(id);this.samples.delete(id);}}
  unloadMusic(group){for(const [id,p]of this.songs)if(p.group===group){if(this.current?.proto===p)this.musicStop();if(this.next===p)this.next=null;this.songs.delete(id);}}
  makeVoice(proto,loop,offset,volume,music=false){
    const node=this.context.createGain(),voice={node,proto,offset,started:this.context.currentTime,loop,ended:false};
    let source;
    if(proto.tracker)source=this.tracker.source(proto,loop,offset,time=>{voice.started=time;},error=>{this.clockError=error;});
    else{source=this.context.createBufferSource();source.buffer=proto.buffer;source.loop=!!loop;if(music)source.loopStart=proto.loopStart;}
    source.connect(node);node.connect(this.master);node.gain.value=gain(volume);if(!proto.tracker)source.start(0,offset);
    voice.source=source;return voice;
  }
  samplePlay(id,loop=0){const proto=this.samples.get(id);if(!proto){if(this.enabled&&id>=0)this.warn('missing-sample',String(id),`Sound effect ${id} was requested but is not loaded.`);return -1;}let count=0,free=-1;for(let i=0;i<16;i++){if(this.samplePlaying(i)===id)count++;if(!this.voices[i])free=i;}if(free<0||count>=proto.frames)return -1;const v=this.makeVoice(proto,loop,0,this.fxVolume);v.source.onended=()=>{v.ended=true;};this.voices[free]=v;return free;}
  samplePlaying(i){const v=this.voices[i];if(!v)return -1;if(v.ended||!v.loop&&this.context.currentTime-v.started>=v.proto.buffer.duration){this.sampleStop(i);return -1;}return v.proto.id;}
  sampleStop(i){const v=this.voices[i];if(v){v.source.stop();v.source.disconnect();v.node.disconnect();this.voices[i]=null;}}
  sampleStopAll(id=-1){for(let i=0;i<16;i++)if(id===-1||this.voices[i]?.proto.id===id)this.sampleStop(i);}
  get fxVolume(){return this._fx;}set fxVolume(v){this._fx=clamp(v);for(const voice of this.voices)if(voice)voice.node.gain.value=gain(this._fx);}
  get musicVolume(){return this._music;}set musicVolume(v){this._music=clamp(v);this.setMusicGain();}
  setMusicGain(){if(this.current)this.current.node.gain.value=gain(Math.trunc(f(this.musicVol*this._music)));}
  musicFade(out,into){this.fadeOut=out;this.fadeIn=into;}
  musicPlay(id,start=0){const next=this.songs.get(id)??null;if(!next&&this.enabled&&id>=0)this.warn('missing-music',String(id),`Music track ${id} was requested but is not loaded.`);if(next!==this.next)this.pendingLoops=0;this.next=next;this.start=Math.max(0,start);if(!this.fadeOut&&this.next!==this.current?.proto)this.musicVol=0;this.startClock();return 0;}
  musicPlaying(){return this.next?.id??-1;}
  position(){if(!this.current)return 0;const v=this.current;return (v.offset+(this.paused?0:this.context.currentTime-v.started))%v.proto.buffer.duration;}
  musicPosition(){if(!this.next)return -1;if(this.current?.proto!==this.next)return this.start;const samples=Math.trunc(this.position()*this.current.proto.buffer.sampleRate);return Math.trunc(f(f(samples/this.current.proto.buffer.sampleRate)*1000));}
  musicStop(){this.pendingLoops=0;if(!this.current)return;this.current.source.stop();this.current.source.disconnect();this.current.node.disconnect();this.current=null;this.paused=false;}
  musicPause(pause){if(this.independentClock){this.clockTime=this.context?.currentTime??0;if(!this.current){this.paused=!!pause;return;}}if(!this.current||!!pause===this.paused)return;if(pause){this.current.offset=this.position();this.current.source.stop();this.current.source.disconnect();this.paused=true;}else{const old=this.current;old.node.disconnect();this.current=this.makeVoice(old.proto,true,old.offset,Math.trunc(this.musicVol*this.musicVolume),true);this.paused=false;}}
  diagnostics(){
    let output=null;try{output=this.context?.getOutputTimestamp?.()??null;}catch{}
    return {contextState:this.context?.state??'disabled',contextTime:this.context?.currentTime??0,sampleRate:this.context?.sampleRate??null,
      output,masterGain:this.master?.gain.value??null,fxVolume:this.fxVolume,musicVolume:this.musicVolume,
      loadedSamples:this.samples.size,loadedMusic:this.songs.size,activeVoices:this.voices.filter(Boolean).length,
      currentMusic:this.current?.proto.id??null,nextMusic:this.next?.id??null,paused:this.paused,error:this.clockError?.message??null,warnings:[...this.warnings.values()].map(w=>({...w}))};
  }
  captureSession(){
    const prototypes=new Map();
    const meta=proto=>{if(!prototypes.has(proto)){const {buffer,tracker,...data}=proto;prototypes.set(proto,data);}return prototypes.get(proto);};
    return {trackerAudio:1,stcAudio:1,fx:this._fx,music:this._music,fadeIn:this.fadeIn,fadeOut:this.fadeOut,musicVol:this.musicVol,start:this.start,paused:this.paused,lastPos:this.lastPos,pendingLoops:this.pendingLoops,
      samples:[...this.samples].map(([id,p])=>[id,meta(p)]),songs:[...this.songs].map(([id,p])=>[id,meta(p)]),
      next:this.next?meta(this.next):null,current:this.current?{proto:meta(this.current.proto),position:this.position()}:null,
      voices:this.voices.map(v=>v?{proto:meta(v.proto),offset:v.offset,age:this.context.currentTime-v.started,loop:v.loop,ended:v.ended}:null)};
  }
  restoreSession(state){
    this.stopClock();this.clockError=null;
    this.sampleStopAll();this.musicStop();
    this._fx=state.fx;this._music=state.music;this.fadeIn=state.fadeIn;this.fadeOut=state.fadeOut;
    this.musicVol=state.musicVol;this.start=state.start;this.paused=state.paused;this.lastPos=state.lastPos;this.pendingLoops=state.pendingLoops??0;
    if(!this.enabled)return;
    const prototypes=new Map();
    const restore=meta=>{if(!prototypes.has(meta)){const decoded=this.decoded.get(meta.path);if(!decoded)throw Error(`Missing saved audio ${meta.path}`);prototypes.set(meta,{...meta,...decoded});}return prototypes.get(meta);};
    this.samples=new Map(state.samples.map(([id,p])=>[id,restore(p)]));this.songs=new Map(state.songs.map(([id,p])=>[id,restore(p)]));
    if(!state.trackerAudio){
      // Old checkpoints omitted unsupported modules. Recover only newly
      // supported files alongside a *still loaded* music asset, in its group.
      // Never replay GS initialization or reload an explicitly unloaded group.
      const scopes=new Map();
      for(const p of this.songs.values()){const dir=p.path.slice(0,p.path.lastIndexOf('/')+1);if(!scopes.has(dir))scopes.set(dir,p.group);else if(scopes.get(dir)!==p.group)scopes.set(dir,null);}
      for(const [path,decoded]of this.decoded){const group=scopes.get(path.slice(0,path.lastIndexOf('/')+1)),meta=assetName(path);if(group!=null&&isTracker(path)&&meta&&!this.songs.has(meta.id))this.songs.set(meta.id,{...meta,...decoded,group,path});}
    }
    if(!state.stcAudio){
      // Extend the same conservative migration to STC/MP3, for both songs and
      // effects. An old missing track request is not recoverable: the next real
      // game request will play it. Do not invent music in intentionally quiet rooms.
      for(const map of [this.songs,this.samples]){
        const scopes=new Map();
        for(const p of map.values()){const dir=p.path.slice(0,p.path.lastIndexOf('/')+1);if(!scopes.has(dir))scopes.set(dir,p.group);else if(scopes.get(dir)!==p.group)scopes.set(dir,null);}
        for(const [path,decoded]of this.decoded){const group=scopes.get(path.slice(0,path.lastIndexOf('/')+1)),meta=assetName(path);if(group!=null&&['stc','mp3'].includes(audioExtension(path))&&meta&&!map.has(meta.id))map.set(meta.id,{...meta,...decoded,group,path});}
      }
    }
    this.next=state.next?restore(state.next):null;
    if(state.current){this.current=this.makeVoice(restore(state.current.proto),true,state.current.position,Math.trunc(this.musicVol*this.musicVolume),true);if(state.paused)this.current.source.stop();}
    this.voices=state.voices.map(v=>{
      if(!v)return null;const proto=restore(v.proto),position=v.offset+v.age;
      if(v.ended||!v.loop&&position>=proto.buffer.duration)return null;
      const voice=this.makeVoice(proto,v.loop,position%proto.buffer.duration,this.fxVolume);
      voice.offset=v.offset;voice.started=this.context.currentTime-v.age;voice.source.onended=()=>{voice.ended=true;};return voice;
    });
    this.clockTime=this.context.currentTime;if(this.next||this.current)this.startClock();
  }
  update(dt){
    if(this.clockError)throw this.clockError;
    if(this.independentClock){
      // GS callbacks still run at the original outer boundary, never from a
      // timer while another VM handler or save/load operation is executing.
      const loops=this.pendingLoops;this.pendingLoops=0;
      for(let i=0;i<loops;i++){const track=this.current?.proto;this.onLoop();if(this.current?.proto!==track||this.next!==track)break;}
      return;
    }
    this.advance(dt,false);
  }
  advance(dt,deferLoops=false){
    if(!this.enabled)return;
    if(!this.current){if(this.next){this.musicVol=this.fadeIn>0?0:1;let start=f(f(this.start/1000)*this.next.buffer.sampleRate)|0;if(start<0||start>=this.next.buffer.length)start=0;this.current=this.makeVoice(this.next,true,start/this.next.buffer.sampleRate,Math.trunc(this.musicVol*this.musicVolume),true);this.lastPos=start;}}
    else if(!this.paused){
      if(this.current.proto===this.next){if(this.musicVol<1){this.musicVol=Math.min(1,f(this.musicVol+(this.fadeIn>0?f(dt/this.fadeIn):1)));this.setMusicGain();}const pos=Math.trunc(this.position()*this.current.proto.buffer.sampleRate);if(pos<this.lastPos){if(deferLoops)this.pendingLoops++;else this.onLoop();}this.lastPos=pos;}
      else if(this.musicVol>0){this.musicVol=Math.max(0,f(this.musicVol-(this.fadeOut>0?f(dt/this.fadeOut):1)));this.setMusicGain();}else this.musicStop();
    }
  }
}
