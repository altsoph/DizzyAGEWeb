import {decodeChipAudio} from './ym-audio.js';
globalThis.onmessage=({data:{id,bytes,format}})=>{
  try{const result=decodeChipAudio(bytes,format);globalThis.postMessage({id,result},[result.samples.buffer]);}
  catch(error){globalThis.postMessage({id,error:error.message});}
};
