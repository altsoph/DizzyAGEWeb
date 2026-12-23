import {C} from './engine/abi.js';
import {captureOverview,overviewTransfers,fittingOverviewLayout,overviewPosition,visibleOverview,overviewRoomCounts} from './engine/overview.js';
import {MapDiscovery} from './map-discovery.js';
import {gameText} from './game-text.js';
import {coordinateBase,roomLabel} from './room-coordinates.js';
import {createPlayerWorker} from './worker-factory.js';

export class OverviewView{
  constructor(){
    const $=id=>document.getElementById(id);
    this.panel=$('map-panel');this.canvas=$('map-screen');this.context=this.canvas.getContext('2d');
    this.status=$('map-status');this.location=$('map-location');this.hover=$('map-hover');this.scroll=$('map-scroll');
    this.zoom=$('map-zoom');this.refresh=$('map-refresh');this.save=$('map-save');this.showAll=$('map-show-all');
    this.coordinates=$('map-coordinates');
    this.coordinates.onchange=()=>{this.hover.textContent='Hover over a room for its name.';this.lastPosition='';this.drawMarker();};
    this.base=document.createElement('canvas');this.baseContext=this.base.getContext('2d');
    this.zoom.onchange=()=>{if(this.result?.resolution!==this.resolution())this.generate();else this.resize();};this.refresh.onclick=()=>this.generate();this.save.onclick=()=>this.download();
    this.showAll.onchange=()=>{this.hover.textContent='Hover over a room for its name.';this.updateVisibility();this.drawMarker();};
    this.panel.addEventListener('tabchange',()=>{
      if(!this.panel.hidden){this.update(this.game);this.resize();}
      else if(this.worker){this.worker.terminate();this.worker=null;this.source=null;}
    });
    this.canvas.addEventListener('pointermove',event=>{
      if(!this.result)return;
      this.pointer={x:event.clientX,y:event.clientY};
      const rect=this.canvas.getBoundingClientRect(),x=Math.floor((event.clientX-rect.left)*this.result.columns/rect.width),y=Math.floor((event.clientY-rect.top)*this.result.rows/rect.height);
      if(x>=0&&y>=0&&x<this.result.columns&&y<this.result.rows)this.hover.textContent=this.roomName(x,y);
    });
    this.canvas.addEventListener('pointerleave',()=>{this.pointer=null;this.hover.textContent='Hover over a room for its name.';});
    window.addEventListener('blur',()=>{this.pointer=null;});
    this.resizeObserver=new ResizeObserver(()=>this.resize());this.resizeObserver.observe(this.scroll);
    this.reset(null);
  }
  reset(game,saved=null){
    this.pointer=null;
    this.worker?.terminate();this.worker=null;this.game=game;this.source=null;this.tileSource=null;this.tileCount=0;this.requestedResolution=null;
    this.result=null;this.lastPosition='';this.collectibleHints=[];this.failed=false;this.resolutionNote='';this.canvas.hidden=true;this.scroll.hidden=true;
    this.discovery=new MapDiscovery(saved?.maps);this.showAll.checked=saved?.showAll===true;this.showAll.disabled=!game;this.visibilityRevision=-1;
    this.coordinates.value=String(coordinateBase(saved?.coordinateBase));this.coordinates.disabled=!game;
    this.refresh.disabled=this.save.disabled=this.zoom.disabled=true;
    this.status.textContent=game?'Waiting for the game map…':'Load a game to generate its map.';
    this.location.textContent='';this.hover.textContent='Hover over a room for its name.';
  }
  update(game){
    if(game!==this.game)this.reset(game);
    if(!game)return;
    try{
      if(!game.map.width){if(this.source||this.result)this.reset(game,this.capture());return;}
      this.discovery.observe(game);
      if(this.failed)return;
      if(this.panel.hidden)return;
      if(this.source!==game.map.brushes||this.tileSource!==game.paint.tiles||this.tileCount!==game.paint.tiles.length||this.requestedResolution!==this.resolution())this.generate();
      if(this.visibilityRevision!==this.discovery.revision)this.updateVisibility();
      this.drawMarker();
    }catch(error){
      this.worker?.terminate();this.worker=null;this.failed=true;this.refresh.disabled=false;
      this.status.textContent='Map unavailable: '+error.message;
    }
  }
  resolution(){return ['quarter','half','three-quarter','native'].includes(this.zoom.value)?this.zoom.value:'overview';}
  generate(){
    const game=this.game;if(!game?.map.width)return;
    this.pointer=null;
    this.failed=false;
    this.resolutionNote='';
    this.worker?.terminate();this.worker=null;
    this.source=game.map.brushes;this.tileSource=game.paint.tiles;this.tileCount=game.paint.tiles.length;this.requestedResolution=this.resolution();
    this.result=null;this.canvas.hidden=true;this.scroll.hidden=true;this.save.disabled=this.zoom.disabled=true;this.refresh.disabled=true;
    this.status.textContent='Generating map…';this.location.textContent='';this.hover.textContent='Hover over a room for its name.';
    try{
      const layout=fittingOverviewLayout({columns:game.map.width,rows:game.map.height,roomWidth:game.map.roomW,roomHeight:game.map.roomH,resolution:this.resolution()});
      if(layout.resolution!==layout.requestedResolution){
        const labels={native:'100%','three-quarter':'75%',half:'50%',quarter:'25%',overview:'overview'};
        this.resolutionNote=`${labels[layout.requestedResolution]} map is too large; showing ${labels[layout.resolution]}.`;
        this.zoom.value=layout.resolution==='overview'?'fit':layout.resolution;
        this.requestedResolution=this.resolution();
        this.status.textContent=this.resolutionNote+' Generating map…';
      }
      const worker=createPlayerWorker('overview');this.worker=worker;
      const failed=message=>{
        if(this.worker!==worker)return;worker.terminate();this.worker=null;this.refresh.disabled=this.zoom.disabled=false;
        this.status.textContent='Map unavailable: '+message;
      };
      worker.onerror=event=>{event.preventDefault();failed(event.message||'Could not start the background renderer.');};
      worker.onmessage=event=>{
        if(this.worker!==worker)return;
        const message=event.data;
        if(message.type==='progress')this.status.textContent=(this.resolutionNote?this.resolutionNote+' ':'')+`Generating map · ${Math.round(message.done/message.total*100)}%`;
        else if(message.type==='error')failed(message.message);
        else if(message.type==='complete'){
          worker.terminate();this.worker=null;this.result=message.result;
          this.base.width=this.canvas.width=this.result.width;this.base.height=this.canvas.height=this.result.height;
          this.updateVisibility();
          this.canvas.hidden=false;this.scroll.hidden=false;this.refresh.disabled=this.save.disabled=this.zoom.disabled=false;
          this.lastPosition='';this.resize();this.drawMarker();
        }
      };
      const snapshot=captureOverview(game,this.resolution());worker.postMessage(snapshot,overviewTransfers(snapshot));
    }catch(error){this.worker?.terminate();this.worker=null;this.refresh.disabled=this.zoom.disabled=false;this.status.textContent='Map unavailable: '+error.message;}
  }
  roomName(x,y){
    const label=roomLabel(x,y,this.coordinates?.value);
    if(!this.showAll.checked&&!this.discovery.has(x,y,this.game.map.width))return label+' · Undiscovered';
    const name=gameText(this.game,this.game?.map.roomNames[y*this.game.map.width+x]).replace(/\{[aAcCfFtT]:[^}]*\}/g,'');
    return label+(name?' · '+name:'');
  }
  capture(){return {showAll:this.showAll.checked,coordinateBase:coordinateBase(this.coordinates?.value),maps:this.discovery.capture()};}
  updateVisibility(){
    if(!this.result)return;
    const map=this.result,seen=this.discovery.rooms,showAll=this.showAll.checked;
    this.baseContext.putImageData(new ImageData(visibleOverview(map,seen,showAll),map.width,map.height),0,0);
    this.visibilityRevision=this.discovery.revision;this.lastPosition='';
    const {discovered,total}=overviewRoomCounts(map,seen);
    const reviewed=map.roomCountBasis==='reviewed';
    const count=reviewed?(showAll?`All ${total} rooms`:`${discovered} / ${total} rooms discovered`):
      (showAll?`${total} cells with map data`:`${discovered} rooms visited · ${total} cells with map data (estimate)`);
    this.status.textContent=(this.resolutionNote?this.resolutionNote+' ':'')+`${count} · ${map.width} × ${map.height} pixels`;
    this.status.title=reviewed?'Checked gameplay-room inventory; title screens and scenery outside rooms are excluded.':
      'Automatic occupancy estimate, not a completion target. Map data can include scenery outside rooms and title or test screens.';
    this.save.title=showAll?'Save the full map':'Save the discovered map';
  }
  setCollectibleHints(markers){
    if(JSON.stringify(markers)===JSON.stringify(this.collectibleHints))return;
    this.collectibleHints=markers;this.lastPosition='';this.drawMarker();
  }
  drawMarker(){
    if(!this.result||!this.game||this.panel.hidden)return;
    const g=this.game,rx=g.g[C.G_ROOMX],ry=g.g[C.G_ROOMY];
    const pos=overviewPosition(this.result,rx,ry,g.player.get(C.P_X),g.player.get(C.P_Y));
    const label=this.roomName(rx,ry),key=JSON.stringify([pos,label,this.collectibleHints]);if(key===this.lastPosition)return;this.lastPosition=key;
    const ctx=this.context;ctx.drawImage(this.base,0,0);
    for(const marker of this.collectibleHints??[]){
      const x=marker.x*this.result.cellWidth,y=marker.y*this.result.cellHeight;
      ctx.strokeStyle='#ffbd69';ctx.fillStyle='#ffbd69';ctx.lineWidth=1;ctx.setLineDash(marker.uncertain?[2,2]:[]);
      ctx.strokeRect(x+1.5,y+1.5,Math.max(1,this.result.cellWidth-3),Math.max(1,this.result.cellHeight-3));ctx.setLineDash([]);
      if(this.result.cellWidth>=12&&this.result.cellHeight>=10){ctx.font='8px monospace';ctx.fillText(marker.uncertain?'?':String(marker.count),x+3,y+9);}
    }
    if(pos){
      ctx.strokeStyle='#ffe286';ctx.lineWidth=1;ctx.strokeRect(pos.x+.5,pos.y+.5,pos.width-1,pos.height-1);
      ctx.fillStyle='#111719';ctx.fillRect(pos.playerX-1,pos.playerY-1,3,3);
      ctx.fillStyle='#ffffff';ctx.fillRect(pos.playerX,pos.playerY,1,1);
    }
    this.location.textContent=pos?label:'';
    this.canvas.setAttribute('aria-label',`${this.showAll.checked?'Full world map':'Discovered world map'}. ${pos?label+'. ':''}Yellow outline marks the current room; white dot marks the player.`);
  }
  resize(){
    if(!this.result||this.panel.hidden)return;
    const scale=this.resolution()!=='overview'?1:this.zoom.value==='fit'?Math.max(1,Math.min(2,Math.floor((this.scroll.clientWidth-24)/this.result.width),Math.floor(320/this.result.height))):Number(this.zoom.value);
    this.canvas.style.width=this.result.width*scale+'px';this.canvas.style.height=this.result.height*scale+'px';
  }
  download(){
    if(!this.result)return;
    // Export the same visibility mode as the screen, without the location marker.
    const title=this.game.title||'dizzyage',filename=title.replace(/[^a-z0-9_-]+/gi,'-')+(this.showAll.checked?'-full-map.png':'-discovered-map.png');
    this.base.toBlob(blob=>{if(!blob)return;const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=filename;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);},'image/png');
  }
}
