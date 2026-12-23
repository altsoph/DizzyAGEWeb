import {NUL,INT,FLT,STR,TAB,REF,PTR,nil,int,flt,str,ptr,cell,ref,tab,clone,assign,truth,cast,binary,number,string} from './value.js';
const types={var:NUL,int:INT,float:FLT,str:STR,tab:TAB,ref:REF,ptr:PTR};
const precedence={'||':1,'&&':2,'|':3,'^':4,'&':5,'==':6,'!=':6,'<':7,'<=':7,'>':7,'>=':7,'<<':8,'>>':8,'+':9,'-':9,'*':10,'/':10,'%':10};

export function lex(source,file='<script>'){
  const out=[];let p=0,line=1;
  const add=(kind,text,v)=>out.push({kind,text,v,file,line});
  while(p<source.length){
    let c=source[p];
    if(/\s/.test(c)){if(c==='\n')line++;p++;continue;}
    if(source.startsWith('//',p)){while(p<source.length && source[p]!=='\n')p++;continue;}
    // Native LexCommentOut accepts EOF as the end of a block comment.
    // Dizzy's Amazing Dream uses this for a trailing commented-out section.
    if(source.startsWith('/*',p)){const end=source.indexOf('*/',p+2),stop=end<0?source.length:end;line+=(source.slice(p,stop).match(/\n/g)||[]).length;p=end<0?source.length:end+2;continue;}
    if(c==='"'||c==='`'){
      const quote=c;let s='';p++;
      for(;;){
        if(p>=source.length)throw Error(`${file}:${line}: unterminated string`);
        c=source[p++];
        if(c===quote){let q=p;while(/\s/.test(source[q]??'' )&&q<source.length)q++;if(source[q]===quote){line+=(source.slice(p,q).match(/\n/g)||[]).length;p=q+1;continue;}break;}
        if(c==='\\'){const n=source[p];if(n===quote||n==='\\'){s+=n;p++;}else if(n==='n'||n==='r'||n==='t'){s+=({n:'\n',r:'\r',t:'\t'})[n];p++;}else s+=c;}
        else s+=c;
      }
      add('literal','string',str(s));continue;
    }
    if(c==="'"&&source[p+2]==="'"){add('literal','char',int(source.charCodeAt(p+1)));p+=3;continue;}
    const n=/^(?:0[xX][0-9a-fA-F]+|0[bB][01]+|\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)/.exec(source.slice(p));
    if(n){const s=n[0];add('literal',s,/[.eE]/.test(s)&&!/^0x/i.test(s)?flt(Number(s)):int(Number(s)));p+=s.length;continue;}
    // Native Flex rules match a #directive independently of the following
    // identifier: Heartland uses #defID_SCUBA2 without a separating space.
    const directive=/^#(?:ifndef|include|ifdef|scope|abort|def)/.exec(source.slice(p));
    if(directive){add('id',directive[0]);p+=directive[0].length;continue;}
    const id=/^[A-Za-z_][A-Za-z_0-9]*/.exec(source.slice(p));
    if(id){const s=id[0];if(s==='true'||s==='false')add('literal',s,int(s==='true'));else if(s==='NUL')add('literal',s,nil());else if(s==='NULL')add('literal',s,ptr(null));else if(s==='VOID')add('literal',s,str(null));else add('id',s);p+=s.length;continue;}
    const op=/^(?:>>=|<<=|\[\[|\]\]|\+\+|--|==|!=|<=|>=|&&|\|\||<<|>>|[+\-*/%&|^]=|.)/.exec(source.slice(p))[0];
    add('op',op);p+=op.length;
  }
  add('eof','<eof>');return out;
}

