import {string} from './engine/value.js';
import {plainJournalText} from './engine/journal.js';
import {gameText} from './game-text.js';
import {roomLabel} from './room-coordinates.js';

const encodings=new WeakMap();
export function journalText(game,value){
 const raw=typeof value==='string'?value:string(value);
 let text=gameText(game,game.localization.enabled?value:raw);
 // Native Russian releases can lack localization metadata. Their GS strings are CP1251 too.
 if(!game.localization.enabled&&!encodings.has(game))encodings.set(game,game.env.functions.some(f=>f.code?.some(i=>i.a?.t===3&&/[\xc0-\xff]{3,}/.test(i.a.v??''))));
 if(!/[\u0100-\uffff]/.test(text)&&/[\x80-\xff]/.test(text)&&(encodings.get(game)||/[\xc0-\xff]{3,}/.test(text)))text=new TextDecoder('windows-1251').decode(Uint8Array.from(text,c=>c.charCodeAt(0)));
 return plainJournalText(text);
}
const normalize=s=>s.toLocaleLowerCase().replaceAll('ё','е').replace(/\s+/g,' ');

export class JournalView{
 constructor(overview,onReturn,onChange){
  this.overview=overview;this.onReturn=onReturn;this.onChange=onChange;
  const $=id=>document.getElementById(id);
  this.panel=$('journal-panel');this.count=$('journal-count');this.search=$('journal-search');this.status=$('journal-status');
  this.list=$('journal-entries');this.more=$('journal-more');this.latest=$('journal-latest');this.export=$('journal-export');this.return=$('journal-return');
  this.panel.addEventListener('tabchange',()=>{this.update(true);if(!this.panel.hidden)this.list.scrollTop=this.list.scrollHeight;this.onChange();});
  this.search.addEventListener('input',()=>{this.limit=100;this.update(true);});
  this.more.onclick=()=>{const height=this.list.scrollHeight;this.limit+=100;this.update(true);this.list.scrollTop+=this.list.scrollHeight-height;};
  this.latest.onclick=()=>{this.search.value='';this.limit=100;this.update(true);this.list.scrollTop=this.list.scrollHeight;};
  this.export.onclick=()=>this.download();
  this.return.onclick=()=>this.onReturn();
  this.panel.addEventListener('keydown',e=>{if(e.code==='Escape'){e.preventDefault();this.return.click();}});
  this.attach(null);
 }
 attach(game,saved){this.game=game;this.limit=100;this.key='';this.search.value=saved?.query??'';this.update(true);}
 capture(){return {open:!this.panel.hidden,query:this.search.value};}
 get coordinateBase(){return this.overview.coordinates?.value??0;}
 location(entry){return entry.room?[roomLabel(entry.room.x,entry.room.y,this.coordinateBase),journalText(this.game,entry.room.name)].filter(Boolean).join(' / '):'Introduction';}
 text(entry){const speaker=entry.speaker?journalText(this.game,entry.speaker):'';return (speaker?speaker+':\n':'')+journalText(this.game,entry.value);}
 update(force=false){
  const journal=this.game?.journal,n=journal?.entries.length??0,key=[journal?.revision,this.game?.localization.language,this.coordinateBase,this.search.value,!this.panel.hidden,this.limit,journal?.error].join('|');
  if(!force&&this.key===key)return;this.key=key;this.count.textContent=String(n);
  this.search.disabled=!this.game;this.export.disabled=!n;this.latest.disabled=!n;this.return.disabled=!this.game;
  if(this.panel.hidden&&!force)return;
  this.list.replaceChildren();this.more.hidden=true;
  if(!this.game){this.status.textContent='Load a game to start its journal.';return;}
  const words=normalize(this.search.value.trim()).split(' ').filter(Boolean);
  const matches=journal.entries.filter(e=>words.every(w=>normalize(this.text(e)+' '+this.location(e)).includes(w)));
  this.status.textContent=journal.error?'Journal unavailable: '+journal.error:!n?'No dialogue recorded yet. Messages appear here when shown in the game.':`${matches.length} of ${n} messages`;
  if(journal.trimmed)this.status.textContent+=` · ${journal.trimmed} oldest messages exceeded the 10,000-entry limit`;
  if(n&&!matches.length)this.status.textContent='No matching messages. Try another word or room.';
  const shown=matches.slice(-this.limit);this.more.hidden=shown.length===matches.length;
  for(const entry of shown){
   const li=document.createElement('li'),heading=document.createElement('p'),body=document.createElement('p');
   heading.className='journal-location';heading.textContent=`#${entry.id} · ${this.location(entry)}`;
   body.className='journal-text';body.textContent=this.text(entry);li.append(heading,body);this.list.append(li);
  }
 }
 download(){
  if(!this.game)return;
  const text=this.game.journal.entries.map(e=>`#${e.id} · ${this.location(e)}\n${this.text(e)}`).join('\n\n');
  const url=URL.createObjectURL(new Blob([text],{type:'text/plain;charset=utf-8'})),a=document.createElement('a');
  a.href=url;a.download='dizzy-journal.txt';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
 }
}
