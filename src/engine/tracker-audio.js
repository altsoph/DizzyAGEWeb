import {createPlayerWorker} from '../worker-factory.js';
export const isTracker=path=>/\.(it|mod|xm|s3m)$/i.test(path);

export class TrackerAudio{
  constructor(context){this.context=context;this.ready=null;this.inspector=null;this.pending=new Map();this.sequence=0;}
  async prepare(bytes){
    if(!this.ready)this.ready=this.install();
    await this.ready;
    if(!this.inspector){
      this.inspector=createPlayerWorker('tracker');
      this.inspector.onmessage=({data})=>{const job=this.pending.get(data.id);if(!job)return;this.pending.delete(data.id);if(data.error)job.reject(Error(data.error));else job.resolve(data.duration);};
      this.inspector.onerror=()=>{for(const job of this.pending.values())job.reject(Error('Tracker decoder initialization failed'));this.pending.clear();};
    }
    const id=++this.sequence,duration=await new Promise((resolve,reject)=>{this.pending.set(id,{resolve,reject});this.inspector.postMessage({id,bytes,rate:this.context.sampleRate});});
    return {tracker:bytes,loopStart:0,buffer:{duration,sampleRate:this.context.sampleRate,length:Math.ceil(duration*this.context.sampleRate)}};
  }
  finishPrepare(){this.inspector?.terminate();this.inspector=null;for(const job of this.pending.values())job.reject(Error('Audio preparation closed'));this.pending.clear();}
  async install(){
    if(!this.context.audioWorklet)throw Error('Tracker music requires AudioWorklet. Open the local player file or use HTTPS/localhost.');
    const source=globalThis.__DIZZY_WORKERS__?.tracker;
    if(typeof source!=='string')throw Error('The player build is missing the tracker decoder. Rebuild index.html.');
    // Chromium rejects blob:null worklet modules when index.html is opened
    // directly. An embedded data URL works offline for both file and HTTPS.
    await this.context.audioWorklet.addModule('data:text/javascript;charset=utf-8,'+encodeURIComponent(source));
  }
  source(proto,loop,offset,onStart,onError){
    const node=new AudioWorkletNode(this.context,'dizzy-tracker',{
      numberOfInputs:0,numberOfOutputs:1,outputChannelCount:[2],processorOptions:{bytes:proto.tracker,offset,loop},
    });
    let stopped=false;
    node.port.onmessage=({data})=>{
      if(stopped)return;
      if(data.error)onError(Error(`Cannot play audio ${proto.path}: ${data.error}`));
      else if(data.ended)node.onended?.();
      else if(data.started!==undefined)onStart(data.started);
    };
    node.onprocessorerror=()=>{if(!stopped)onError(Error(`Tracker audio processor failed: ${proto.path}`));};
    node.stop=()=>{if(!stopped){stopped=true;node.port.postMessage('stop');}};
    return node;
  }
}
