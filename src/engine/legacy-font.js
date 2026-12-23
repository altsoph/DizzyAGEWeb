import {bytesToString,readFont} from './assets.js';

// Up through 2.1 the HUD used a built-in 8x8 grid (8 columns, codes 32..159).
// External .fnt metrics came later. Do not infer this profile for modern games
// whose font assets are simply missing.
export function usesLegacyFont(vfs){
  // Overview workers construct a painter from captured tiles without a VFS.
  const info=bytesToString(vfs?.get('data/dizzy.inf')??new Uint8Array());
  const version=Number(/^\s*dizzyage_version\s*=\s*(\d+(?:\.\d+)?)/mi.exec(info)?.[1]);
  return version>=2&&version<=2.1;
}
export function legacyFontBytes(){
  const bytes=new Uint8Array(24),v=new DataView(bytes.buffer);
  bytes.set([70,78,84,48]);v.setUint16(4,8,true);v.setUint16(6,8,true);
  v.setUint16(16,100,true);v.setUint16(18,100,true);return bytes;
}
export function legacyFont(vfs){return readFont(vfs.get('data/fonts/0 legacy.fnt')??legacyFontBytes());}
