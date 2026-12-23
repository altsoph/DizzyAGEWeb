import {readYM,renderYM} from './ym.js';
import {decodeSTCAudio} from './stc-audio.js';
import {createPlayerWorker} from '../worker-factory.js';

// Worker and fallback use the same Ayumi conversion. Converting the signed
// 16-bit mono samples to Web Audio floats is exact (division by a power of two).
export function decodeYMAudio(bytes){
  const song=readYM(bytes),{pcm,rate}=renderYM(song),samples=new Float32Array(pcm.length);
  for(let i=0;i<pcm.length;i++)samples[i]=pcm[i]/32768;
  return {samples,rate,loopStart:song.loop/song.rate};
}

export function decodeChipAudio(bytes,format='ym'){
  if(format==='stc')return decodeSTCAudio(bytes);
  if(format==='ym')return decodeYMAudio(bytes);
  throw Error(`Unsupported chip audio format ${format}`);
}

export class YMAudioRenderer{
  constructor(WorkerType=globalThis.Worker){this.WorkerType=WorkerType;this.worker=null;this.failed=false;this.next=0;this.pending=new Map();}
  async render(bytes,format='ym'){
    if(!this.WorkerType||this.failed)return decodeChipAudio(bytes,format);
    try{
      if(!this.worker){
        this.worker=createPlayerWorker('ym',this.WorkerType);
        this.worker.onmessage=({data})=>{const p=this.pending.get(data.id);if(!p)return;this.pending.delete(data.id);if(data.error)p.reject(new Error(data.error));else p.resolve(data.result);};
        this.worker.onerror=event=>{event.preventDefault?.();this.failed=true;const pending=[...this.pending.values()];this.pending.clear();this.worker?.terminate();this.worker=null;for(const p of pending)p.reject(Object.assign(new Error('YM audio worker unavailable'),{workerUnavailable:true}));};
      }
      const id=++this.next,data=bytes.slice();
      return await new Promise((resolve,reject)=>{this.pending.set(id,{resolve,reject});try{this.worker.postMessage({id,bytes:data,format},[data.buffer]);}catch(error){this.pending.delete(id);reject(Object.assign(error,{workerUnavailable:true}));}});
    }catch(error){
      // file:// restrictions or disabled workers must not remove audio support.
      // A decode error is genuine and remains an asset-specific loading error.
      if(!this.worker||error.workerUnavailable){this.failed=true;this.dispose();return decodeChipAudio(bytes,format);}
      throw error;
    }
  }
  dispose(){this.worker?.terminate();this.worker=null;for(const p of this.pending.values())p.reject(new Error('Audio preparation closed'));this.pending.clear();}
}
