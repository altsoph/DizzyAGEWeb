// Synthetic register updates, not game music. Used by the C oracle and JS tests.
export function ayumiFrames(){
  const frames=[];
  for(let shape=0;shape<16;shape++)for(let phase=0;phase<4;phase++){
    frames.push([
      (shape*31+phase*7)&255,phase===0?0:1,
      (shape*17+phase*19)&255,2,
      (shape*11+phase*5)&255,3,
      phase===0?0:shape+phase,
      [0x38,0,0x1f,0x3f][phase],
      phase===2?15:16,phase===3?0:shape,phase===1?16:15-shape,
      phase===0?0:21+shape*7,phase===3?1:0,
      phase===1||phase===3?255:shape
    ]);
  }
  return frames;
}
