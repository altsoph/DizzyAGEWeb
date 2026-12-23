import {trackerModule,TrackerMixer,inspectTracker} from './tracker.js';

// Metadata inspection must also work while the AudioContext is suspended for
// session restore. Use the same embedded decoder program as a normal worker.
if(!globalThis.AudioWorkletProcessor){
  globalThis.onmessage=({data:{id,bytes,rate}})=>{
    inspectTracker(bytes,rate).then(result=>globalThis.postMessage({id,duration:result.buffer.duration})).catch(error=>globalThis.postMessage({id,error:error.message}));
  };
}else{
class TrackerProcessor extends AudioWorkletProcessor{
  constructor({processorOptions:{bytes,offset,loop}}){
    super();this.mixer=null;this.stopped=false;
    this.port.onmessage=({data})=>{
      if(data==='stop'){this.stopped=true;this.mixer?.dispose();this.mixer=null;return;}
    };
    trackerModule().then(m=>{
      if(this.stopped)return;
      this.mixer=new TrackerMixer(m,bytes,sampleRate,offset,loop);
      this.port.postMessage({started:currentTime});
    }).catch(error=>this.fail(error));
  }
  fail(error){this.mixer?.dispose();this.mixer=null;this.stopped=true;this.port.postMessage({error:error.message});}
  process(inputs,outputs){
    if(this.stopped)return false;
    if(!this.mixer)return true;
    try{if(!this.mixer.render(outputs[0][0],outputs[0][1])){this.mixer.dispose();this.mixer=null;this.stopped=true;this.port.postMessage({ended:true});return false;}}
    catch(error){this.fail(error);return false;}
    return true;
  }
}
registerProcessor('dizzy-tracker',TrackerProcessor);
}
