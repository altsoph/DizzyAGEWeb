// GS9 values. STR contains byte-valued code units (never decoded as UTF-8).
export const NUL=0, INT=1, FLT=2, STR=3, TAB=4, REF=5, PTR=6;
export const nil=()=>({t:NUL,v:0});
export const int=v=>({t:INT,v:v|0});
export const flt=v=>({t:FLT,v:Math.fround(v)});
export const str=(v,size)=>({t:STR,v:v===null?null:String(v),size:size??(v===null?0:String(v).length+1)});
export const ptr=v=>({t:PTR,v});
export const cell=v=>({value:v??nil()});
export const ref=c=>({t:REF,v:c});
export const tab=a=>({t:TAB,v:a.length?a.map(v=>cell(v)):null});
export const value=v=> typeof v==='string'?str(v):typeof v==='number'?int(v):v??nil();
export function clone(a){
  return a.t===TAB?{t:TAB,v:a.v?.map(c=>cell(clone(c.value)))??null}:{...a};
}
export const deref=a=>a.t===REF?a.v.value:a;
export const number=a=>deref(a).v??0;
export const string=a=>{const x=deref(a);return x.t===STR?(x.v??'').split('\0')[0]:String(x.v??0);};
export function assign(c,a){
  if(a.t===NUL)return;
  if(c.value.t!==NUL && c.value.t!==a.t)throw Error(`GS9 assignment type ${c.value.t} <- ${a.t}`);
  c.value=a;
}
const bits=new DataView(new ArrayBuffer(4));
export function truth(a){
  if(a.t===FLT){bits.setFloat32(0,a.v,true);return bits.getInt32(0,true)!==0;}
  if(a.t===NUL)throw Error('GS9 NUL used as condition');
  return a.t===INT?a.v!==0:a.v!==null && a.v!==0;
}
export function cast(a,t,format){
  if(a.t===t)return clone(a);
  if(t===STR){
    if(a.t===INT){
      if(format?.includes('x') || format?.includes('X')){
        let s=(a.v>>>0).toString(16);if(format.includes('X'))s=s.toUpperCase();
        const width=Number(format.match(/\d+/)?.[0]||0);return str(s.padStart(width,format.includes('0')?'0':' '));
      }
      let s=String(a.v);const width=Number(format?.match(/\d+/)?.[0]||0);if(format?.includes('0')&&s.startsWith('-'))return str('-'+s.slice(1).padStart(Math.max(0,width-1),'0'));return str(s.padStart(width,format?.includes('0')?'0':' '));
    }
    if(a.t===FLT)return str(a.v.toFixed(6));
    if(a.t===NUL)return str(null);
  }
  if(t===INT){if(a.t===STR)return int(parseInt(string(a),format?.includes('x')?16:10)||0);const out=int(a.v);if(a.layout)out.layout={op:'cast',type:t,arg:a};return out;}
  if(t===FLT){const out=flt(a.t===STR?parseFloat(string(a))||0:a.v);if(a.layout)out.layout={op:'cast',type:t,arg:a};return out;}
  throw Error(`Unsupported GS9 cast ${a.t} -> ${t}`);
}
export function binary(op,a,b){
  if(op==='&&')return int(truth(a)&truth(b));
  if(op==='||')return int(truth(a)|truth(b));
  if(a.t!==b.t)throw Error(`GS9 ${op}: mixed types ${a.t}/${b.t}`);
  const x=a.v,y=b.v;
  if(['==','!=','<','<=','>','>='].includes(op)){
    const p=a.t===STR?(x??'').split('\0')[0]:x,q=b.t===STR?(y??'').split('\0')[0]:y;
    return int({'==':p===q,'!=':p!==q,'<':p<q,'<=':p<=q,'>':p>q,'>=':p>=q}[op]);
  }
  if(op==='+' && a.t===STR){
    const left=(x??'').split('\0')[0],right=(y??'').split('\0')[0],result=str(left+right);
    if(a.l10n||b.l10n){
      const parts=v=>v.l10n?.op==='concat'?v.l10n.parts:[v.l10n??string(v)],joined=[];
      for(const part of [...parts(a),...parts(b)]){if(part==='')continue;if(typeof part==='string'&&typeof joined.at(-1)==='string')joined[joined.length-1]+=part;else joined.push(part);}
      result.l10n={op:'concat',parts:joined};
    }
    return result;
  }
  // GSOP_ADD / gso_tabplus concatenate tables and recursively copy their values.
  // This also backs += on nested table entries (for example room audio lists).
  if(op==='+' && a.t===TAB)return tab([...(x??[]),...(y??[])].map(c=>clone(c.value)));
  if(a.t!==INT && a.t!==FLT)throw Error(`GS9 ${op}: nonnumeric operand`);
  if((op==='/' || op==='%') && y===0)throw Error('GS9 division by zero');
  const result=op==='+'?x+y:op==='-'?x-y:op==='*'?(a.t===INT?Math.imul(x,y):x*y):op==='/'?x/y:op==='%'?x%y:op==='&'?x&y:op==='|'?x|y:op==='^'?x^y:op==='<<'?x<<y:op==='>>'?x>>>y:NaN;
  const out=a.t===FLT?flt(result):int(result);
  if(a.layout||b.layout)out.layout={op:'binary',operator:op,a,b};
  return out;
}