class Parser{
  constructor(tokens,env,legacyConditionals=false){this.tokens=tokens;this.env=env;this.i=0;this.legacyConditionals=legacyConditionals;}
  peek(n=0){return this.tokens[this.i+n]??this.tokens.at(-1);}
  is(s){return this.peek().text===s;}
  take(s){if(this.is(s)){this.i++;return true;}return false;}
  next(){return this.tokens[this.i++];}
  expect(s){const t=this.next();if(t.text!==s)throw Error(`${t.file}:${t.line}: expected ${s}, got ${t.text}`);return t;}
  node(k,extra={}){return {k,loc:this.peek(),...extra};}
  list(end){const a=[];if(!this.is(end)){do{a.push(this.expr());}while(this.take(','));}this.expect(end);return a;}
  expr(min=0){
    const t=this.next();let a;
    if(t.kind==='literal')a={k:'lit',v:t.v};
    else if(t.text==='('){
      if(Object.hasOwn(types,this.peek().text)&&this.peek().text!=='var'&&(this.peek(1).text===')'||this.peek(1).kind==='literal')){
        const type=types[this.next().text];const format=this.peek().kind==='literal'?string(this.next().v):undefined;this.expect(')');a={k:'cast',type,format,a:this.expr(11)};
      }else{a=this.expr();this.expect(')');}
    }else if(t.text==='{')a={k:'table',a:this.list('}')};
    else if(['-','!','~','&','*','?'].includes(t.text))a={k:'un',op:t.text,a:this.expr(['&','*','?'].includes(t.text)&&!this.legacyConditionals?12:11)};
    else if(t.kind==='id'){
      if(this.take('('))a={k:'call',name:t.text,args:this.list(')')};
      else a={k:'name',name:t.text};
    }else throw Error(`${t.file}:${t.line}: unexpected expression ${t.text}`);
    a.loc=t;
    for(;;){
      if(this.take('[')){a={k:'index',a,index:this.expr(),loc:t};this.expect(']');continue;}
      if(this.take('[[')){a={k:'byte',a,index:this.expr(),loc:t};this.expect(']]');continue;}
      // Native gsparser.y gives ?: no precedence. Yacc therefore shifts it
      // even inside arithmetic/unary operands, and both arms consume a full
      // expression. In GS9, text + flag ? a : b means text + (flag ? a : b).
      // Reference/typeof operands are restricted to native var, not expr.
      if(!this.legacyConditionals&&min<12&&this.take('?')){const b=this.expr();this.expect(':');a={k:'ternary',a,b,c:this.expr(),loc:t};continue;}
      const op=this.peek().text,prec=precedence[op];
      if(prec===undefined||prec<min)break;
      this.next();a={k:'bin',op,a,b:this.expr(prec+1),loc:t};
    }
    if(this.legacyConditionals&&min===0&&this.take('?')){const b=this.expr();this.expect(':');a={k:'ternary',a,b,c:this.expr(),loc:t};}
    return a;
  }
  assignment(){
    const a=this.expr();const op=this.peek().text;
    if(['=','+=','-=','*=','/=','%=','&=','|=','^=','<<=','>>=','++','--'].includes(op)){
      this.next();return {k:'assign',a,op,b:op==='++'||op==='--'?{k:'lit',v:int(1)}:this.expr(),loc:a.loc};
    }
    return {k:'expression',a,loc:a.loc};
  }
  statement(){
    const loc=this.peek();let s;
    if(this.take(';'))return {k:'block',a:[],loc};
    if(this.take('{')){const a=[];while(!this.take('}'))a.push(this.statement());return {k:'block',a,loc};}
    if(this.take('if')){this.expect('(');const a=this.expr();this.expect(')');const b=this.statement();return {k:'if',a,b,c:this.take('else')?this.statement():null,loc};}
    if(this.take('while')){this.expect('(');const a=this.expr();this.expect(')');return {k:'while',a,b:this.statement(),loc};}
    if(this.take('do')){const b=this.statement();this.expect('while');this.expect('(');const a=this.expr();this.expect(')');this.take(';');return {k:'do',a,b,loc};}
    if(this.take('for')){this.expect('(');const a=this.assignment();this.expect(';');const b=this.expr();this.expect(';');const c=this.assignment();this.expect(')');return {k:'for',a,b,c,d:this.statement(),loc};}
    if(this.take('return')){s={k:'return',a:this.is(';')?null:this.expr(),loc};}
    else if(this.take('goto'))s={k:'goto',name:this.next().text,loc};
    else if(['stop','breakpoint','break','continue'].includes(loc.text)){this.next();s={k:loc.text,loc};}
    else if(this.peek(1).text===':'){this.next();this.next();return {k:'label',name:loc.text,loc};}
    else s=this.assignment();
    this.expect(';');return s;
  }
  program(){
    while(this.peek().kind!=='eof'){
      if(this.take(';'))continue;
      if(this.take('#include')){this.env.compileFile(string(this.next().v));continue;}
      if(this.take('#def')){
        const name=this.next();if(name.kind!=='id')throw Error(`${name.file}:${name.line}: expected #def identifier`);
        // Native defobj may be empty (GS_NUL); newlines do not delimit it.
        let v=nil();
        if(this.take('-')){
          const t=this.next();if(t.kind!=='literal'||![INT,FLT].includes(t.v.t))throw Error(`${t.file}:${t.line}: expected numeric #def value for ${name.text}`);
          v=t.v.t===INT?int(-t.v.v):flt(-t.v.v);
        }else if(this.peek().kind==='literal')v=clone(this.next().v);
        this.env.defineDirective(name.text,v);continue;
      }
      if(this.take('#scope')){this.next();continue;}
      if(this.take('func')){
        const name=this.next().text;
        if(!this.take('(')){this.env.declare(name);while(this.take(','))this.env.declare(this.next().text);this.take(';');continue;}
        const params=[];if(!this.is(')'))do{params.push(this.next().text);}while(this.take(','));this.expect(')');
        const body=this.statement();this.env.defineFunction(name,params,body);continue;
      }
      if(Object.hasOwn(types,this.peek().text)){
        const type=types[this.next().text];do{this.env.define(this.next().text,{t:type,v:type===STR||type===TAB||type===REF||type===PTR?null:0});}while(this.take(','));this.take(';');continue;
      }
      throw Error(`${this.peek().file}:${this.peek().line}: unsupported top-level ${this.peek().text}`);
    }
  }
}

