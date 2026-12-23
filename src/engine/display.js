import {iniSettings,iniInteger,gameConfig} from './config.js';

// DizzyAGE 2.3/2.4: Game/DizGame.h. Keep the retained 2.2 ABI unchanged.
export const SCROLL_CONSTANTS={G_VIEWPORTMODE:18,G_VIEWPORTX:19,G_VIEWPORTY:20,G_VIEWPORTFLIP:21,G_FULLMATERIALMAP:22};
export function gameDisplay(vfs){
  const info=iniSettings(vfs,'data/dizzy.inf'),video=gameConfig(vfs).values;
  const read=(key,fallback)=>iniInteger(info.get(key),fallback);
  const bw=read('game_screen_bw',320),bh=read('game_screen_bh',240),sw=read('game_screen_w',256),sh=read('game_screen_h',192);
  const valid=n=>Number.isInteger(n)&&n>=32&&n<=2048;
  if(![bw,bh,sw,sh].every(valid))throw Error('Invalid game screen dimensions in Data/dizzy.inf.');
  let width=bw,height=bh;
  // Games can use native window borders for HUD content. Normalize an explicit
  // window configuration to game pixels, also without custom INF dimensions.
  {
    const vw=iniInteger(video.get('video/width'),0),vh=iniInteger(video.get('video/height'),0);
    let scale=iniInteger(video.get('video/scale'),0);
    if(scale===0&&vw>0&&vh>0)scale=Math.max(1,Math.min(Math.trunc(vw/bw),Math.trunc(vh/bh)));
    if(Number.isInteger(scale)&&scale>0&&vw>0&&vh>0){
      width=Math.max(bw,Math.trunc(vw/scale));height=Math.max(bh,Math.trunc(vh/scale));
    }
  }
  if(![width,height].every(valid)||width*height>4e6)throw Error('Configured game display is too large.');
  return {width,height,originX:Math.trunc((width-sw)/2),originY:Math.trunc((height-sh)/2),scrolling:true};
}
