import {createOpenMPT} from './vendor/openmpt.js';

let ready;
export const trackerModule=()=>ready??=createOpenMPT();
export const isTracker=path=>/\.(it|mod|xm|s3m)$/i.test(path);

// Bytes stay in the VFS; only the currently playing module has a live mixer.
// This avoids expanding a game's entire music library into hundreds of MB.
export function openTracker(m,bytes){
  if(!(bytes instanceof Uint8Array)||!bytes.length||bytes.length>64*1024*1024)throw Error('Invalid tracker music size');
  const data=m._malloc(bytes.length);if(!data)throw Error('Tracker memory exhausted');
  let handle;
  try{m.heap.set(bytes,data);handle=m._openmpt_module_create_from_memory(data,bytes.length,0,0,0);}
  finally{m._free(data);}
  if(!handle)throw Error('Invalid tracker music');
  return handle;
}

export async function inspectTracker(bytes,rate){
  const m=await trackerModule(),handle=openTracker(m,bytes);
  try{
    const duration=m._openmpt_module_get_duration_seconds(handle);
    if(!Number.isFinite(duration)||duration<=0||duration>6*3600)throw Error('Invalid tracker music duration');
    return {tracker:bytes,loopStart:0,buffer:{duration,sampleRate:rate,length:Math.ceil(duration*rate)}};
  }finally{m._openmpt_module_destroy(handle);}
}

export class TrackerMixer{
  constructor(m,bytes,rate,offset=0,loop=true){
    this.m=m;this.rate=rate;this.handle=openTracker(m,bytes);this.pcm=0;
    try{
      this.pcm=m._malloc(4096*8);if(!this.pcm)throw Error('Tracker memory exhausted');
      m._openmpt_module_set_repeat_count(this.handle,loop?-1:0);
      if(offset>0)m._openmpt_module_set_position_seconds(this.handle,offset);
    }catch(error){this.dispose();throw error;}
  }
  render(left,right){
    if(!this.handle)return 0;
    if(left.length>4096||right.length!==left.length)throw Error('Invalid tracker audio block');
    const n=this.m._openmpt_module_read_interleaved_float_stereo(this.handle,this.rate,left.length,this.pcm);
    const pcm=new Float32Array(this.m.heap.buffer,this.pcm,n*2);
    for(let i=0;i<n;i++){left[i]=pcm[i*2];right[i]=pcm[i*2+1];}
    left.fill(0,n);right.fill(0,n);return n;
  }
  dispose(){if(this.pcm)this.m._free(this.pcm);if(this.handle)this.m._openmpt_module_destroy(this.handle);this.pcm=this.handle=0;}
}