class Compiler{
  constructor(env,params){this.env=env;this.params=params;this.code=[];this.labels=new Map();this.fix=[];this.loops=[];this.locals=new Set(params);}
  emit(op,a,b){this.code.push({op,a,b,loc:this.loc});return this.code.length-1;}
  patch(i,to=this.code.length){this.code[i].a=to;}
  reference(n){
    if(n.k==='name'){
      const scope=this.locals.has(n.name)?'local':this.env.globals.has(n.name)?'global':'local';if(scope==='local')this.locals.add(n.name);this.emit('ref',n.name,scope);
    }else if(n.k==='index'){this.reference(n.a);this.expr(n.index);this.emit('index');}
    else if(n.k==='un'&&n.op==='*'){this.reference(n.a);this.emit('get');}
    else if(n.k==='call'&&n.name==='var'){this.expr(n.args[0]);this.emit('globalref');}
    else throw Error(`Not a GS9 variable: ${n.k}`);
  }
  expr(n){
    if(!n){this.emit('push',nil());return;}this.loc=n.loc??this.loc;
    switch(n.k){
      case 'lit':this.emit('push',n.v);break;
      case 'name':case 'index':this.reference(n);this.emit('get');break;
      case 'byte':this.reference(n.a);this.expr(n.index);this.emit('byte');break;
      case 'table':for(const x of n.a)this.expr(x);this.emit('table',n.a.length);break;
      case 'cast':this.expr(n.a);this.emit('cast',n.type,n.format);break;
      case 'un':
        if(n.op==='&')this.reference(n.a);
        else if(n.op==='*'){this.reference(n);this.emit('get');}
        else if(n.op==='?'){this.reference(n.a);this.emit('typeof');}
        else{this.expr(n.a);this.emit('unary',n.op);}break;
      case 'bin':this.expr(n.a);this.expr(n.b);this.emit('binary',n.op);break;
      case 'ternary':{this.expr(n.a);const f=this.emit('jz');this.expr(n.b);const end=this.emit('jmp');this.patch(f);this.expr(n.c);this.patch(end);break;}
      case 'call':
        if(n.name==='sizeof'||n.name==='typeof'){this.reference(n.args[0]);this.emit(n.name);}
        else if(n.name==='var'){this.reference(n);this.emit('get');}
        else {for(const a of n.args)this.expr(a);if(!['str','tab','call'].includes(n.name))this.env.declare(n.name);this.emit('call',n.name,n.args.length);}break;
      default:throw Error(`Cannot compile expression ${n.k}`);
    }
  }
  statement(n){
    this.loc=n.loc;switch(n.k){
      case 'block':for(const a of n.a)this.statement(a);break;
      case 'expression':this.expr(n.a);this.emit('pop');break;
      case 'assign':
        if(n.a.k==='byte'){this.reference(n.a.a);this.expr(n.a.index);this.expr(n.b);this.emit('setbyte');break;}
        this.reference(n.a);if(n.op!=='='){this.reference(n.a);this.emit('get');}
        this.expr(n.b);if(n.op!=='=')this.emit('binary',n.op==='++'?'+':n.op==='--'?'-':n.op.slice(0,-1));this.emit('set');break;
      case 'if':{this.expr(n.a);const f=this.emit('jz');this.statement(n.b);if(n.c){const end=this.emit('jmp');this.patch(f);this.statement(n.c);this.patch(end);}else this.patch(f);break;}
      case 'while':case 'for':case 'do':{
        if(n.k==='for')this.statement(n.a);
        const start=this.code.length,loop={breaks:[],continues:[]};this.loops.push(loop);
        let end;
        if(n.k!=='do'){this.expr(n.k==='for'?n.b:n.a);end=this.emit('jz');}
        this.statement(n.k==='for'?n.d:n.b);
        const next=this.code.length;for(const i of loop.continues)this.patch(i,next);
        if(n.k==='for')this.statement(n.c);
        if(n.k==='do'){this.expr(n.a);this.emit('jnz',start);}else this.emit('jmp',start);
        if(end!==undefined)this.patch(end);for(const i of loop.breaks)this.patch(i);this.loops.pop();break;
      }
      case 'break':case 'continue':{const loop=this.loops.at(-1);if(!loop)throw Error(`${n.k} outside loop`);loop[n.k==='break'?'breaks':'continues'].push(this.emit('jmp'));break;}
      case 'return':this.expr(n.a);this.emit('return');break;
      case 'stop':this.emit('stop');break;
      case 'breakpoint':this.emit('nop');break;
      case 'label':this.labels.set(n.name,this.code.length);break;
      case 'goto':this.fix.push([this.emit('jmp'),n.name]);break;
      default:throw Error(`Cannot compile statement ${n.k}`);
    }
  }
  finish(body){this.statement(body);this.emit('push',nil());this.emit('return');for(const [i,name]of this.fix){if(!this.labels.has(name))throw Error(`Unknown label ${name}`);this.patch(i,this.labels.get(name));}return this.code;}
}

