import {assetName,readTileImage,readFont} from './assets.js';
import {usesLegacyFont,legacyFont} from './legacy-font.js';
const tr=Math.trunc,F=Math.fround;
const littleEndian=new Uint8Array(new Uint32Array([1]).buffer)[0]===1;
const packedRGB=(r,g,b)=>(littleEndian?0xff000000|(b<<16)|(g<<8)|r:(r<<24)|(g<<16)|(b<<8)|255)>>>0;
const wordViews=new WeakMap(),imageOpacity=new WeakMap(),blackFades=new Map();
function words(pixels){let view=wordViews.get(pixels);if(!view){view=new Uint32Array(pixels.buffer,pixels.byteOffset,pixels.byteLength/4);wordViews.set(pixels,view);}return view;}
function opaqueImage(pixels){
  // Decoded tile images are immutable; replacing/reloading a tile supplies a
  // different pixel array. These derived caches are not part of saved state.
  if(!imageOpacity.has(pixels)){let opaque=true;for(let i=3;i<pixels.length;i+=4)if(pixels[i]!==255){opaque=false;break;}imageOpacity.set(pixels,opaque);}
  return imageOpacity.get(pixels);
}
export const intersect=(a,b)=>[Math.max(a[0],b[0]),Math.max(a[1],b[1]),Math.min(a[2],b[2]),Math.min(a[3],b[3])];
export const overlaps=(a,b)=>a[0]<b[2]&&a[2]>b[0]&&a[1]<b[3]&&a[3]>b[1];
export const brushBox=b=>[b[1],b[2],b[1]+b[3],b[2]+b[4]];
export const computeFrame=(frame,count,anim)=>anim===1?Math.max(0,Math.min(frame,count-1)):anim===2?frame%count:frame;
export class Paint{
  constructor(vfs){this.vfs=vfs;this.tiles=[];this.tileIds=new Map();this.fonts=new Map();this.legacyHudIndices=usesLegacyFont(vfs);if(this.legacyHudIndices)this.fonts.set(0,{...legacyFont(vfs),id:0,group:-1});this.cache=new Map();this.width=320;this.height=240;this.originX=32;this.originY=24;this.pixels=new Uint8ClampedArray(320*240*4);this.clip=[0,0,320,240];this.color=-1;this.shader=1;this.font=0;this.hud=false;this.commands=[];}
  configure({width,height,originX,originY}){if(this.width!==width||this.height!==height){this.width=width;this.height=height;this.pixels=new Uint8ClampedArray(width*height*4);this.clip=[0,0,width,height];}this.originX=originX;this.originY=originY;}
  loadTiles(path,group=0){for(const e of this.vfs.list(path)){
    if(!/\.(tga|png)$/.test(e.name))continue;const n=assetName(e.name);if(!n||this.tileIds.has(n.id))continue;
    let img=this.cache.get(e.name);if(!img){img=readTileImage(e.data);this.cache.set(e.name,img);}
    const tile={...n,...img,frameWidth:tr(img.width/n.frames),group,path:e.name};this.tiles.push(tile);this.tileIds.set(n.id,tile);
  }return 1;}
  unloadTiles(group=0){this.tiles=this.tiles.filter(t=>t.group!==group);this.tileIds=new Map(this.tiles.map(t=>[t.id,t]));}
  loadFonts(path,group=0){for(const e of this.vfs.list(path)){if(!e.name.endsWith('.fnt'))continue;const n=assetName(e.name);if(n&&!this.fonts.has(n.id))this.fonts.set(n.id,{...readFont(e.data),id:n.id,group});}return 1;}
  clear(color){if(this.traceWorld&&!this.replayingWorld)this.worldCommands=[{kind:'clear',color}];words(this.pixels).fill(packedRGB(color>>>16&255,color>>>8&255,color&255));this.clip=[0,0,this.width,this.height];this.commands=[];}
  bar(rect,color){if(this.traceWorld&&!this.hud&&!this.replayingWorld)this.worldCommands?.push({kind:'bar',rect:[...rect],color,clip:[...this.clip]});const b=intersect(intersect(rect,this.clip),[0,0,this.width,this.height]);if(!(tr(b[0])<b[2]))return;const dst=words(this.pixels),value=packedRGB(color>>>16&255,color>>>8&255,color&255);for(let y=tr(b[1]);y<b[3];y++)dst.fill(value,y*this.width+tr(b[0]),y*this.width+Math.ceil(b[2]));}
  replayWorld(commands){
    const clip=this.clip,hud=this.hud,oldCommands=this.commands;this.replayingWorld=true;this.hud=false;
    try{for(const c of commands){
      if(c.kind==='clear'){this.clear(c.color);continue;}
      if(c.kind==='flip'){this.flipWorld(c.rect,c.flags);continue;}
      this.clip=c.clip;
      if(c.kind==='bar'){this.bar(c.rect,c.color);continue;}
      let tile=this.tileIds.get(c.tile.id);
      if(tile?.path!==c.tile.path){let image=this.cache.get(c.tile.path);if(!image){const data=this.vfs.get(c.tile.path);if(data)image=readTileImage(data);}tile=image?{...image,...c.tile}:null;}
      this.sprite(tile,...c.args);
    }}finally{this.replayingWorld=false;this.clip=clip;this.hud=hud;this.commands=oldCommands;}
  }
  flipWorld(rect,flags){
    if(this.traceWorld&&!this.replayingWorld)this.worldCommands?.push({kind:'flip',rect:[...rect],flags});
    const [left,top,right,bottom]=rect,src=words(this.pixels),copy=src.slice();
    // R9 DX applies its half-pixel correction and the native "magic +1"
    // translation before reflection: x' = left + right - 1 - x (likewise Y).
    for(let y=Math.max(0,top);y<Math.min(this.height,bottom);y++)for(let x=Math.max(0,left);x<Math.min(this.width,right);x++){
      const sx=flags&1?left+right-1-x:x,sy=flags&2?top+bottom-1-y:y;
      if(sx>=0&&sy>=0&&sx<this.width&&sy<this.height)src[y*this.width+x]=copy[sy*this.width+sx];
    }
  }
  pixel(x,y,r,g,b,a,shader){
    const p=(y*this.width+x)*4,d=this.pixels;
    for(let c=0;c<3;c++){const src=c===0?r:c===1?g:b,dst=d[p+c];d[p+c]=shader===0?src:shader===2?Math.min(255,src+dst):shader===3?tr(src*dst/255):shader===4?Math.min(255,tr(2*src*dst/255)):tr((src*a+dst*(255-a)+127)/255);}
    d[p+3]=255;
  }
  sprite(tile,x,y,src,flip=0,frame=0,color=-1,shader=1,scale=1,target=null){
    if(!tile)return;
    if(target===null){
      if(this.traceWorld&&!this.hud&&!this.replayingWorld)this.worldCommands?.push({kind:'sprite',tile:{id:tile.id,path:tile.path,frames:tile.frames,frameWidth:tile.frameWidth},args:[x,y,[...src],flip,frame,color,shader,scale],clip:[...this.clip]});
      const localized=this.locale?.language==='ru'&&this.locale.tiles?.get(tile.path);if(localized)tile={...tile,...localized};
    }
    frame=Math.max(0,frame)%tile.frames;
    let [sx1,sy1,sx2,sy2]=src;sx1+=frame*tile.frameWidth;sx2+=frame*tile.frameWidth;
    const material=target!==null,rot=!!(flip&4),soft2=rot||scale!==1;
    // R9's visual renderer uses repeating texture coordinates, normalized by
    // the allocated texture size (DX: power of two, minimum 8). Keep material
    // sampling on the separate native software-clipping path below.
    const wrapW=material?0:Math.max(8,2**Math.ceil(Math.log2(tile.width))),wrapH=material?0:Math.max(8,2**Math.ceil(Math.log2(tile.height)));
    if(material){sx1=Math.max(0,sx1);sy1=Math.max(0,sy1);sx2=Math.min(tile.frameWidth*tile.frames,sx2);sy2=Math.min(tile.height,sy2);}
    const sw=sx2-sx1,sh=sy2-sy1;if(sw<=0||sh<=0)return;
    const dw=F((rot?sh:sw)*scale),dh=F((rot?sw:sh)*scale);if(dw<=0||dh<=0)return;
    const clip=material?target.clip:this.clip;
    const b=intersect(intersect([x,y,x+dw,y+dh],clip),[0,0,material?target.width:this.width,material?target.height:this.height]);
    if(b[0]>=b[2]||b[1]>=b[3])return;
    if(!material&&!rot&&scale===1&&shader===1&&this.blitUnscaled(tile,x,y,sx1,sy1,sx2,sy2,b,flip,color))return;
    const cr=color>>>16&255,cg=color>>>8&255,cb=color&255,ca=color>>>24;
    // Native Soft2 clips float source endpoints first, then samples truncated destination dimensions.
    let ax=flip&1?sx2:sx1,bx=flip&1?sx1:sx2,ay=flip&2?sy2:sy1,by=flip&2?sy1:sy2;
    if(rot){const a=ax,z=bx;ax=by;bx=ay;ay=a;by=z;}
    const ux=F(bx-ax),uy=F(by-ay);
    const cax=F(ax+F(ux*F((b[0]-x)/dw))),cbx=F(ax+F(ux*F((b[2]-x)/dw)));
    const cay=F(ay+F(uy*F((b[1]-y)/dh))),cby=F(ay+F(uy*F((b[3]-y)/dh)));
    const bw=tr(b[2]-b[0]),bh=tr(b[3]-b[1]);
    for(let iy=0;iy<bh;iy++)for(let ix=0;ix<bw;ix++){
      const dx=tr(b[0])+ix,dy=tr(b[1])+iy;let mx,my;
      if(material&&soft2){mx=tr(F(cax+F(F(cbx-cax)*F(F(ix/bw)+0.001))));my=tr(F(cay+F(F(cby-cay)*F(F(iy/bh)+0.001))));if(rot)[mx,my]=[my,mx];}
      else {let u=(dx+0.5-x)/dw,v=(dy+0.5-y)/dh;if(rot)[u,v]=[v,1-u];if(flip&1)u=1-u;if(flip&2)v=1-v;mx=material?tr(sx1+sw*u):Math.floor(sx1+sw*u);my=material?tr(sy1+sh*v):Math.floor(sy1+sh*v);}
      if(!material){mx&=wrapW-1;my&=wrapH-1;}
      // Native DX does not initialize texture padding. Retain skipped samples
      // there; repeating image content must not use the unpadded image size.
      if(mx<0||my<0||mx>=tile.width||my>=tile.height)continue;
      const p=(my*tile.width+mx)*4,a=tile.pixels[p+3];
      if(material){if(a>128)target.pixels[dy*target.width+dx]=target.material;}
      else {if(a===0&&shader===1)continue;this.pixel(dx,dy,shader===5?cr:tr(tile.pixels[p]*cr/255),shader===5?cg:tr(tile.pixels[p+1]*cg/255),shader===5?cb:tr(tile.pixels[p+2]*cb/255),tr(a*ca/255),shader);}
    }
  }
  blitUnscaled(tile,x,y,sx1,sy1,sx2,sy2,b,flip,color){
    // Exact integer 1:1 sampling only. Repeating/padded textures, scaling,
    // rotation, fractional geometry and material masks retain the reference
    // general rasterizer in sprite(), including its native rounding rules.
    if(![x,y,sx1,sy1,sx2,sy2,...b].every(Number.isInteger)||tile.pixels.byteOffset%4)return false;
    const w=b[2]-b[0],h=b[3]-b[1],step=flip&1?-1:1,rowStep=flip&2?-1:1;
    const sx=flip&1?sx2-1-(b[0]-x):sx1+b[0]-x,sy=flip&2?sy2-1-(b[1]-y):sy1+b[1]-y;
    const ex=sx+(w-1)*step,ey=sy+(h-1)*rowStep;
    if(Math.min(sx,ex)<0||Math.max(sx,ex)>=tile.width||Math.min(sy,ey)<0||Math.max(sy,ey)>=tile.height)return false;
    const src=tile.pixels,dst=this.pixels,src32=words(src),dst32=words(dst);
    let source=sy*tile.width+sx,destination=b[1]*this.width+b[0];
    if((color>>>0)===0xffffffff){
      const opaque=opaqueImage(src);
      for(let y=0;y<h;y++,source+=rowStep*tile.width,destination+=this.width){
        if(opaque&&step===1){dst32.set(src32.subarray(source,source+w),destination);continue;}
        for(let x=0,s=source,d=destination;x<w;x++,s+=step,d++){
          const a=src[s*4+3];if(a===255){dst32[d]=src32[s];continue;}if(a===0)continue;
          const si=s*4,di=d*4,inv=255-a;
          dst[di]=tr((src[si]*a+dst[di]*inv+127)/255);
          dst[di+1]=tr((src[si+1]*a+dst[di+1]*inv+127)/255);
          dst[di+2]=tr((src[si+2]*a+dst[di+2]*inv+127)/255);dst[di+3]=255;
        }
      }
    }else if((color&0xffffff)===0&&opaqueImage(src)){
      const alpha=color>>>24;
      if(!blackFades.has(alpha))blackFades.set(alpha,Uint8Array.from({length:256},(_,v)=>tr((v*(255-alpha)+127)/255)));
      const fade=blackFades.get(alpha);
      for(let y=0;y<h;y++,destination+=this.width)for(let x=0,d=destination*4;x<w;x++,d+=4){dst[d]=fade[dst[d]];dst[d+1]=fade[dst[d+1]];dst[d+2]=fade[dst[d+2]];dst[d+3]=255;}
    }else{
      const cr=color>>>16&255,cg=color>>>8&255,cb=color&255,ca=color>>>24;
      for(let y=0;y<h;y++,source+=rowStep*tile.width,destination+=this.width){
        for(let x=0,s=source*4,d=destination*4;x<w;x++,s+=step*4,d+=4){
          if(src[s+3]===0)continue;const a=tr(src[s+3]*ca/255),inv=255-a;
          dst[d]=tr((tr(src[s]*cr/255)*a+dst[d]*inv+127)/255);
          dst[d+1]=tr((tr(src[s+1]*cg/255)*a+dst[d+1]*inv+127)/255);
          dst[d+2]=tr((tr(src[s+2]*cb/255)*a+dst[d+2]*inv+127)/255);dst[d+3]=255;
        }
      }
    }
    return true;
  }
  brush(b,x,y,frame,target=null){
    const tile=this.tileIds.get(b[5]);if(!tile)return;
    const scale=b[14]>0?F(b[14]/100):1,flip=b[11];const mw=tr(F(((flip&4)?b[10]-b[8]:b[9]-b[7])*scale)),mh=tr(F(((flip&4)?b[9]-b[7]:b[10]-b[8])*scale));
    if(mw<=0||mh<=0)return;
    const old=target?target.clip:this.clip,clip=intersect(old,[x,y,x+b[3],y+b[4]]);
    if(target)target.clip=clip;else this.clip=clip;
    if(clip[0]<clip[2]&&clip[1]<clip[3])for(let yy=0;yy<tr((b[4]+mh-1)/mh);yy++)for(let xx=0;xx<tr((b[3]+mw-1)/mw);xx++)this.sprite(tile,x+xx*mw,y+yy*mh,[b[7],b[8],b[9],b[10]],flip,frame,b[12],b[13],scale,target);
    if(target)target.clip=old;else this.clip=old;
  }
  hudTile(id,x,y,w,h,sx,sy,sw,sh,flags=0,frame=0){
    if(!this.hud||sw<=0||sh<=0||this.shader<0||this.shader>=6)return;
    const tile=this.tileIds.get(id);const old=this.clip;this.clip=intersect(old,[x+this.originX,y+this.originY,x+this.originX+w,y+this.originY+h]);
    for(let yy=0;yy<tr((h+sh-1)/sh);yy++)for(let xx=0;xx<tr((w+sw-1)/sw);xx++)this.sprite(tile,x+this.originX+xx*sw,y+this.originY+yy*sh,[sx,sy,sx+sw,sy+sh],flags,frame,this.color,this.shader);
    this.clip=old;
  }
  markup(text){const out=[];for(let i=0;i<text.length;i++){
    if(text[i]==='{'){const m=/^\{([aAcCfFtT]):([^}]{1,63})\}/.exec(text.slice(i));if(m){const k=m[1].toLowerCase(),v=m[2];if(k!=='t'||v.trim().split(/\s+/).length===3){out.push({k,v});i+=m[0].length-1;continue;}}}out.push({k:'char',v:text[i]});
  }return out;}
  textSize(text){
    const f=this.fonts.get(this.font);if(!f)return {w:0,h:0,c:0,r:0};
    let w=0,h=0,c=0,r=0,line=0,count=0,newline=true;
    const ofs=tr(f.ofsx*f.scale*f.aspect),size=tr(f.chrh*f.scale),ofsy=tr(f.ofsy*f.scale);
    for(const t of this.markup(text)){if(t.k!=='char')continue;if(t.v==='\n'){if(count)line-=ofs;w=Math.max(w,line);c=Math.max(c,count);h+=size+ofsy;count=0;line=0;r++;newline=true;}else{newline=false;line+=tr(f.glyphs[t.v.charCodeAt(0)&255].w*f.scale*f.aspect)+ofs;count++;}}
    if(count||newline){if(count)line-=ofs;w=Math.max(w,line);c=Math.max(c,count);h+=size;r++;}return {w,h,c,r};
  }
  hudText(id,x,y,w,h,text,align=0,time=0){
    if(!this.hud||this.shader<0||this.shader>=6)return;
    const f=this.fonts.get(this.font),tile=this.tileIds.get(id);if(!f||!tile)return;
    const lines=[[]];for(const t of this.markup(text)){if(t.k==='char'&&t.v==='\n')lines.push([]);else lines.at(-1).push(t);}
    if(text.endsWith('\n'))lines.pop();let color=this.color,focus=0;
    const focusColors=[0xffc80000,0xffc800c8,0xff00c800,0xff00c8c8,0xffc8c800,0xff00c8c8,0xff00c800,0xffc800c8];
    for(const line of lines){let width=0,count=0;const ofs=f.ofsx*f.scale*f.aspect;
      for(const t of line){if(t.k==='a')align=t.v[0]==='l'?-1:t.v[0]==='r'?1:0;if(t.k==='char'){width=tr(width+f.glyphs[t.v.charCodeAt(0)&255].w*f.scale*f.aspect+ofs);count++;}}
      if(count)width=tr(width-ofs);let xx=x+(align===0?tr((w-width)/2):align===1?w-width:0);
      for(const t of line){
        if(t.k==='c')color=(0xff000000|parseInt(t.v,16));else if(t.k==='f')focus=t.v[0]==='1';
        else if(t.k==='t'){const [tid,tx,ty]=t.v.split(/\s+/).map(Number),it=this.tileIds.get(tid);if(it)this.sprite(it,xx+tx+this.originX,y+ty+this.originY,[0,0,it.frameWidth,it.height],0,0,focus?focusColors[tr((time>>>0)/30)%8]:color,1);}
        else if(t.k==='char'){const code=t.v.charCodeAt(0)&255,g=f.glyphs[code];if(code!==32&&g.w){this.sprite(tile,xx+this.originX,y+this.originY,[g.x,g.y,g.x+g.w,g.y+f.chrh],0,0,focus?focusColors[tr((time>>>0)/30)%8]:color,this.shader,f.scale);}
          xx=tr(xx+g.w*f.scale*f.aspect+ofs);
        }
      }y=tr(y+f.chrh*f.scale+f.ofsy*f.scale);
    }
  }
}
