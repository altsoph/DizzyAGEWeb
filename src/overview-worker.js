import {renderOverview} from './engine/overview.js';

self.onmessage=event=>{
  try{
    const result=renderOverview(event.data,(done,total)=>self.postMessage({type:'progress',done,total}));
    self.postMessage({type:'complete',result},[result.pixels.buffer]);
  }catch(error){self.postMessage({type:'error',message:error.message});}
};