export class GSEnvironment{
  constructor(read){this.read=read;this.globals=new Map();this.globalNames=[];this.functions=[];this.ids=new Map();this.files=[];this.compiling=new Set();}
  define(name,v){if(!this.globals.has(name))this.globalNames.push(name);this.globals.set(name,cell(clone(v)));}
  defineDirective(name,v){
    if(this.ids.has(name))throw Error(`GS9 #def redeclaration of function ${name}`);
    const existing=this.globals.get(name);
    if(!existing){this.define(name,v);return;}
    if(v.t===NUL)return;
    if(existing.value.t!==NUL&&existing.value.t!==v.t)throw Error(`GS9 #def type mismatch for ${name}`);
    // Preserve the cell for existing references, as native CompileDir does.
    if(v.t===PTR){if(existing.value.t===NUL)existing.value=ptr(null);return;}
    existing.value=clone(v);
  }
  declare(name){if(!this.ids.has(name)){this.ids.set(name,this.functions.length);this.functions.push({name});}return this.ids.get(name);}
  native(name,fn){const id=this.declare(name);this.functions[id]={name,native:fn};}
  defineFunction(name,params,body){const id=this.declare(name),c=new Compiler(this,params);const code=c.finish(body);this.functions[id]={name,params,code,locals:[...c.locals],gsConditionalVersion:1};}
  compileFile(name){name=name.replaceAll('\\','/').toLowerCase();if(this.compiling.has(name))throw Error(`Recursive include ${name}`);this.compiling.add(name);try{this.compile(this.read(name),name);this.files.push(name);}finally{this.compiling.delete(name);}}
  compile(source,file='<dynamic>'){const tokens=lex(source,file);if(this.localization?.enabled)for(const t of tokens)if(t.v?.t===STR)t.v=this.localization.tag(t.v);new Parser(tokens,this).program();}
  invoke(name,args=[]){
    const vm=new GSVM(this);vm.start(name,args);vm.run();
    // Native gs_runfn recovers the synchronous call stack on GSE_STOPPED
    // and returns NUL. DizzyAGE discards that result; it does not suspend
    // the game or resume this callback alongside the separate latent VM.
    // Keep real execution errors fatal: vm.run() still throws those.
    return vm.frames.length?nil():vm.result;
  }
}

