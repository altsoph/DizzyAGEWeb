// IndexedDB preserves Maps, typed arrays and shared/cyclic references. Assets are
// written only when changing games; the much smaller checkpoint is independent.
export class SessionStore{
  constructor(factory=globalThis.indexedDB,name='dizzyage-player-sessions-v1'){this.factory=factory;this.name=name;this.db=null;this.opening=null;}
  async open(){
    if(this.db)return this.db;
    if(!this.factory)throw Error('Browser storage is unavailable.');
    if(!this.opening)this.opening=new Promise((resolve,reject)=>{
      const request=this.factory.open(this.name,1);
      request.onupgradeneeded=()=>{request.result.createObjectStore('game');request.result.createObjectStore('session');};
      request.onerror=()=>reject(request.error);
      request.onblocked=()=>reject(Error('Reload storage is blocked by another player tab.'));
      request.onsuccess=()=>{this.db=request.result;this.db.onversionchange=()=>{this.db.close();this.db=null;this.opening=null;};resolve(this.db);};
    }).catch(error=>{this.opening=null;throw error;});
    return this.opening;
  }
  async read(){
    const db=await this.open();return new Promise((resolve,reject)=>{
      const tx=db.transaction(['game','session'],'readonly'),game=tx.objectStore('game').get('current'),session=tx.objectStore('session').get('current');
      tx.oncomplete=()=>resolve(game.result?{game:game.result,session:session.result?.packageId===game.result.id?session.result:null}:null);
      tx.onabort=tx.onerror=()=>reject(tx.error||Error('Cannot read reload storage.'));
    });
  }
  async replace(game,session){
    const db=await this.open();return new Promise((resolve,reject)=>{
      const tx=db.transaction(['game','session'],'readwrite');
      try{
        tx.objectStore('game').put(game,'current');tx.objectStore('game').put(game.id,'identity');
        if(session)tx.objectStore('session').put({...session,packageId:game.id},'current');else tx.objectStore('session').delete('current');
      }catch(error){tx.abort();reject(error);return;}
      tx.oncomplete=()=>resolve(true);tx.onabort=tx.onerror=()=>reject(tx.error||Error('Cannot remember this game.'));tx.commit?.();
    });
  }
  save(packageId,record){
    // With an open connection, enqueue synchronously even in visibility/pagehide.
    if(!this.db)return this.open().then(()=>this.save(packageId,record));
    return new Promise((resolve,reject)=>{
      const tx=this.db.transaction(['game','session'],'readwrite'),request=tx.objectStore('game').get('identity');let saved=false;
      request.onsuccess=()=>{
        try{
          if(request.result===packageId){tx.objectStore('session').put({...record,packageId},'current');saved=true;}
          tx.commit?.();
        }catch(error){tx.abort();reject(error);}
      };
      tx.oncomplete=()=>resolve(saved);tx.onabort=tx.onerror=()=>reject(tx.error||Error('Session autosave failed.'));
    });
  }
  async clear(){
    const db=await this.open();return new Promise((resolve,reject)=>{
      const tx=db.transaction(['game','session'],'readwrite');tx.objectStore('game').clear();tx.objectStore('session').clear();
      tx.oncomplete=()=>resolve();tx.onabort=tx.onerror=()=>reject(tx.error||Error('Cannot clear remembered session.'));tx.commit?.();
    });
  }
}
