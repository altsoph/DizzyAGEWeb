import {C} from './abi.js';
import {str,string,clone} from './value.js';
import {bytesToString} from './assets.js';

// A read-only observer: never invokes scripts or alters their strings, timing or saves.
const LIMIT=10000;
const routine=/^(?:(?:Open)?Dialog(?:MainMenu|GameMenu|Options|Files|Inventory|Controls|Keys|Scores|HighScores|Save|Load)|(?:Open|Draw|Create)(?:CharacterMenu|Inventory)|(?:Action|Player|Message)(?:Take|Drop|Pickup|PickUp|Dead|Die|Death|Respawn)|Player(?:LoseLife|PlayDead)|(?:Open)?DialogGameOver|(?:Save|Load)Game$)/i;
export function plainJournalText(text){
 return String(text??'').split('\0')[0].replace(/\{[aAcCfFtT]:[^}]{1,63}\}/g,'').replace(/\r/g,'').replace(/[ \t]+/g,' ').replace(/ *\n */g,'\n').replace(/\n{3,}/g,'\n\n').trim();
}
const identity=text=>plainJournalText(text).replace(/\s+/g,' ');
const trivial=text=>!/[A-Za-z\x80-\xff\u0400-\u04ff]/.test(text)||/^(?:game over|you (?:are dead|(?:have )?died)|taken|dropped|picked up|your hands are full|your? can't drop this now)[.!\s]*$/i.test(text);

export class EventJournal{
 constructor(game){
  this.game=game;
  // Optional contract for games that render their own bitmap dialogs. The
  // game marks a standard Dlg data field only when its current story page is
  // actually presented. No game names, script execution or custom native API.
  const field=/^\s*journal_dialog_visible_field\s*=\s*(\d+)\s*$/im.exec(bytesToString(game.vfs.get('data/dizzy.inf')??new Uint8Array()));
  this.visibleDialogField=field&&Number(field[1])<16?Number(field[1]):null;
  this.reset();
 }
 reset(){this.entries=[];this.byId=new Map();this.nextId=1;this.revision=(this.revision??0)+1;this.trimmed=0;this.hud=new Map();this.drawSerial=0;this.error=null;this.names=null;}
 context(vm){
  const frames=vm?.frames??[],blocked=frames.some(f=>routine.test(f.fn.name));
  let speaker=null;
  for(const frame of [...frames].reverse()){
   for(const name of ['speaker','who']){const value=frame.locals?.get(name)?.value;if(value?.t===3&&string(value).length<80){speaker=clone(value);break;}}
   if(speaker)break;
  }
  return {blocked,speaker};
 }
 setDialog(dialog,value,vm){
  const text=string(value),before=dialog.journal;
  if(before?.raw===text)return;
  const context=this.context(vm),prefix=before&&identity(text).startsWith(identity(before.raw));
  dialog.journal={...context,raw:text,entry:prefix?before.entry:null};
 }
 beginFrame(){this.drawSerial++;this.calls=new Map();}
 endFrame(){
  for(const [key,slot] of this.hud)if(slot.seen!==this.drawSerial)this.hud.delete(key);
  if(this.visibleDialogField!==null&&!this.error)try{this.observePresentedDialogs();}catch(error){this.fail(error);}
 }
 observePresentedDialogs(){
  for(const dialog of this.game.dialogs){
   if(dialog.data?.[this.visibleDialogField]!==1)continue;
   const value=dialog.textValue??str(dialog.text),text=string(value),clean=identity(text);
   if(!clean||text.length>65536||trivial(clean))continue;
   if(!dialog.journal||dialog.journal.raw!==text)this.setDialog(dialog,value);
   // This explicit story-page marker supersedes inferred creation contexts
   // such as LoadGame. It must not be set for menus, pickups or death notices.
   this.record(value,dialog.journal);
  }
 }
 fail(error){this.error=error.message;}
 observe(value,vm,args){
  if(this.error||!this.game.paint.hud)return;
  const game=this.game,p=game.paint,text=string(value),clean=identity(text);
  if(!clean||text.length>65536||trivial(clean))return;
  if(p.shader<0||p.shader>=6||((p.shader===1||p.shader===5)&&!(p.color>>>24)))return;
  // Ignore clipped/offscreen HUD calls. Text may align around a zero-size box.
  const x=Number(args[1]?.v??args[1])+p.originX,y=Number(args[2]?.v??args[2])+p.originY;
  const w=Number(args[3]?.v??args[3]),h=Number(args[4]?.v??args[4]);
  if(x>=p.clip[2]||y>=p.clip[3]||x+Math.max(w,1)<p.clip[0]||y+Math.max(h,1)<p.clip[1])return;
  if(!p.fonts.has(p.font)||!p.tileIds.has(Number(args[0]?.v??args[0])))return;
  const frames=vm?.frames??[];
  // Match the displayed text to its dialog creation context (menus use the same renderer).
  const dialog=[...game.dialogs].reverse().find(d=>{
   const original=identity(d.text);return original&&original.startsWith(clean);
  });
  if(dialog){
   const context=dialog.journal??{...this.context({frames:[...(game.latent?.frames??[]),...frames]}),raw:dialog.text,entry:null};dialog.journal=context;
   if(context.blocked)return;
   this.record(value,context);return;
  }
  // Dialog render helpers can decorate or split a menu; never reclassify those as HUD events.
  if(frames.some(f=>/DialogDraw|DrawDialog/i.test(f.fn.name)))return;
  if(this.context(vm).blocked||(game.latent?.frames??[]).some(f=>routine.test(f.fn.name)))return;
  const room=game.map.roomNames[game.g[C.G_ROOMY]*game.map.width+game.g[C.G_ROOMX]];
  if(clean===identity(room))return;
  if(this.names!==game.map.objectNames){this.names=game.map.objectNames;this.itemNames=new Set(this.names.map(identity));}
  if(this.itemNames.has(clean)||/^(?:(?:you )?(?:picked up|dropped|taken)\s*:|you (?:died|are dead)[.!]?$)/i.test(clean))return;
  // Free-form story overlays qualify; counters, inventory labels and room titles do not.
  const narrative=frames.some(f=>/message|speech|say|narrat|subtitle|floattext|textfloat/i.test(f.fn.name));
  if(!narrative&&(clean.length<24||!/[.!?]/.test(clean)||clean.split(' ').length<4))return;
  const caller=frames.at(-1),loc=caller?.fn.code?.[Math.max(0,caller.pc-1)]?.loc;
  const site=[caller?.fn.name,loc?.file,loc?.line].join(':');
  const occurrence=this.calls?.get(site)??0;this.calls?.set(site,occurrence+1);
  const key=site+':'+occurrence; // Moving speech bubbles retain their identity.
  let slot=this.hud.get(key);if(!slot){slot={...this.context(vm),entry:null};this.hud.set(key,slot);}
  slot.seen=this.drawSerial;this.record(value,slot);
 }
 record(value,slot){
  const raw=string(value),clean=identity(raw),last=this.byId.get(slot.entry);
  if(last&&identity(string(last.value))===clean)return;
  // Typewriter updates extend their existing entry, without leaking undisplayed suffixes.
  if(last&&this.entries.at(-1)===last&&clean.startsWith(identity(string(last.value)))){
   last.value=clone(value);this.revision++;return;
  }
  const game=this.game,x=game.g[C.G_ROOMX],y=game.g[C.G_ROOMY],index=y*game.map.width+x;
  const entry={id:this.nextId++,value:clone(value),speaker:slot.speaker??null,frame:game.frame,
   room:game.map.width?{x,y,name:clone(game.map.roomNameValues?.[index]??str(game.map.roomNames[index]??'')),map:game.map.sourceName}:null};
  this.entries.push(entry);this.byId.set(entry.id,entry);slot.entry=entry.id;
  if(this.entries.length>LIMIT){this.byId.delete(this.entries.shift().id);this.trimmed++;}
  this.revision++;
 }
 capture(){return {entries:this.entries,nextId:this.nextId,revision:this.revision,trimmed:this.trimmed,hud:[...this.hud],drawSerial:this.drawSerial};}
 restore(saved){this.reset();if(saved){this.entries=saved.entries??[];this.byId=new Map(this.entries.map(e=>[e.id,e]));this.nextId=saved.nextId??1;this.revision=saved.revision??0;this.trimmed=saved.trimmed??0;this.hud=new Map(saved.hud??[]);this.drawSerial=saved.drawSerial??0;}}
}
