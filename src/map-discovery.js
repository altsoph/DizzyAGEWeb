import {C} from './engine/abi.js';

// Player-shell history; never written to GS variables or original .gam files.
export class MapDiscovery{
  constructor(saved=[]){
    this.maps=new Map();this.key='';this.rooms=new Set();this.revision=0;
    if(Array.isArray(saved))for(const entry of saved){
      if(Array.isArray(entry)&&typeof entry[0]==='string'&&Array.isArray(entry[1]))this.maps.set(entry[0],new Set(entry[1].filter(n=>Number.isInteger(n)&&n>=0)));
    }
  }
  observe(game){
    const map=game?.map;if(!map?.width||!map.height)return false;
    const key=JSON.stringify([map.sourceName||'<legacy-map>',map.width,map.height,map.roomW,map.roomH]);
    let changed=key!==this.key;
    if(changed){this.key=key;this.rooms=this.maps.get(key)??new Set();this.maps.set(key,this.rooms);}
    // The standard title screen can run the player in attract mode across
    // several map cells. These are not visits made while playing the game.
    if(game.g[C.G_COVER]||game.latent?.frames?.some(frame=>frame.fn?.name==='MainMenu'||frame.fn?.name==='GameStartLoad')){
      if(changed)this.revision++;
      return changed;
    }
    const x=game.g[C.G_ROOMX],y=game.g[C.G_ROOMY];
    if(Number.isInteger(x)&&Number.isInteger(y)&&x>=0&&y>=0&&x<map.width&&y<map.height){
      const index=y*map.width+x;if(!this.rooms.has(index)){this.rooms.add(index);changed=true;}
    }
    if(changed)this.revision++;
    return changed;
  }
  has(x,y,columns){return this.rooms.has(y*columns+x);}
  capture(){return [...this.maps].map(([key,rooms])=>[key,[...rooms]]);}
}
