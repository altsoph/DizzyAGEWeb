// Read-only pattern analysis of compiled GS instructions. Never invoke a script.
import {gameText} from '../game-text.js';
import {analyzeCounterPickup,analyzeCounterPickups} from './collectible-counter.js';
export function collectibleAnalysisInput(game){
  const constants=Object.fromEntries([...game.env.globals].filter(([n,c])=>/^[A-Z][A-Z0-9_]*$/.test(n)&&c.value.t===1).map(([n,c])=>[n,c.value.v]));
  const functions=game.env.functions.filter(f=>f.code).map(f=>({name:f.name,params:f.params??[],code:f.code.map(({op,a,b})=>({op,a:a?.t===3?{...a,v:gameText(game,a.v)}:a,b}))}));
  return {constants,functions};
}
export function analyzeCollectibleFunction(fn,constants,context){
  const owner=context?.owner??/^(?:Action|Collide|Pickup|Use)Object_(\d+)/.exec(fn.name),links=[],globals=new Set(),locals=new Map(),stack=[],counterGoals=[];
  // Only immutable literal parameters survive a branch. Locals assigned on one
  // side of a condition must never leak into another side's reveal target.
  const parameters=new Map((fn.params??[]).map((n,i)=>[n,context?.args?.[i]??null]));
  for(let i=0;i<fn.code.length;i++)if(fn.code[i].op==='ref'&&fn.code[i].b==='local'&&fn.code[i+1]?.op!=='get')parameters.delete(fn.code[i].a);
  const ending=fn.code.some(i=>i.op==='call'&&i.a==='GameEnd');
  if(!owner&&!ending)return {links,counterGlobals:[],counterGoals,counterPickup:analyzeCounterPickup(fn,constants),counterPickups:analyzeCounterPickups(fn,constants)};
  const conditional=context?.conditional||fn.code.some(i=>i.op==='jz'||i.op==='jnz');
  const joins=new Set(fn.code.filter(i=>['jz','jnz','jmp'].includes(i.op)).map(i=>i.a));
  for(const [pc,i] of fn.code.entries()){
    if(context?.budget&&--context.budget.remaining<0)break;
    if(joins.has(pc)){stack.length=0;locals.clear();}
    if(i.op==='push')stack.push(i.a?.t===1?i.a.v:null);
    else if(i.op==='ref')stack.push({ref:i.a,scope:i.b});
    else if(i.op==='get'){const ref=stack.pop();stack.push(ref?.scope==='global'?(constants[ref.ref]??null):locals.get(ref?.ref)??parameters.get(ref?.ref)??null);}
    else if(i.op==='set'){
      const value=stack.pop(),ref=stack.pop();
      if(ref?.scope==='local')locals.set(ref.ref,value);
      else if(ref?.scope==='global')globals.add(ref.ref);
    }else if(i.op==='call'){
      const args=stack.splice(Math.max(0,stack.length-i.b),i.b);let result=null;
      if(i.a==='ObjFind'&&Number.isInteger(args[0]))result={objectId:args[0]};
      if(i.a==='PlayerGet'&&args[0]===constants.P_COINS)result={coinCounter:true};
      if(owner&&i.a==='ObjSet'&&Number.isInteger(args[0]?.objectId)&&args[1]===constants.O_DISABLE&&args[2]===0)
        links.push({targetId:args[0].objectId,triggerId:Number(owner[1]),conditional,function:fn.name});
      if(owner&&i.a==='ObjSet'&&Number.isInteger(args[0]?.objectId)&&args[1]===constants.O_CLASS&&Number.isInteger(args[2]))
        links.push({targetId:args[0].objectId,triggerId:Number(owner[1]),classId:args[2],conditional,function:fn.name});
      const helper=context?.functions?.get(i.a);
      if(owner&&helper&&context.path.length<8&&!context.path.includes(i.a)){
        const child=analyzeCollectibleFunction(helper,constants,{...context,owner,args,conditional,path:[...context.path,i.a]});
        links.push(...child.links);
      }
      stack.push(result);
    }else if(i.op==='pop')stack.pop();
    else if(i.op==='unary'){const v=stack.pop();stack.push(Number.isInteger(v)&&i.a==='-'?-v:null);}
    else if(i.op==='binary'){
      const b=stack.pop(),a=stack.pop(),goal=a?.coinCounter?b:b?.coinCounter?a:null;
      stack.push(['==','!='].includes(i.a)&&Number.isInteger(goal)&&goal>0?{goal,equal:i.a==='=='}:null);
    }else if(i.op==='jz'||i.op==='jnz'||i.op==='jmp'){
      const condition=stack.pop();
      if(ending&&i.op!=='jmp'&&condition?.goal){
        const equalJump=condition.equal===(i.op==='jnz'),equal=equalJump?i.a:pc+1,unequal=equalJump?pc+1:i.a;
        // A milestone check alone is not a completion target: only equality
        // may reach the ending, and the other branch must not reach it.
        if(reachesEnding(fn.code,equal,pc)&&!reachesEnding(fn.code,unequal,pc))counterGoals.push(condition.goal);
      }
      stack.length=0;locals.clear();
    }
    else if(i.op==='return'){stack.length=0;locals.clear();}
    else if(i.op!=='stop'&&i.op!=='nop'){stack.length=0;locals.clear();}
  }
  return {links,counterGlobals:[...globals],counterGoals};
}
function reachesEnding(code,start,guard){
  const pending=[start],seen=new Set([guard]);
  while(pending.length){
    const pc=pending.pop();if(!Number.isInteger(pc)||seen.has(pc)||!code[pc])continue;seen.add(pc);
    const i=code[pc];if(i.op==='call'&&i.a==='GameEnd')return true;
    if(i.op==='return'||i.op==='stop')continue;
    if(['jz','jnz','jmp'].includes(i.op))pending.push(i.a);
    if(i.op!=='jmp')pending.push(pc+1);
  }
  return false;
}
export function analyzeCollectibles(input){
  const steps=collectibleAnalysisSteps(input);let step;do{step=steps.next();}while(!step.done);return step.value;
}
// Worker and cancellable main-thread fallback share precisely the same analysis.
export function* collectibleAnalysisSteps(input){
  const links=[],counterGlobals=new Set(),counterGoals=new Set(),counterPickups=new Map(),functions=new Map(input.functions.map(f=>[f.name,f]));let counterPickup=null;
  for(const fn of input.functions){
    const result=analyzeCollectibleFunction(fn,input.constants,{functions,path:[fn.name],budget:{remaining:20000}});
    links.push(...result.links);for(const n of result.counterGlobals)counterGlobals.add(n);for(const n of result.counterGoals)counterGoals.add(n);
    if(result.counterPickup)counterPickup=result.counterPickup;
    for(const p of result.counterPickups??[])counterPickups.set(p.classId,p);
    yield;
  }
  return {links:[...new Map(links.map(l=>[JSON.stringify(l),l])).values()],counterGlobals:[...counterGlobals],counterPickup,counterPickups:[...counterPickups.values()],counterGoals:[...counterGoals]};
}
