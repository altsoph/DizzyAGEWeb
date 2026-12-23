// Recognize independent +1 pickup counters conservatively; never run scripts.
// Other pickup implementations retain ordinary event tracking and unknown states.
export function analyzeCounterPickup(fn,constants){
  return analyzeCounterPickups(fn,constants).find(p=>p.playerCounter===constants.P_COINS)??null;
}
export function analyzeCounterPickups(fn,constants){
  if(!/^(?:Do)?PickupObject$/.test(fn.name))return [];
  const code=fn.code,is=(n,op,a)=>code[n]?.op===op&&(a===undefined||code[n].a===a);
  let objectArg,classLocal;
  for(let i=0;i<code.length-6;i++){
    if(is(i,'ref')&&code[i].b==='local'&&is(i+1,'ref')&&code[i+1].b==='local'&&is(i+2,'get')&&is(i+3,'ref','O_CLASS')&&is(i+4,'get')&&is(i+5,'call','ObjGet')&&code[i+5].b===2&&is(i+6,'set')){
      classLocal=code[i].a;objectArg=code[i+1].a;break;
    }
  }
  if(!classLocal)return [];
  const profiles=[];
  for(let i=0;i<code.length-5;i++){
    if(!(is(i,'ref',classLocal)&&is(i+1,'get')))continue;
    const literal=is(i+2,'push'),classId=literal?code[i+2].a?.v:constants[code[i+2]?.a],cmp=i+(literal?3:4);
    if(!Number.isInteger(classId)||(!literal&&!(is(i+2,'ref')&&is(i+3,'get')))||!is(cmp,'binary','==')||!is(cmp+1,'jz'))continue;
    const end=code[cmp+1].a;if(!Number.isInteger(end)||end<=cmp+2||end>code.length)continue;
    const body=code.slice(cmp+2,end),locals=new Map(),stack=[];let removed=0,increased=0,playerCounter;
    for(const ins of body){
      if(ins.op==='push')stack.push(ins.a?.t===1?ins.a.v:null);
      else if(ins.op==='ref')stack.push({ref:ins.a,scope:ins.b});
      else if(ins.op==='get'){const ref=stack.pop();stack.push(ref?.scope==='global'?constants[ref.ref]??null:locals.get(ref?.ref)??{arg:ref?.ref});}
      else if(ins.op==='set'){const value=stack.pop(),ref=stack.pop();if(ref?.scope==='local')locals.set(ref.ref,value);else break;}
      else if(ins.op==='binary'){const b=stack.pop(),a=stack.pop();stack.push(ins.a==='+'&&a?.counter!==undefined&&b===1?{increment:a.counter}:null);}
      else if(ins.op==='pop')stack.pop();
      else if(ins.op==='call'){
        const args=stack.splice(Math.max(0,stack.length-ins.b),ins.b);let value=null;
        // Energy and lives are consumable stats, not collectible counters.
        if(ins.a==='PlayerGet'&&Number.isInteger(args[0])&&(args[0]===constants.P_COINS||args[0]===constants.P_GEMS||args[0]>=(constants.P_USER??64)))value={counter:args[0]};
        if(ins.a==='ObjSet'&&args[0]?.arg===objectArg&&args[1]===constants.O_DISABLE&&args[2]===1)removed++;
        if(ins.a==='PlayerSet'&&args[0]===args[1]?.increment){increased++;playerCounter=args[0];}
        stack.push(value);
      }else break; // Do not infer side effects through branches or loops.
    }
    if(removed!==1||increased!==1)continue;
    let label='',total;
    for(let j=0;j<body.length-4;j++){
      if(body[j].op==='ref'&&locals.get(body[j].a)?.increment===playerCounter&&body[j+1].op==='get'&&body[j+2].op==='ref'&&body[j+3].op==='get'&&body[j+4].op==='binary'&&body[j+4].a==='=='){
        const n=constants[body[j+2].a];if(Number.isInteger(n)&&n>0)total=n;
      }
    }
    for(let j=0;j<body.length-1;j++){
      const a=body[j],b=body[j+1];if(a.op!=='push'||a.a?.t!==3||b.op!=='call'||b.a!=='OpenDialogMessage'||b.b!==1)continue;
      const text=a.a.v.replace(/\{[aAcCfFtT]:[^}]*\}/g,'').replace(/\s+/g,' ').trim();
      const match=/^(?:YOU (?:HAVE )?(?:FOUND|COLLECTED) ALL (?:THE )?(?:\d+ )?|(?:ТЫ НАШ[ЕЁ]Л|ВЫ НАШЛИ|ТЫ СОБРАЛ|ВЫ СОБРАЛИ) ВСЕ )([\p{L}][\p{L} '\-]{0,47})[.!]?$/iu.exec(text);
      if(match)label=match[1].trim();
    }
    profiles.push({classId,playerCounter,perItem:1,label,...(total?{total}:{})});
  }
  return profiles;
}