// Checkpoints contain compiled functions. Upgrade only bytecode that can be
// reproduced exactly from the cached source with the previous parser. Keep
// function IDs, globals and already suspended frames intact (as for a dynamic
// function redefinition); newly invoked functions use the corrected grammar.
export function upgradeSavedConditionals(env,read){
  const sources=new Map();
  const signature=fn=>JSON.stringify([fn.params,fn.locals,fn.code.map(({op,a,b})=>[op,a,b])],(_key,value)=>
    typeof value==='number'&&(!Number.isFinite(value)||Object.is(value,-0))?{$number:Object.is(value,-0)?'-0':String(value)}:value);
  for(let id=0;id<env.functions.length;id++){
    const fn=env.functions[id];if(!fn.code||fn.gsConditionalVersion===1)continue;
    const file=fn.code.find(i=>i.loc?.file)?.loc.file;if(!file)continue;
    if(!sources.has(file)){
      let tokens=null;
      try{const source=read(file);if(typeof source==='string'&&source.includes('?')){tokens=lex(source,file);if(env.localization?.enabled)for(const t of tokens)if(t.v?.t===STR)t.v=env.localization.tag(t.v);}}catch{}
      sources.set(file,tokens);
    }
    const tokens=sources.get(file);if(!tokens)continue;
    for(let i=0;i<tokens.length-2;i++){
      if(tokens[i].text!=='func'||tokens[i+1].text!==fn.name||tokens[i+2].text!=='(')continue;
      let open=i+3;while(open<tokens.length&&!['{',';'].includes(tokens[open].text))open++;
      if(tokens[open]?.text!=='{')continue;
      let end=open,depth=0;
      do{if(tokens[end].text==='{')depth++;if(tokens[end].text==='}')depth--;end++;}while(depth&&end<tokens.length);
      if(depth)continue;
      const part=[...tokens.slice(i,end),tokens.at(-1)];
      if(!part.some(t=>t.text==='?'))continue;
      const compile=legacy=>{
        const isolated=new GSEnvironment();
        for(const instruction of fn.code)if(instruction.op==='ref'&&instruction.b==='global')isolated.define(instruction.a,nil());
        new Parser(part,isolated,legacy).program();return isolated.functions[isolated.ids.get(fn.name)];
      };
      try{
        if(signature(compile(true))!==signature(fn))continue;
        const corrected=compile(false);
        if(signature(corrected)!==signature(fn))env.functions[id]=corrected;
        break;
      }catch{} // Unavailable/redefined/dynamic source keeps its saved bytecode.
    }
  }
}

