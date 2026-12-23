import {readSTC} from './vendor/stc-format.js';
import {STCEngine} from './vendor/stc-engine.js';
import {YMChip} from './ym.js';

// SoundTracker's compiled score drives AY registers at 50 Hz. No CPU emulation
// or game update callback is involved; Web Audio plays the resulting buffer.
export function readSTCSong(bytes){
  if(bytes.length<27||bytes.length>65536)throw Error('Invalid STC size');
  const word=i=>bytes[i]|bytes[i+1]<<8,positions=word(1),ornaments=word(3),patterns=word(5);
  if(!bytes[0]||positions<27||(positions-27)%99||ornaments<=positions||patterns<ornaments||
    (patterns-ornaments)%33||patterns>=bytes.length||positions+1+(bytes[positions]+1)*2>ornaments)
    throw Error('Invalid STC header');
  const song=readSTC(bytes);
  let frames=0;
  for(const [id]of song.positions){
    const pattern=song.patterns[id];
    if(!pattern?.length||pattern.channels.some(c=>c.length!==pattern.length))throw Error('Invalid STC pattern length');
    for(const channel of pattern.channels)for(const [,sample,effect,param]of channel){
      if(sample&&!song.samples[sample])throw Error('Missing STC sample');
      if(effect===15&&param&&!song.ornaments[param])throw Error('Missing STC ornament');
    }
    frames+=pattern.length*song.tempo;
  }
  for(const sample of song.samples)if(sample&&(sample.repeat>32||sample.repeatLength>32))throw Error('Invalid STC sample loop');
  // Bound memory use for malformed scores before allocating PCM (20 minutes).
  if(frames<1||frames>60000)throw Error('STC duration exceeds supported limit');
  return {song,frames};
}

export function decodeSTCAudio(bytes){
  const {song,frames}=readSTCSong(bytes),rate=44100,perFrame=rate/50;
  const player=new STCEngine(song),chip=new YMChip(1773400,rate),samples=new Float32Array(frames*perFrame);
  let at=0;
  for(let frame=0;frame<frames;frame++){
    for(const [reg,value]of player.getAudioFrame())chip.write(reg,value);
    for(let i=0;i<perFrame;i++)samples[at++]=chip.sample()/32768;
  }
  // Keep the entire last 20 ms frame, including tracks shorter than 100 ms.
  return {samples,rate,loopStart:0};
}
