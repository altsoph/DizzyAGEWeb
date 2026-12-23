import {readFont,readTGA,readTileImage} from './assets.js';
import {STR,str,string,deref} from './value.js';
import {LocalizedLayout} from './localized-layout.js';

export const LOCALE_PATH='__player__/locales.json';
const paintState=p=>({font:p.font,color:p.color,shader:p.shader,clip:[...p.clip],hud:p.hud,clipLayout:p.clipLayout??null});
const lower=s=>s.replace(/[A-Z\xc0-\xdf\xa8]/g,c=>String.fromCharCode(c.charCodeAt(0)==0xa8?0xb8:c.charCodeAt(0)+32));
const upper=s=>s.replace(/[a-z\xe0-\xff\xb8]/g,c=>String.fromCharCode(c.charCodeAt(0)==0xb8?0xa8:c.charCodeAt(0)-32));

// The VM always uses original byte strings. Expression metadata is presentation
// only: comparisons, strlen, file writes, instruction counts and timing stay EN.
export class Localization{
  constructor(vfs){
    const bytes=vfs.get(LOCALE_PATH);this.enabled=!!bytes;this.language='en';this.commands=[];this.base=null;this.cache=new Map();this.layout=new LocalizedLayout(this);
    if(!bytes)return;
    this.spec=JSON.parse(new TextDecoder().decode(bytes));
    if(this.spec.format!=='dizzyage-locales-1'||!Array.isArray(this.spec.texts))throw Error('Invalid bilingual text catalogue.');
    this.lookup=new Map(this.spec.texts.map(t=>[t.en,t]));this.byId=new Map(this.spec.texts.map(t=>[t.id,t]));
    this.fonts=new Map(this.spec.fonts.map(f=>[f.id,{font:readFont(vfs.get(f.font)),image:readTileImage(vfs.get(f.atlas))}]));
    this.tiles=new Map((this.spec.tiles??[]).map(t=>[t.original,readTGA(vfs.get(t.atlas))]));
    // Used only for text from old checkpoints or untagged native/file strings.
    this.prefix=new Map();for(const t of this.spec.texts){if(!t.en||t.en===t.ru)continue;const a=this.prefix.get(t.en[0])??[];a.push(t);this.prefix.set(t.en[0],a);}
    for(const a of this.prefix.values())a.sort((a,b)=>b.en.length-a.en.length);
  }
  tag(value){
    if(!this.enabled||value?.t!==STR||value.l10n)return value;
    const t=this.lookup.get(string(value));return t?{...value,l10n:{op:'key',id:t.id}}:value;
  }
  transform(value,op,args,result){
    const original=this.tag(deref(value)),out=this.tag(str(result));
    if(!out.l10n&&original.l10n)out.l10n=original.l10n.op===op&&['upper','lower','trim'].includes(op)&&JSON.stringify(original.l10n.args)===JSON.stringify(args)?original.l10n:{op,arg:original.l10n,source:string(original),args};
    return out;
  }
  evaluate(expr,depth=0){
    if(depth>128)return '';
    if(typeof expr==='string')return expr;
    if(expr.op==='key')return this.byId.get(expr.id)?.[this.language]??'';
    if(expr.op==='concat')return expr.parts.map(e=>this.evaluate(e,depth+1)).join('');
    const text=this.evaluate(expr.arg,depth+1);
    if(expr.op==='lower')return lower(text);
    if(expr.op==='upper')return upper(text);
    if(expr.op==='trim'){let s=text;const chars=expr.args[0];while(s&&chars.includes(s[0]))s=s.slice(1);while(s&&chars.includes(s.at(-1)))s=s.slice(0,-1);return s;}
    if(expr.op==='slice'){
      // A typewriter keeps its original duration, even when translations differ
      // in length. Whole lines retain their boundaries when line counts match.
      const [start,end]=expr.args,source=expr.source;
      const point=n=>{n=Math.max(0,Math.min(source.length,n));const a=source.split('\n'),b=text.split('\n');
        if(a.length===b.length){let x=0,y=0;for(let i=0;i<a.length;i++){if(n<=x+a[i].length)return y+Math.floor((n-x)*b[i].length/Math.max(1,a[i].length));x+=a[i].length+1;y+=b[i].length+1;}}
        return Math.floor(n*text.length/Math.max(1,source.length));};
      return text.slice(point(start),point(end));
    }
    return text;
  }
  text(value){
    const raw=typeof value==='string'?value:string(value??str(''));
    if(!this.enabled||this.language==='en')return raw;
    if(value?.l10n)return this.evaluate(value.l10n);
    if(this.cache.has(raw))return this.cache.get(raw);
    const exact=this.lookup.get(raw);let result=exact?.ru;
    if(result===undefined){
      result='';for(let i=0;i<raw.length;){const match=(this.prefix.get(raw[i])??[]).find(t=>raw.startsWith(t.en,i)&&
        (!/[A-Za-z0-9]/.test(t.en[0])||i===0||!/[A-Za-z0-9]/.test(raw[i-1]))&&
        (!/[A-Za-z0-9]/.test(t.en.at(-1))||i+t.en.length===raw.length||!/[A-Za-z0-9]/.test(raw[i+t.en.length])));
        if(match){result+=match.ru;i+=match.en.length;}else result+=raw[i++];}
    }
    if(this.cache.size>4000)this.cache.clear();this.cache.set(raw,result);return result;
  }
  setLanguage(language,paint){
    if(!this.enabled||!['en','ru'].includes(language))throw Error('This game has no such language.');
    this.language=language;this.cache.clear();this.layout.reset();if(paint)this.repaint(paint);
  }
  beginFrame(p){this.base=p.pixels.slice();this.world=p.worldCommands??null;this.commands=[];p.clipLayout=null;this.layout.reset();}
  draw(p,kind,args){
    if(p.hud)this.commands.push({kind,args,state:paintState(p)});
    this.render(p,kind,args);
  }
  render(p,kind,args){
    const a=args.map((v,i)=>kind==='text'&&i===5?v:this.layout.resolve(p,v)),clip=p.clip;
    // 2.0/2.1 scripts pass TileFind's array index to both HUD functions;
    // 2.2+ passes the asset ID. Keep recorded commands in their original ABI
    // so language repaint and older checkpoints resolve the same way as draw.
    if(p.legacyHudIndices){const tile=p.tiles[a[0]];if(!tile)return;a[0]=tile.id;}
    if(this.language==='ru'&&p.clipLayout){const [x,y,w,h]=p.clipLayout.map(v=>this.layout.resolve(p,v));p.clip=[p.originX+x,p.originY+y,p.originX+x+w,p.originY+y+h];}
    try{
      if(kind==='tile'){p.hudTile(...a);return;}
      const original=typeof a[5]==='string'?a[5]:string(a[5]);a[5]=this.text(a[5]);
      const locale=this.language==='ru'&&this.fonts?.get(p.font),font=p.fonts.get(p.font),tile=p.tileIds.get(a[0]);
      if(!locale||!font||!tile||a[5]===original){p.hudText(...a);return;}
      p.fonts.set(p.font,{...font,...locale.font,id:font.id,group:font.group});p.tileIds.set(a[0],{...tile,...locale.image,frameWidth:locale.image.width});
      try{
        // Native text rectangles align glyphs; they are not font-size limits.
        // Dialog geometry comes from drawing-only expressions. Other labels may
        // grow around their original alignment anchor, up to the visible clip.
        const available=p.clip[2]-p.clip[0],dialog=args.slice(1,5).some(v=>v?.layout&&this.hasDialogLayout(v.layout));
        a[5]=this.layout.wrap(p,a[5],p.font,dialog?Math.min(available,Math.max(1,a[3])):available);
        const size=p.textSize(a[5]),align=a[6],left=a[1]+(align===0?Math.trunc((a[3]-size.w)/2):align===1?a[3]-size.w:0);
        if(size.w<=available){const shift=Math.max(p.clip[0]-p.originX-left,Math.min(0,p.clip[2]-p.originX-left-size.w));a[1]+=shift;}
        if(a[2]+p.originY+size.h>p.clip[3])a[2]=Math.max(p.clip[1]-p.originY,p.clip[3]-p.originY-size.h);
        p.hudText(...a);
      }finally{p.fonts.set(p.font,font);p.tileIds.set(a[0],tile);}
    }finally{p.clip=clip;}
  }
  hasDialogLayout(e,depth=0){return depth<128&&(e.op==='dialog'||[e.a,e.b,e.arg].some(v=>v?.layout&&this.hasDialogLayout(v.layout,depth+1)));}
  repaint(p){
    if(!this.base||this.base.length!==p.pixels.length)return;
    const saved=paintState(p);this.layout.reset();if(this.tiles?.size&&this.world?.length)p.replayWorld(this.world);else p.pixels.set(this.base);
    try{for(const c of this.commands){Object.assign(p,c.state);this.render(p,c.kind,c.args);}}finally{Object.assign(p,saved);}
  }
  capture(){return {language:this.language,base:this.base,world:this.world,commands:this.commands};}
  restore(saved){if(saved){this.language=this.enabled&&saved.language==='ru'?'ru':'en';this.base=saved.base;this.world=saved.world??null;this.commands=saved.commands??[];this.cache.clear();}}
}
