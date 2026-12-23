import {build} from 'esbuild';
import {fileURLToPath} from 'node:url';
// Test-only adapter. Uses the same AudioEngine and embedded workers as the player.
const source=`
import {AudioEngine} from './src/engine/sound.js';
import {VFS} from './src/engine/assets.js';
import {trackerModule,TrackerMixer} from './src/engine/tracker.js';
let audio;
globalThis.runAudioAudit=async(name,base64)=>{
  const data=Uint8Array.from(atob(base64),c=>c.charCodeAt(0)),vfs=new VFS([{name,data}]);
  if(!audio)audio=new AudioEngine(vfs,new AudioContext({sampleRate:44100}));
  audio.vfs=vfs;audio.decoded.clear();audio.warnings.clear();
  try{
    let timer;try{await Promise.race([audio.prepare(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Audio decode exceeded 120 seconds')),120000);})]);}finally{clearTimeout(timer);}
    const decoded=audio.decoded.get(name),warnings=audio.diagnostics().warnings;
    if(!decoded)return {status:warnings.length?'unsupported':'ignored',warnings};
    const {buffer,tracker}=decoded;let peak=0,renderedSeconds=buffer.duration;
    if(tracker){
      const m=await trackerModule(),mixer=new TrackerMixer(m,tracker,44100),left=new Float32Array(4096),right=new Float32Array(4096);
      const frames=Math.ceil(Math.min(10,buffer.duration)*44100);let count=0;
      try{while(count<frames){const n=mixer.render(left,right);if(!n)break;for(let i=0;i<n;i++){if(!Number.isFinite(left[i])||!Number.isFinite(right[i]))throw Error('Nonfinite tracker sample');peak=Math.max(peak,Math.abs(left[i]),Math.abs(right[i]));}count+=n;}}finally{mixer.dispose();}
      renderedSeconds=count/44100;
    }else{
      // Decoding is complete; sample across its PCM for a signal sanity check.
      for(let channel=0;channel<buffer.numberOfChannels;channel++){
        const pcm=buffer.getChannelData(channel),stride=Math.max(1,Math.floor(pcm.length/100000));
        for(let i=0;i<pcm.length;i+=stride){if(!Number.isFinite(pcm[i]))throw Error('Nonfinite PCM sample');peak=Math.max(peak,Math.abs(pcm[i]));}
      }
    }
    if(!(buffer.duration>0&&buffer.length>0&&renderedSeconds>0))throw Error('Empty decoded audio');
    return {status:'decoded',duration:buffer.duration,sampleRate:buffer.sampleRate,length:buffer.length,peak,renderedSeconds,warnings};
  }catch(error){return {status:'error',error:error.message};}
  finally{audio.tracker.finishPrepare();audio.decoded.clear();}
};`;
const result=await build({stdin:{contents:source,resolveDir:fileURLToPath(new URL('..',import.meta.url))},bundle:true,format:'iife',platform:'browser',write:false,logLevel:'silent'});
process.stdout.write(result.outputFiles[0].text);
