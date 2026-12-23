// The browser host can offer websites, but cannot run Windows shell commands.
// Validate again when displaying a restored request, before assigning an href.
export function websiteURL(target){
  if(typeof target!=='string'||!/^https?:\/\//i.test(target)||/[\x00-\x20\x7f\\]/.test(target))return null;
  try{
    const url=new URL(target);
    return url.hostname&&!url.username&&!url.password?url.href:null;
  }catch{return null;}
}