export class GSVM{
  constructor(env){this.env=env;this.frames=[];this.stack=[];this.result=nil();this.instructions=0;}
  start(name,args=[]){this.frames=[];this.stack=[];this.result=nil();this.call(name,args);}
  call(name,args){
    if(name==='str'||name==='tab'){
      const n=number(args[0]);if(n<0||n>16e6)throw Error('Invalid allocation');this.stack.push(name==='str'?str(n?'\0'.repeat(n):null,n):n?tab(Array.from({length:n},nil)):{t:TAB,v:null});return;
    }
    if(name==='call'){const id=number(args.at(-1));return this.call(id,args.slice(0,-1));}
    const id=typeof name==='number'?name:this.env.ids.get(name);const fn=this.env.functions[id];
    if(!fn)throw Error(`Unknown GS9 function ${name}`);
    if(fn.native){const ret=fn.native(args,this)??nil();if(this.frames.length)this.stack.push(ret);else this.result=ret;return;}
    if(!fn.code)throw Error(`Undefined GS9 function ${fn.name}`);
    if(args.length>fn.params.length)throw Error(`${fn.name}: too many arguments`);
    if(this.frames.length>=1024)throw Error('GS9 call stack overflow');
    const locals=new Map(fn.locals.map(n=>[n,cell()]));fn.params.forEach((n,i)=>locals.set(n,cell(args[i]??nil())));
    this.frames.push({fn,pc:0,locals,base:this.stack.length});
  }
  run(budget){
    let steps=0,limit=budget??2000000;
    try{
      while(this.frames.length){
        if(++steps>limit){
          // Hosts may grant bounded extra work for large save/load operations.
          // An explicit caller budget stays strict. No synthetic stop/tick is
          // inserted: a finite native script still completes in the same tick.
          if(budget===undefined)limit=Math.max(limit,this.env.extendedInstructionBudget?.()??0);
          if(steps>limit)throw Error('GS9 instruction budget exceeded (possible infinite loop)');
        }
        const f=this.frames.at(-1),i=f.fn.code[f.pc++],s=this.stack;this.current=i;
        const pop=()=>{if(!s.length)throw Error('GS9 stack underflow');return s.pop();};
        switch(i.op){
          case 'push':s.push(clone(i.a));break;
          case 'ref':{const c=(i.b==='global'?this.env.globals:f.locals).get(i.a);if(!c)throw Error(`Missing variable ${i.a}`);s.push(ref(c));break;}
          case 'get':{const r=pop();if(r.t!==REF||!r.v)throw Error('GS9 invalid reference');s.push(clone(r.v.value));break;}
          case 'set':{const v=pop(),r=pop();if(r.t!==REF)throw Error('GS9 invalid assignment');assign(r.v,v);break;}
          case 'globalref':{const id=number(pop()),c=this.env.globals.get(this.env.globalNames[id]);if(!c)throw Error('Invalid global ID');s.push(ref(c));break;}
          case 'index':{const idx=pop(),r=pop();if(r.t!==REF||r.v.value.t!==TAB)throw Error('Index of non-table');if(idx.t!==INT)throw Error('GS9 table index must be INT');const table=r.v.value.v,n=number(idx);if(n<0||!table?.[n])throw Error(`GS9 table index ${n}`);s.push(ref(table[n]));break;}
          case 'byte':{const n=number(pop()),r=pop();const t=r.v.value;if(t.t!==STR||n<0||n>=(t.size??0))throw Error('GS9 byte index');const b=t.v?.charCodeAt(n)||0;s.push(int(b>=128?b-256:b));break;}
          case 'setbyte':{const v=number(pop())&255,n=number(pop()),r=pop(),t=r.v.value;if(t.t!==STR||n<0||n>=(t.size??0))throw Error('GS9 byte assignment');t.v=t.v.slice(0,n)+String.fromCharCode(v)+t.v.slice(n+1);delete t.l10n;break;}
          case 'table':s.push(tab(s.splice(s.length-i.a,i.a)));break;
          case 'cast':s.push(cast(pop(),i.a,i.b));break;
          case 'binary':{const b=pop(),a=pop();s.push(binary(i.a,a,b));break;}
          case 'unary':{const a=pop(),v=i.a==='!'?int(!truth(a)):i.a==='~'?int(~number(a)):a.t===FLT?flt(-a.v):int(-a.v);if(a.layout&&i.a!=='!')v.layout={op:'unary',operator:i.a,arg:a};s.push(v);break;}
          case 'typeof':s.push(int(pop().v.value.t));break;
          case 'sizeof':{const a=pop().v.value;s.push(int(a.t===STR?(a.size??0):a.t===TAB?(a.v?.length??0):0));break;}
          case 'pop':pop();break;
          case 'jz':if(!truth(pop()))f.pc=i.a;break;
          case 'jnz':if(truth(pop()))f.pc=i.a;break;
          case 'jmp':f.pc=i.a;break;
          case 'call':{const args=s.splice(s.length-i.b,i.b);this.call(i.a,args);break;}
          case 'return':{const ret=pop();s.length=f.base;this.frames.pop();if(this.frames.length)s.push(ret);else this.result=ret;break;}
          case 'stop':this.instructions+=steps;return;
          case 'nop':break;
          default:throw Error(`Unknown instruction ${i.op}`);
        }
        if(s.length>1024)throw Error('GS9 value stack overflow');
      }
      this.instructions+=steps;
    }catch(error){const where=this.frames.slice().reverse().map(f=>{const l=f.fn.code[Math.max(0,f.pc-1)]?.loc;return `${f.fn.name} (${l?.file}:${l?.line})`;}).join('\n  at ');throw Error(`${error.message}\n  at ${where}`,{cause:error});}
  }
}
