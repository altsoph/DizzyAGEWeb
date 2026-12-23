// Worker programs are bundled with the page; no file:// module fetch is needed.
export function createPlayerWorker(name, WorkerType=globalThis.Worker){
  if(!WorkerType)throw Error('Background processing is unavailable in this browser.');
  const source=globalThis.__DIZZY_WORKERS__?.[name];
  if(typeof source!=='string')throw Error('The player build is missing a background program. Rebuild index.html.');
  const url=URL.createObjectURL(new Blob([source],{type:'text/javascript'}));
  try{
    const worker=new WorkerType(url,{name:`dizzy-${name}`});
    // Keep the Blob alive until its program has been fetched, without retaining
    // it for the lifetime of a long-running game.
    setTimeout(()=>URL.revokeObjectURL(url),1000);
    return worker;
  }catch(error){URL.revokeObjectURL(url);throw error;}
}
