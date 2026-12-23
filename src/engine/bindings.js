import {C,NATIVE_NAMES} from './abi.js';
import {NUL,INT,FLT,STR,TAB,REF,PTR,nil,int,flt,str,ptr,tab,cell,clone,deref,number,string,assign} from './value.js';
import {bytesToString,stringToBytes,normalize} from './assets.js';
import {KEY_CODES,asciiForCode,codeForAscii} from './input.js';
import {websiteURL} from './shell.js';
import {SCROLL_CONSTANTS} from './display.js';
import {COLLECTIBLE_BINDINGS} from './collectibles.js';

export function installBindings(r){
  const e=r.env,p=r.paint,g=r.g,vfs=r.vfs,bindings=new Map();
  const bind=(name,fn)=>bindings.set(name,COLLECTIBLE_BINDINGS.has(name)?(args,vm)=>{
    const tracker=r.collectibles;let event;
    try{event=tracker?.before(name,args,vm);}catch(error){tracker?.fail(error);}
    const result=fn(args,vm);
    try{tracker?.after(name,args,result,event);}catch(error){tracker?.fail(error);}
    return result;
  }:fn);
  for(const [name,value] of Object.entries(SCROLL_CONSTANTS))e.define(name,int(value));
  const raw=a=>a?.t===STR?string(a):a?.v??0;
  const fn=(name,func)=>bind(name,a=>{const result=func(...a.map(raw));return typeof result==='string'?r.localization.tag(str(result)):typeof result==='number'||typeof result==='boolean'?int(result):result??nil();});
  const put=(a,v)=>{if(a?.t!==REF)throw Error('Expected GS9 reference');assign(a.v,v);};
  const set=(array,i,v)=>{if(i>=0&&i<array.length)array[i]=v;};
  for(const [n,v]of Object.entries({PI:Math.PI,PI2:Math.PI*2,DEG2RAD:Math.fround(Math.PI)/180,RAD2DEG:180/Math.fround(Math.PI)}))e.define(n,flt(v));
  for(const [n,v]of Object.entries({MB_ABORTRETRYIGNORE:2,MB_OK:0,MB_OKCANCEL:1,MB_RETRYCANCEL:5,MB_YESNO:4,MB_YESNOCANCEL:3,MB_ICONEXCLAMATION:48,MB_ICONQUESTION:32,MB_ICONERROR:16,MB_SYSTEMMODAL:4096,IDABORT:3,IDCANCEL:2,IDIGNORE:5,IDNO:7,IDOK:1,IDRETRY:4,IDYES:6,...C}))e.define(n,int(v));

  fn('GameFrame',()=>r.frame);
  // Match gs_cktype: an undefined newer-engine constant is NUL, not slot 0.
  // Coercing it to zero lets viewport writes corrupt G_FPS (Ring of Zaks).
  bind('GameGet',a=>int(a[0]?.t===INT?(g[a[0].v]??0):0));
  bind('GameSet',a=>{if(a[0]?.t===INT&&a[1]?.t===INT)set(g,a[0].v,a[1].v);});
  fn('GameCommand',v=>{r.command=v;});fn('GameSetName',v=>{r.title=v;});fn('MapLoad',name=>r.loadMap(name));
  for(const [label,array]of [['Density',r.density],['Color',r.materialColors]]){fn('MaterialGet'+label,i=>array[i]??0);fn('MaterialSet'+label,(i,v)=>set(array,i,v));}
  for(const [name,density]of [['MaterialRead',false],['MaterialDensityRead',true]])fn(name,(x,y,w,h)=>{let mask=0;for(let yy=y;yy<y+h;yy++)for(let xx=x;xx<x+w;xx++){const mat=r.materialAt(xx,yy);mask|=1<<(density?r.density[mat]:mat);}return mask;});
  fn('MaterialCheckFree',(x1,y1,x2,y2)=>r.player.free(x1,y1,x2,y2));
  fn('MaterialGetFreeDist',(x1,y1,x2,y2,dir,hard)=>{if(dir!==0&&dir!==1)throw Error('MaterialGetFreeDist: unsupported direction');for(let i=0;i<y2-y1;i++){const y=dir?y2-1-i:y1+i;for(let x=x1;x<x2;x++){const d=r.density[r.materialAt(x,y)];if(hard?d===2:d!==0)return i;}}return y2-y1;});
  fn('TileLoad',(path,group=0)=>p.loadTiles(path,group));fn('TileUnload',(group=0)=>p.unloadTiles(group));fn('TileCount',()=>p.tiles.length);fn('TileFind',id=>p.tiles.findIndex(t=>t.id===id));
  fn('TileGet',(idx,prop)=>{const t=p.tiles[idx];if(!t)return 0;return prop===C.TILE_ID?t.id:prop===C.TILE_W?t.width:prop===C.TILE_H?t.height:prop===C.TILE_FRAMES?t.frames:prop===C.TILE_NAME?t.name:0;});
  fn('FontLoad',(path,group=0)=>p.loadFonts(path,group));fn('FontUnload',(group=0)=>{for(const [id,f]of p.fonts)if(f.group===group)p.fonts.delete(id);});
  fn('ScrGetHandlerData',i=>r.handlerData[i]??0);fn('ScrSetHandlerData',(i,v)=>set(r.handlerData,i,v));fn('ScrGetRequest',()=>r.request);fn('ScrGetRunning',()=>r.running);fn('ScrRequest',id=>{r.request=id;});fn('ScrKillLatent',()=>{r.kill=1;});
  for(const kind of ['Obj','Brush']){const list=()=>kind==='Obj'?r.map.objects:r.map.brushes,hash=()=>kind==='Obj'?r.map.objectIds:r.map.brushIds;
    fn(kind+'Count',()=>list().length);fn(kind+'Find',id=>hash().get(id)??-1);fn(kind+'Get',(idx,prop)=>list()[idx]?.[prop]??0);fn(kind+'Set',(idx,prop,v)=>{if(list()[idx])set(list()[idx],prop,v);});}
  bind('ObjGetName',a=>clone(r.map.objectNameValues?.[raw(a[0])]??r.localization.tag(str(r.map.objectNames[raw(a[0])]??''))));
  bind('ObjSetName',a=>{const idx=raw(a[0]);if(idx>=0&&idx<r.map.objects.length){r.map.objectNames[idx]=raw(a[1]);if(r.localization.enabled)(r.map.objectNameValues??={})[idx]=r.localization.tag(clone(a[1]));}});
  fn('ObjPresent',idx=>{if(!r.present.includes(idx))r.addPresent(idx);});fn('ObjPresentCount',()=>r.present.length);fn('ObjPresentIdx',i=>r.present[i]??-1);fn('ObjPresentGather',()=>r.gather());
  fn('ColliderSnapDistance',(x1,y1,x2,y2)=>{let dist=0;for(const idx of r.colliders){const b=r.map.objects[idx];if(b[20]||!(b[23]&2)||x2<=b[1]||x1>=b[1]+b[3])continue;if(y1<=b[2]&&b[2]<y2)dist=Math.max(dist,y2-b[2]);}return dist;});
  const room=(x,y)=>x>=0&&y>=0&&x<r.map.width&&y<r.map.height?y*r.map.width+x:-1;
  fn('RoomGet',(x,y,i)=>{const q=room(x,y);return q>=0&&i>=0&&i<8?r.map.props[q*8+i]:0;});fn('RoomSet',(x,y,i,v)=>{const q=room(x,y);if(q>=0&&i>=0&&i<8)r.map.props[q*8+i]=v;});
  bind('RoomGetName',a=>{const q=room(raw(a[0]),raw(a[1]));return clone(r.map.roomNameValues?.[q]??r.localization.tag(str(r.map.roomNames[q]??'')));});
  bind('RoomSetName',a=>{const q=room(raw(a[0]),raw(a[1]));if(q>=0){r.map.roomNames[q]=raw(a[2]);if(r.localization.enabled)(r.map.roomNameValues??={})[q]=r.localization.tag(clone(a[2]));}});
  fn('PlayerGet',i=>r.player.get(i));
  bind('PlayerSet',(a,vm)=>{
    const [i,v]=a.map(raw);
    // State initialization/loading establishes a new energy value. Damage
    // writes must be blocked here, before the script can test for death.
    const replace=i===C.P_LIFE&&r.freezeEnergy&&vm?.frames.some(f=>/^(?:HandlerGameInit|HandlerGameStart|GameStartLoad|BeginNewGame|GameBeginNewGame|LoadGame|PlayerRespawn(?:_\d+)?|RespawnPlayer_.*)$/.test(f.fn.name));
    r.player.set(i,v,replace);
  });
  for(const name of ['PlayerMakeBB','PlayerMakeBBW'])bind(name,a=>{r.player.bb(name.endsWith('BBW')).forEach((v,i)=>put(a[i],int(v)));});
  fn('DlgPush',()=>{r.dialogs.push({data:new Int32Array(16),text:''});});fn('DlgPop',()=>{r.dialogs.pop();});fn('DlgPopAll',()=>{r.dialogs=[];});fn('DlgCount',()=>r.dialogs.length);
  bind('DlgGet',a=>r.localization.layout.dialogValue(r,raw(a[0]),raw(a[1])));fn('DlgSet',(i,j,v)=>{if(r.dialogs[i])set(r.dialogs[i].data,j,v);});
  bind('DlgGetText',a=>{const d=r.dialogs[raw(a[0])];return clone(d?.textValue??r.localization.tag(str(d?.text??'')));});
  bind('DlgSetText',(a,vm)=>{const d=r.dialogs[raw(a[0])];if(d){d.text=raw(a[1]);if(r.localization.enabled)d.textValue=r.localization.tag(clone(a[1]));try{r.journal?.setDialog(d,a[1],vm);}catch(error){r.journal?.fail(error);}}});
  fn('HudFont',id=>{p.font=id;});fn('HudColor',color=>{p.color=color;});fn('HudShader',shader=>{p.shader=shader<6?1:shader;}); // Native gsHudShader uses '<', including valid shaders.
  const geometry=a=>a.map(v=>v.layout?clone(v):raw(v));
  bind('HudDrawTile',a=>r.localization.draw(p,'tile',geometry(a)));
  bind('HudDrawText',(a,vm)=>{const args=geometry(a);args[5]=r.localization.tag(clone(a[5]??str('')));args[6]??=0;args[7]=r.clock();r.localization.draw(p,'text',args);try{r.journal?.observe(args[5],vm,args);}catch(error){r.journal?.fail(error);}});
  // Before external fonts (2.2), Width/Height reported 8x8 character cells.
  // Old DialogFit scripts multiply them by eight to obtain pixel dimensions.
  for(const [name,key]of [['Width',p.legacyHudIndices?'c':'w'],['Height',p.legacyHudIndices?'r':'h'],['Columns','c'],['Rows','r']])bind('HudGetText'+name,a=>r.localization.layout.measure(p,a[0]??str(''),key));
  bind('HudClipping',a=>{const [x,y,w,h]=a.map(raw);if(p.hud){p.clip=w<0||h<0?[0,0,p.width,p.height]:[p.originX+x,p.originY+y,p.originX+x+w,p.originY+y+h];p.clipLayout=w<0||h<0?null:geometry(a);}});
  fn('KeyboardRead',()=>r.input.queue[0]?.value??0);fn('KeyboardStatus',key=>r.input.keys.has(key));fn('KeyboardCodeToChar',asciiForCode);fn('KeyboardCharToCode',codeForAscii);
  // Post-v2.2 games also poll physical joystick buttons. This keyboard host has
  // no joystick attached: neutral status must not abort their input handler.
  fn('JoystickStatus',()=>0);
  for(const [name,method]of Object.entries({SampleLoad:'loadSamples',SampleUnload:'unloadSamples',SamplePlay:'samplePlay',SamplePlaying:'samplePlaying',SampleStop:'sampleStop',SampleStopAll:'sampleStopAll',MusicLoad:'loadMusic',MusicUnload:'unloadMusic',MusicFade:'musicFade',MusicPlay:'musicPlay',MusicPlaying:'musicPlaying',MusicPosition:'musicPosition',MusicStop:'musicStop'}))fn(name,(...args)=>r.audio[method](...args));
  // Pirate Life's mine-cart buffer 8505 calls this misspelling. Keep the
  // package and saved bytecode intact; session restore resolves old name-only
  // entries to this binding at their original IDs. A real script definition
  // still overrides it normally. Do not guess other undefined function names.
  fn('SapleStopAll',(...args)=>r.audio.sampleStopAll(...args));
  fn('SampleVolume',vol=>{r.audio.fxVolume=Math.max(0,Math.min(100,vol));});fn('MusicVolume',vol=>{r.audio.musicVolume=Math.max(0,Math.min(100,vol));});

  fn('gs_time',()=>r.clock()|0);r.randomState=1;
  // DizzyAGE 2.4 gslib_default.cpp: both use GetLocalTime, independently
  // of gs_time/game ticks. The optional fourth gs_systemtime flag is unused
  // by the original implementation, including when its value is zero.
  for(const [name,read] of [
    ['gs_systemtime',d=>[d.getHours(),d.getMinutes(),d.getSeconds()]],
    ['gs_systemdate',d=>[d.getFullYear(),d.getMonth()+1,d.getDate()]]
  ])bind(name,a=>{
    for(let i=0;i<3;i++)if(a[i]?.t!==REF||a[i].v?.value?.t!==INT)throw Error(`${name}: argument ${i+1} must reference an integer`);
    const values=read(r.systemTime());
    for(let i=0;i<3;i++)put(a[i],int(values[i]));
  });
  const rand=()=>{r.randomState=(Math.imul(r.randomState,214013)+2531011)>>>0;return r.randomState>>>16&0x7fff;};
  fn('gs_srand',(seed=r.clock())=>{r.randomState=seed>>>0;});fn('gs_rand',(range=100)=>{if(!range)throw Error('gs_rand(0)');return rand()%range;});bind('gs_frand',(a)=>flt(Math.fround(rand()/32767)*number(a[0]??flt(1))));
  fn('gs_fid',name=>e.ids.get(name)??-1);fn('gs_gid',name=>e.globalNames.indexOf(name));fn('gs_fidname',id=>str(e.functions[id]?.name??null));fn('gs_gidname',id=>str(e.globalNames[id]??null));
  for(const name of ['print','println'])bind(name,a=>{r.log(a.map(string).join(''));});
  fn('gs_error',text=>{throw Error(text||'GS9 error');});fn('gs_debug',level=>{r.scriptDebug=level;});
  fn('gs_compilefile',name=>{e.compileFile(name);return 1;});fn('gs_compilestring',code=>{e.compile(code);return 1;});
  // Runtime statement execution uses the same compiler and VM, never JavaScript eval.
  fn('gs_dofile',name=>{e.compile(`func __dynamic(){${vfs.text(name)} }`,name);return e.invoke('__dynamic'),1;});
  fn('gs_dostring',code=>{e.compile(`func __dynamic(){${code} }`);return e.invoke('__dynamic'),1;});
  bind('strlen',a=>int(string(a[0]).length));bind('strempty',a=>int(!string(a[0]).length));
  bind('strpos',a=>int(string(a[0]).indexOf(string(a[1]),number(a[2]??int(0)))));
  for(const name of ['strchr','strskip'])bind(name,a=>{const text=string(a[0]),chars=string(a[1]);for(let i=number(a[2]??int(0));i<text.length;i++)if(chars.includes(text[i])===(name==='strchr'))return int(i);return int(-1);});
  bind('strsub',a=>{const text=string(a[0]),start=Math.max(0,number(a[1])),n=a[2]?number(a[2]):text.length-start;return r.localization.transform(a[0],'slice',[start,start+Math.max(0,n)],text.slice(start,start+Math.max(0,n)));});
  bind('strtrim',a=>{let s=string(a[0]);const chars=string(a[1]);while(s&&chars.includes(s[0]))s=s.slice(1);while(s&&chars.includes(s.at(-1)))s=s.slice(0,-1);return r.localization.transform(a[0],'trim',[chars],s);});
  bind('strlwr',a=>r.localization.transform(a[0],'lower',[],string(a[0]).replace(/[A-Z]/g,c=>c.toLowerCase())));bind('strupr',a=>r.localization.transform(a[0],'upper',[],string(a[0]).replace(/[a-z]/g,c=>c.toUpperCase())));
  bind('strexplode',a=>tab(string(a[0]).split(String.fromCharCode(number(a[1])&255)).map(str)));
  bind('strimplode',a=>{const values=(deref(a[0]).v??[]).map(c=>r.localization.tag(c.value)),separator=String.fromCharCode(number(a[1])&255),out=str(values.map(string).join(separator));
    if(values.some(v=>v.l10n))out.l10n={op:'concat',parts:values.flatMap((v,i)=>i?[separator,v.l10n??string(v)]:[v.l10n??string(v)])};return r.localization.tag(out);});
  bind('tabsize',a=>int(deref(a[0]).v?.length??0));
  bind('tabresize',a=>{const t=deref(a[0]);if(t.t!==TAB)throw Error('tabresize: expected table');const n=number(a[1]);if(n<0||n>1e6)throw Error('tabresize size');t.v??=[];while(t.v.length<n)t.v.push(cell());t.v.length=n;});
  bind('tabdel',a=>{deref(a[0]).v?.splice(number(a[1]),number(a[2]));});
  bind('tabins',a=>{deref(a[0]).v.splice(number(a[1]),0,...Array.from({length:number(a[2])},()=>cell()));});
  bind('tabadd',a=>{
    const t=deref(a[0]);if(t.t!==TAB)throw Error('tabadd: expected table');
    if(a[1]?.t!==INT)throw Error('tabadd: expected integer count');
    const n=number(a[1]);if(n<=0)return;
    if((t.v?.length??0)+n>1e6)throw Error('tabadd size');
    // GS9 tab(0) has null storage. gso_tabadd allocates it on first append;
    // zero/negative counts leave the empty table (including its truth value) intact.
    t.v??=[];for(let i=0;i<n;i++)t.v.push(cell());
  });
  for(const name of ['sgn','abs'])bind('gs_'+name,a=>{const v=name==='sgn'?Math.sign(number(a[0])):Math.abs(number(a[0]));return a[0].t===FLT?flt(v):int(v);});
  for(const name of ['floor','ceil','round','exp','log','pow','sqrt','sin','cos','tan','asin','acos','atan'])bind('gs_'+name,a=>flt(Math[name](...a.map(number))));
  bind('gs_trunc',a=>{const power=10**number(a[1]??flt(5));return flt(Math.trunc(number(a[0])*power)/power);});

  fn('gs_fileopen',(name,mode)=>ptr(vfs.open(name,mode)));fn('gs_fileclose',h=>vfs.close(h));fn('gs_filetell',h=>h?.pos??-1);fn('gs_fileseek',(h,pos,origin)=>vfs.seek(h,pos,origin));
  for(const [name,type]of [['int',INT],['float',FLT]]){
    bind('gs_filewrite'+name,a=>{const data=new Uint8Array(4),view=new DataView(data.buffer);if(type===INT)view.setInt32(0,number(a[0]),true);else view.setFloat32(0,number(a[0]),true);return int(vfs.write(a[1].v,data)===4);});
    bind('gs_fileread'+name,a=>{
      // v2.2 gsFileReadFloat erroneously writes the referenced float. Keep that behavior.
      if(type===FLT){const b=new Uint8Array(4);new DataView(b.buffer).setFloat32(0,number(a[0]),true);return int(vfs.write(a[1].v,b)===4);}
      const data=vfs.read(a[1].v,4);if(data.length!==4)return int(0);put(a[0],int(new DataView(data.buffer,data.byteOffset,4).getInt32(0,true)));return int(1);
    });
  }
  bind('gs_filewritetext',a=>{const data=stringToBytes(string(a[0]));const count=vfs.write(a[1].v,data);vfs.write(a[1].v,new Uint8Array([13,10]));return int(count===data.length);});
  bind('gs_filereadtext',a=>{let text='',h=a[1].v;for(;;){const b=vfs.read(h,1);if(!b.length||b[0]===0||b[0]===10)break;text+=String.fromCharCode(b[0]);}if(text.endsWith('\r'))text=text.slice(0,-1);put(a[0],r.localization.tag(str(text)));return int(text.length>0);});
  bind('gs_filewritedata',a=>{const n=number(a[1]),s=deref(a[0]);if(s.t!==STR||s.v===null||s.size<n)return int(0);return int(vfs.write(a[2].v,stringToBytes(s.v+'\0').subarray(0,n))===n);});
  bind('gs_filereaddata',a=>{const n=number(a[1]),s=deref(a[0]);if(s.t!==STR||s.v===null||s.size<n)return int(0);const bytes=vfs.read(a[2].v,n);s.v=bytesToString(bytes)+s.v.slice(bytes.length);delete s.l10n;return int(bytes.length===n);});
  fn('gs_filedelete',name=>{name=normalize(name);const ok=vfs.writable.delete(name);vfs.modified.delete(name);if(ok)vfs.onWrite?.(name,null);return Number(ok);});
  fn('gs_fileinfo',name=>{name=normalize(name);const data=vfs.writable.get(name);if(!data)return str(null);const d=new Date(vfs.modified.get(name)??0),pad=n=>String(n).padStart(2,'0');return str(`${['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][d.getDay()]} ${['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][d.getMonth()]} ${String(d.getDate()).padStart(2,' ')} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())} ${d.getFullYear()}\n${data.length}`);});
  fn('gs_directoryget',()=>'.');fn('gs_directoryset',name=>name==='.'||name==='');fn('gs_directorycreate',()=>{});
  fn('gs_directorydelete',name=>{const prefix=normalize(name)+'/';if([...vfs.writable.keys()].some(n=>n.startsWith(prefix)))return 0;return 1;});
  bind('gs_filefind',a=>{const prefix=normalize(string(a[0])).replace(/\*.*$/,''),callback=string(a[1]);for(const name of vfs.writable.keys())if(name.startsWith(prefix))e.invoke(callback,[str(name.replaceAll('/','\\')),int(0)]);});
  const ini=(name)=>{const m=new Map();let group='';const bytes=vfs.get(name);if(bytes)for(const line of bytesToString(bytes).split(/\r?\n/)){const section=/^\s*\[([^\]]+)\]/.exec(line);if(section){group=section[1].toLowerCase();continue;}const entry=/^\s*([^=;]+?)\s*=\s*(.*)$/.exec(line);if(entry)m.set(group+'/'+entry[1].toLowerCase(),entry[2]);}return m;};
  for(const type of ['int','str']){
    bind('gs_iniget'+type,a=>{const m=ini(string(a[0])),key=(string(a[1])+'/'+string(a[2])).toLowerCase();if(!m.has(key))return int(0);put(a[3],type==='int'?int(parseInt(m.get(key),10)||0):str(m.get(key)));return int(1);});
    bind('gs_iniset'+type,a=>{const name=string(a[0]),m=ini(name);m.set((string(a[1])+'/'+string(a[2])).toLowerCase(),string(a[3]));const groups=new Map();for(const [key,v]of m){const slash=key.indexOf('/'),g=key.slice(0,slash);if(!groups.has(g))groups.set(g,[]);groups.get(g).push(key.slice(slash+1)+'='+v);}const h=vfs.open(name,1);vfs.write(h,stringToBytes([...groups].map(([g,lines])=>'['+g+']\r\n'+lines.join('\r\n')).join('\r\n')+'\r\n'));vfs.close(h);});
  }
  bind('gs_shell',a=>{
    if(a[0]?.t!==STR)return int(0);
    // Native optional arguments with non-string types are ignored. Directory
    // and command strings have no browser equivalent; reject nonempty ones.
    const url=websiteURL(string(a[0]));
    if(!url||a.slice(1,3).some(v=>v.t===STR&&string(v)!=='')){
      r.log('gs_shell: this target cannot be opened in the browser.');return int(0);
    }
    // Success means the host accepted a link request, not that a tab opened.
    // Keep the script synchronous: its following commands run in this tick.
    r.externalWebsite=url;return int(1);
  });
  fn('gs_commandline',()=>str(''));fn('gs_messagebox',message=>{throw Error(`Game message: ${message}`);});
  fn('DebugData',(slot,text)=>{r.debugSlots??={};r.debugSlots[slot]=text;});fn('DebugLog',on=>{r.debugLog=on;});
  fn('DebugCool',value=>{if(value===undefined)return r.cool??1;r.cool=value;});fn('DebugDev',value=>{if(value===undefined)return r.developer??0;r.developer=value;});fn('DebugCallstack',()=>r.latent.frames.map(f=>f.fn.name).join(' > '));
  // Every registered name exists; unsupported capabilities fail explicitly on use.
  for(const name of [...NATIVE_NAMES,'JoystickStatus','gs_systemtime','gs_systemdate','SapleStopAll'])e.native(name,(args,vm)=>{
    r.bindingCalls.set(name,(r.bindingCalls.get(name)??0)+1);
    const f=bindings.get(name);if(!f)throw Error(`Unsupported native capability: ${name}`);return f(args,vm)??nil();
  });
  r.implementedBindings=[...bindings.keys()];
}
