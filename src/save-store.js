// Native game saves live independently of the one remembered player session.
// Use IndexedDB (binary data, ample quota), retaining the old localStorage copy
// as a legacy backup. Merges never discard other slots or newer saves.
export function mergeSaveFiles(target,source,{preferSource=false}={}){
  if(!source)return target;
  for(const [name,data] of source.writable??[]){
    const modified=source.modified?.get(name)??0;
    if(preferSource||!target.writable.has(name)||modified>(target.modified.get(name)??0)){
      target.writable.set(name,data);target.modified.set(name,modified);
    }
  }
  return target;
}
export class SaveStore{
  constructor(factory=globalThis.indexedDB,legacy){
    this.factory=factory;this.db=null;this.opening=null;
    if(legacy!==undefined)this.legacy=legacy;
    else{try{this.legacy=globalThis.localStorage;}catch{this.legacy=null;}}
  }
  async open(){
    if(this.db)return this.db;
    if(!this.factory)throw Error('Browser save storage is unavailable.');
    if(!this.opening)this.opening=new Promise((resolve,reject)=>{
      const r=this.factory.open('dizzyage-player-saves-v1',1);
      r.onupgradeneeded=()=>{r.result.createObjectStore('saves');r.result.createObjectStore('backups');};
      r.onerror=()=>reject(r.error);r.onblocked=()=>reject(Error('Save storage is blocked by another tab.'));
      r.onsuccess=()=>{this.db=r.result;this.db.onversionchange=()=>{this.db.close();this.db=null;this.opening=null;};resolve(this.db);};
    }).catch(e=>{this.opening=null;throw e;});
    return this.opening;
  }
  legacyFiles(key){
    const files={writable:new Map(),modified:new Map()};
    for(const item of JSON.parse(this.legacy?.getItem(key)??'[]')){
      files.writable.set(item.name,Uint8Array.from(atob(item.data),c=>c.charCodeAt(0)));files.modified.set(item.name,item.modified??0);
    }
    return files;
  }
  async read(key){
    const db=await this.open(),files=await new Promise((resolve,reject)=>{
      const tx=db.transaction('saves'),r=tx.objectStore('saves').get(key);
      tx.oncomplete=()=>resolve(r.result??{writable:new Map(),modified:new Map()});tx.onabort=tx.onerror=()=>reject(tx.error);
    });
    return mergeSaveFiles(files,this.legacyFiles(key));
  }
  save(key,files){
    // Clone before awaiting so a later write cannot alter this transaction.
    const copy=structuredClone({writable:files.writable,modified:files.modified});
    return this.open().then(db=>new Promise((resolve,reject)=>{
      const tx=db.transaction('saves','readwrite'),store=tx.objectStore('saves'),r=store.get(key);
      r.onsuccess=()=>{try{store.put(mergeSaveFiles(r.result??{writable:new Map(),modified:new Map()},copy),key);}catch(e){tx.abort();reject(e);}};
      tx.oncomplete=()=>resolve();tx.onabort=tx.onerror=()=>reject(tx.error??Error('Cannot store game saves.'));
    }));
  }
  async backup(key,record){
    const db=await this.open();return new Promise((resolve,reject)=>{
      const tx=db.transaction('backups','readwrite');
      try{tx.objectStore('backups').put(record,key);}catch(e){tx.abort();reject(e);return;}
      tx.oncomplete=()=>resolve();tx.onabort=tx.onerror=()=>reject(tx.error??Error('Cannot back up the previous version.'));
    });
  }
  async readBackup(key){
    const db=await this.open();return new Promise((resolve,reject)=>{
      const tx=db.transaction('backups'),r=tx.objectStore('backups').get(key);
      tx.oncomplete=()=>resolve(r.result??null);tx.onabort=tx.onerror=()=>reject(tx.error);
    });
  }
}
