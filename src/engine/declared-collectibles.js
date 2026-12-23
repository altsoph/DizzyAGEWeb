// Optional, read-only catalogue for games whose pickups are not map objects.
// Conditions inspect named GS values; they never call a script or change state.
export class DeclaredCollectibles {
  constructor(game){
    this.game=game;this.definitions=[];
    const bytes=game.vfs.get('data/collectibles.json');if(!bytes)return;
    if(bytes.length>2e6)throw Error('Collectible catalogue is too large.');
    const spec=JSON.parse(new TextDecoder().decode(bytes));
    if(spec.format!=='dizzyage-collectibles-1'||!Array.isArray(spec.collections)||spec.collections.length>64)throw Error('Invalid collectible catalogue.');
    const keys=new Set();let total=0;
    for(const group of spec.collections){
      if(typeof group.id!=='string'||!group.id||keys.has(group.id)||!Array.isArray(group.entries))throw Error('Invalid collectible group.');
      keys.add(group.id);const ids=new Set();
      for(const entry of group.entries){
        if(typeof entry.id!=='string'||ids.has(entry.id)||!Array.isArray(entry.room)||entry.room.length!==2||!entry.room.every(n=>Number.isInteger(n)&&n>=0)||!Array.isArray(entry.box)||entry.box.length!==4||!entry.box.every(Number.isFinite)||entry.box[2]<=0||entry.box[3]<=0)throw Error('Invalid collectible location.');
        ids.add(entry.id);this.validate(entry.found);this.validate(entry.available??true);if(++total>10000)throw Error('Too many declared collectibles.');
      }
      if(group.ready)this.validate(group.ready);
    }
    this.definitions=spec.collections;
  }
  validate(condition,depth=0){
    if(depth>16)throw Error('Collectible condition is too deep.');
    if(typeof condition==='boolean')return;
    if(!condition||typeof condition!=='object'||Object.keys(condition).length!==1)throw Error('Invalid collectible condition.');
    const [op,arg]=Object.entries(condition)[0];
    if(op==='value'||op==='exists'){
      if(!Array.isArray(arg)||arg.length<1||arg.length>8||typeof arg[0]!=='string'||!/^\w+$/.test(arg[0])||!arg.slice(1).every(x=>Number.isInteger(x)&&x>=0||typeof x==='string'&&/^\w+$/.test(x)))throw Error('Invalid collectible value path.');
    }else if(op==='bit'){
      if(!Array.isArray(arg)||arg.length!==2||!Number.isInteger(arg[1])||arg[1]<0||arg[1]>31)throw Error('Invalid collectible bit.');
      this.validate({value:arg[0]},depth+1);
    }else if(op==='not')this.validate(arg,depth+1);
    else if(['all','any'].includes(op)&&Array.isArray(arg)&&arg.length<=64)arg.forEach(c=>this.validate(c,depth+1));
    else throw Error('Unknown collectible condition.');
  }
  read(path){
    let value=this.game.env.globals.get(path[0])?.value;
    for(const key of path.slice(1)){
      const index=typeof key==='number'?key:this.game.env.globals.get(key)?.value?.v;
      if(value?.t!==4||!Number.isInteger(index)||index<0)return undefined;
      value=value.v?.[index]?.value;
    }
    return value?.t===1?value.v:undefined;
  }
  evaluate(condition){
    if(typeof condition==='boolean')return condition;
    const [op,arg]=Object.entries(condition)[0];
    if(op==='exists')return this.read(arg)!==undefined;
    if(op==='value'){const v=this.read(arg);return v===undefined?undefined:!!v;}
    if(op==='bit'){const v=this.read(arg[0]);return v===undefined?undefined:!!((v>>>arg[1])&1);}
    if(op==='not'){const v=this.evaluate(arg);return v===undefined?undefined:!v;}
    const values=arg.map(c=>this.evaluate(c));
    if(op==='all')return values.includes(false)?false:values.includes(undefined)?undefined:true;
    return values.includes(true)?true:values.includes(undefined)?undefined:false;
  }
  text(value){
    if(typeof value==='string')return value;
    const locale=this.game.localization.enabled?this.game.localization.language:this.game.vfs.get('data/localization-ru.inf')?'ru':'en';
    return String(value?.[locale]??value?.en??'');
  }
  groups(){return this.definitions.map(d=>({key:'declared:'+d.id,label:this.text(d.label)||d.id,indices:d.entries.map(e=>d.id+':'+e.id),known:true,learned:false,suggested:true,confidence:'Game catalogue',provider:'declared',definition:d,tile:null,crop:[]}));}
  entries(group){
    const g=this.game,d=group.definition,ready=this.evaluate(d.ready??true);
    return d.entries.flatMap(entry=>{
      const [roomX,roomY]=entry.room,[localX,localY,w,h]=entry.box;
      if(roomX>=g.map.width||roomY>=g.map.height)return [];
      const collected=ready===true?this.evaluate(entry.found):undefined,available=this.evaluate(entry.available??true);
      const state=collected===true?'found':collected===undefined||available===undefined?'unknown':available?'available':'hidden';
      return [{index:d.id+':'+entry.id,state,found:collected===true,roomX,roomY,x:roomX*g.map.roomW+localX,y:roomY*g.map.roomH+localY,w,h,
        interaction:state==='hidden',conditional:state==='hidden',confidence:group.confidence,
        locationKey:entry.location??entry.id,note:state==='hidden'?this.text(entry.hint):''}];
    });
  }
}
