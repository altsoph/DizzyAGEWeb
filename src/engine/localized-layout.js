import {C} from './abi.js';
import {int,flt,binary,cast,string,clone} from './value.js';

// These values carry a second, drawing-only expression. Their .v remains the
// original GS result: branch decisions, timers, saves and physics never use it.
export class LocalizedLayout{
  constructor(localization){this.localization=localization;this.dialogs=new WeakMap();this.dialogResults=new WeakMap();this.values=new WeakMap();}
  reset(){this.dialogResults=new WeakMap();this.values=new WeakMap();}
  measure(p,text,key){
    const result=int(p.textSize(string(text))[key]);
    if(this.localization.enabled)result.layout={op:'measure',font:p.font,text:clone(text),key};
    return result;
  }
  size(p,text,fontId,translated=true){
    const font=p.fonts.get(fontId),locale=translated&&this.localization.fonts?.get(fontId),old=p.font;
    if(!font)return {w:0,h:0,c:0,r:0};
    p.font=fontId;if(locale)p.fonts.set(fontId,{...font,...locale.font});
    try{return p.textSize(text);}finally{p.font=old;p.fonts.set(fontId,font);}
  }
  dialogValue(r,index,property){
    const d=r.dialogs[index],result=int(d?.data[property]??0);
    if(!d||!this.localization.enabled||![C.DLG_X,C.DLG_Y,C.DLG_W,C.DLG_H].includes(property))return result;
    const text=d.textValue??{t:3,v:d.text,size:d.text.length+1},rect=Array.from(d.data.slice(C.DLG_X,C.DLG_H+1)),font=d.data[C.DLG_FONT];
    const bounds=[8-r.paint.originX-r.g[C.G_VIEWX],8-r.paint.originY-r.g[C.G_VIEWY],r.paint.width-16,r.paint.height-16];
    let cached=this.dialogs.get(d);
    const key=JSON.stringify([rect,font,text,bounds]);
    if(cached?.key!==key){cached={key,descriptor:{rect,font,text:clone(text),bounds}};this.dialogs.set(d,cached);}
    result.layout={op:'dialog',dialog:cached.descriptor,property:property-C.DLG_X};return result;
  }
  // Preserve authored line breaks and markup. Only overlong lines wrap; glyphs
  // always retain the bitmap font's original size, including menu highlights.
  wrap(p,text,fontId,width){
    if(width<=0)return text;
    const measure=s=>this.size(p,s,fontId).w;
    return text.split('\n').map(line=>{
      if(measure(line)<=width)return line;
      const tokens=line.match(/\{[aAcCfFtT]:[^}]*\}|\s+|[^\s{]+|\{/g)??[],rows=[];let current='';
      for(const token of tokens){
        if(/^\{[aAcCfFtT]:/.test(token)){current+=token;continue;}
        if(/^\s+$/.test(token)){current+=token;continue;}
        if(measure(current+token)>width&&current.replace(/\{[^}]*\}/g,'').trim()){rows.push(current.trimEnd());current='';}
        if(measure(token)<=width){current+=token;continue;}
        for(const c of token){if(measure(current+c)>width&&current.replace(/\{[^}]*\}/g,'')){rows.push(current.trimEnd());current='';}current+=c;}
      }
      if(current||!rows.length)rows.push(current.trimEnd());return rows.join('\n');
    }).join('\n');
  }
  dialog(p,d){
    if(this.dialogResults.has(d))return this.dialogResults.get(d);
    const source=string(d.text),translated=this.localization.text(d.text),[x,y,w,h]=d.rect;
    if(source===translated){this.dialogResults.set(d,d.rect);return d.rect;}
    const en=this.size(p,source,d.font,false),ru=this.size(p,translated,d.font),[left,top,maxW,maxH]=d.bounds;
    const padW=Math.max(0,w-en.w),padH=Math.max(0,h-en.h),width=Math.min(maxW,Math.max(w,ru.w+padW));
    const wrapped=this.wrap(p,translated,d.font,Math.max(1,width-padW)),height=Math.min(maxH,Math.max(h,this.size(p,wrapped,d.font).h+padH));
    const nx=Math.max(left,Math.min(left+maxW-width,x+Math.trunc((w-width)/2)));
    const ny=Math.max(top,Math.min(top+maxH-height,y+Math.trunc((h-height)/2)));
    const result=[nx,ny,width,height];this.dialogResults.set(d,result);return result;
  }
  resolve(p,value,depth=0){
    if(typeof value==='number')return value;
    if(!value?.layout||this.localization.language==='en'||depth>128)return value?.v??value;
    if(this.values.has(value))return this.values.get(value);
    const e=value.layout,resolve=v=>this.resolve(p,v,depth+1),operand=v=>({t:v.t,v:resolve(v)});let n=value.v;
    try{
      if(e.op==='measure')n=this.size(p,this.localization.text(e.text),e.font)[e.key];
      else if(e.op==='dialog')n=this.dialog(p,e.dialog)[e.property];
      else if(e.op==='binary')n=binary(e.operator,operand(e.a),operand(e.b)).v;
      else if(e.op==='cast')n=cast(operand(e.arg),e.type).v;
      else if(e.op==='unary')n=e.operator==='~'?~resolve(e.arg):value.t===2?flt(-resolve(e.arg)).v:int(-resolve(e.arg)).v;
    }catch{/* A presentation expression cannot stop the game's VM. */}
    if(!Number.isFinite(n))n=value.v;this.values.set(value,n);return n;
  }
}
