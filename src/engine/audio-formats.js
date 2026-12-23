import {assetName} from './assets.js';

// Native formats, plus STC scores and browser-decoded MP3 used by game archives.
export const AUDIO_FORMATS=Object.freeze(['wav','ogg','ym','mod','it','xm','s3m','stc','mp3']);
const otherAudio=new Set(['mp3','mp2','flac','aac','m4a','opus','aif','aiff','au','wma','mid','midi','mo3','mtm','stm','669','amf','med','pt3','pt2','vt2','vtx','ay','stc']);
// Some distributions include editor peak caches, XMP metadata and ZIP backups
// next to their actual effects. These are not unsupported sound files.
const nonAudio=new Set(['txt','md','json','ini','inf','gs','map','tga','png','bmp','jpg','jpeg','gif','fnt','gam','bak','db','pk','xmp','zip','pak']);
export const audioExtension=path=>path.split(/[\\/]/).at(-1).split('.').slice(1).at(-1)?.toLowerCase()??'';
export const supportedAudio=path=>AUDIO_FORMATS.includes(audioExtension(path));
export function audioCandidate(path,{loadingFolder=false}={}){
  if(!assetName(path))return false; // Native numeric names; ignore readmes/._ sidecars.
  const ext=audioExtension(path);
  return supportedAudio(path)||otherAudio.has(ext)||!nonAudio.has(ext)&&(loadingFolder||/(?:^|[\\/])(?:music|samples|sounds|audio|sfx)(?:[\\/])/i.test(path));
}
