export const MAX_DOWNLOAD_BYTES=512*1024*1024;

export function archiveURL(value,base=globalThis.location?.href){
  if(typeof value!=='string'||!value.trim())throw Error('Enter a complete HTTP or HTTPS archive URL.');
  let url;
  try{url=new URL(value.trim(),base);}catch{throw Error('Enter a complete HTTP or HTTPS archive URL.');}
  if(!['http:','https:'].includes(url.protocol)||url.username||url.password)throw Error('Use an HTTP or HTTPS URL without embedded login details.');
  if(base?.startsWith('https:')&&url.protocol==='http:')throw Error('This HTTPS page needs an HTTPS download link.');
  url.hash='';return url.href;
}

export function archiveName(url,disposition,bytes,hint=''){
  let header=disposition?.match(/filename\*=UTF-8''([^;]+)/i)?.[1];
  try{if(header)header=decodeURIComponent(header);}catch{header='';}
  header ||= disposition?.match(/filename="([^"]+)"|filename=([^;]+)/i)?.slice(1).find(Boolean);
  let path='';try{path=decodeURIComponent(new URL(url).pathname.split('/').pop());}catch{}
  const zip=bytes[0]===0x50&&bytes[1]===0x4b;
  const candidate=[header,hint,path].find(n=>typeof n==='string'&&/\.(zip|pak)$/i.test(n.trim()));
  let name=(candidate??(zip?'download.zip':'download.pak')).trim().split(/[\\/]/).pop().replace(/[<>:"|?*\x00-\x1f]/g,'_').slice(-160);
  if(zip&&!/\.zip$/i.test(name))name=name.replace(/\.pak$/i,'.zip');
  return name;
}

// The only network request in the player: explicit, cancellable archive loading.
export async function downloadArchive(value,{signal,onProgress=()=>{},filename='',fetcher=globalThis.fetch,maxBytes=MAX_DOWNLOAD_BYTES,base,timeout=120000}={}){
  const url=archiveURL(value,base),abort=new AbortController();let timedOut=false;
  const cancel=()=>abort.abort();signal?.addEventListener('abort',cancel,{once:true});
  if(signal?.aborted)cancel();
  const timer=setTimeout(()=>{timedOut=true;abort.abort();},timeout);
  let reader;
  try{
    const response=await fetcher(url,{signal:abort.signal,mode:'cors',credentials:'omit',referrerPolicy:'no-referrer'});
    if(!response.ok)throw Error(`Download failed (HTTP ${response.status}). Use Download ZIP or check the link.`);
    const total=Number(response.headers.get('content-length'))||0;
    if(total>maxBytes)throw Error(`Archive exceeds the ${Math.round(maxBytes/1024/1024)} MiB download limit.`);
    const type=response.headers.get('content-type')??'';
    if(/text\/html|application\/(?:json|xhtml)/i.test(type))throw Error('This link returned a web page, not a game archive. Use the direct ZIP or PAK download link.');
    if(!response.body)throw Error('The server returned no download data.');
    reader=response.body.getReader();const parts=[];let received=0;
    onProgress({received,total});
    for(;;){
      const {done,value:part}=await reader.read();if(done)break;
      received+=part.byteLength;
      if(received>maxBytes)throw Error(`Archive exceeds the ${Math.round(maxBytes/1024/1024)} MiB download limit.`);
      parts.push(part);onProgress({received,total});
    }
    if(abort.signal.aborted)throw new DOMException('Download cancelled.','AbortError');
    if(!received)throw Error('The downloaded file is empty.');
    const prefix=new Uint8Array(await new Blob(parts).slice(0,128).arrayBuffer());
    if(/^\s*<(?:!doctype|html)/i.test(new TextDecoder().decode(prefix)))throw Error('This link returned an HTML page, not an archive.');
    return new File(parts,archiveName(response.url||url,response.headers.get('content-disposition'),prefix,filename),{type:'application/octet-stream'});
  }catch(error){
    if(timedOut)throw Error('Download timed out. Try again or download the archive yourself.');
    if(abort.signal.aborted)throw new DOMException('Download cancelled.','AbortError');
    if(error instanceof TypeError)throw Error('The browser could not download this archive. The host may block cross-site downloads (CORS), or the connection failed. Download the file and use Open game.');
    throw error;
  }finally{
    clearTimeout(timer);signal?.removeEventListener('abort',cancel);
    try{await reader?.cancel();}catch{}reader?.releaseLock();
  }
}
