import {bytesToString,VFS,prepareTileImages} from './engine/assets.js';
import {openGameFile,gameStorageKey} from './engine/game-source.js';
import {Runtime} from './engine/runtime.js';
import {AudioEngine} from './engine/sound.js';
import {attachInput} from './engine/input.js';
import {C} from './engine/abi.js';
import {OverviewView} from './overview-view.js';
import {presentGameFrame} from './game-screen.js';
import {CollectibleView} from './collectible-view.js';
import {restoreSession,sessionClock} from './engine/session.js';
import {encodeStateFile,decodeStateFile} from './engine/state-file.js';
import {assetFingerprint} from './engine/bilingual-package.js';
import {ReloadSession} from './reload-session.js';
import {websiteURL} from './engine/shell.js';
import {gameText} from './game-text.js';
import {JournalView} from './journal-view.js';
import {SaveStore,mergeSaveFiles} from './save-store.js';
import {compatibleUpdate,transferProgress,sameGamePackage} from './engine/save-compatibility.js';
import {PlayerTabs} from './player-tabs.js';
import {archiveURL,downloadArchive} from './remote-source.js';
import {setupLibrary} from './game-library.js';
import {SupportOverlay,DoubleTap,mapPoint,teleportPlayer,TeleportTargetError} from './navigation-assist.js';
import {setupBugReport,PLAYER_VERSION} from './bug-report.js';
const $=id=>document.getElementById(id),canvas=$('screen'),ctx=canvas.getContext('2d',{alpha:false});
const tabs=new PlayerTabs({onChange:handleTabChange,onUnlock:()=>setNavigationMode(true),onLock:()=>setNavigationMode(false)});
const supports=new SupportOverlay($('support-overlay')),teleportTap=new DoubleTap();
const overview=new OverviewView();
const hints=new CollectibleView(overview,()=>reload.checkpoint());
const journal=new JournalView(overview,()=>returnToGame(),()=>reload.checkpoint());
let displayedWebsite=null,lastFailure='';
function updateWebsite(){
  const url=websiteURL(game?.externalWebsite);if(url===displayedWebsite)return;
  displayedWebsite=url;const link=$('website-link');$('game-website').hidden=!url;
  if(url){link.href=url;link.textContent='Open game website: '+new URL(url).hostname+' (new tab)';link.title=url;}
  else{link.removeAttribute('href');link.textContent='';link.removeAttribute('title');}
}
let game,detachInput,storageKey,active=false,last=null,muted=false,musicWasPaused=false,lastStats=0,fault=false,loading=false,waitingForResume=false,clockState=null,selectionVersion=0;
const volumePreference='dizzyage-player.volume';let volume=50;
function volumePercent(value,fallback=50){const n=Number(value);return value!==null&&value!==undefined&&Number.isFinite(n)?Math.max(0,Math.min(100,Math.round(n))):fallback;}
try{volume=volumePercent(localStorage.getItem(volumePreference));}catch{}
function updateVolume(){
  if(game?.audio.master)game.audio.master.gain.value=muted?0:volume/100;
  $('volume').value=volume;$('volume').setAttribute('aria-valuetext',volume+'%');$('volume-value').value=volume+'%';
  $('mute').textContent=muted?'Sound off':'Sound on';$('mute').setAttribute('aria-pressed',String(muted));
}
function updateAudioWarnings(){
  const warnings=[...(game?.audio.warnings?.values()??[])];
  $('audio-warnings').hidden=!warnings.length;
  $('audio-warning-summary').textContent=`Audio warnings (${warnings.length})`;
  $('audio-warning-list').replaceChildren(...warnings.map(w=>{const li=document.createElement('li');li.textContent=w.message;return li;}));
}
let selectedSource={kind:'none',label:'No game selected'};
const reload=new ReloadSession(()=>({game,active,last,muted,volume,overview,hints,journal,musicWasPaused,fault,loading,storageKey}));
const saveStore=new SaveStore(globalThis.indexedDB,null);
function handleTabChange(name){
  teleportTap.reset();overview.pointer=null;
  if(name!=='game')pauseForStateFile();
  if(game&&!active&&!fault&&!game.exited)$('status').textContent=name==='game'?'Paused · click the game to continue':'Paused · return to Game to continue';
  reload.checkpoint();
}
function returnToGame(){tabs.select('game');canvas.focus();resumePlayback();}
function setNavigationMode(enabled){
  game?.input.clear();teleportTap.reset();
  $('navigation-tools').hidden=$('map-teleport').hidden=!enabled;
  if(!enabled)$('show-supports').checked=false;
  $('teleport-status').textContent='';updateSupports();
}
function updateSupports(){supports.update(game,tabs.unlocked&&$('show-supports').checked);}
$('show-supports').onchange=updateSupports;
window.addEventListener('blur',()=>teleportTap.reset());
document.addEventListener('keydown',event=>{
  const pointer=overview.pointer;
  // Check hover before counting either press. Controls retain keyboard focus
  // after changing map options; scrolling can also move the canvas away.
  const overMap=!!pointer&&document.elementFromPoint(pointer.x,pointer.y)===overview.canvas;
  const allowed=tabs.unlocked&&tabs.current==='map'&&!loading&&!fault&&!!overview.result&&overMap&&!document.querySelector('dialog[open]');
  if(!teleportTap.press(event,allowed,performance.now()))return;
  event.preventDefault();event.stopImmediatePropagation();
  const {x,y}=pointer,rect=overview.canvas.getBoundingClientRect();
  const point=mapPoint(overview.result,rect,x,y);if(!point)return;
  try{
    const destination=teleportPlayer(game,point);game.draw();
    presentGameFrame(canvas,ctx,game.paint,$('player'));updateSupports();
    overview.update(game);hints.update(true);journal.update(true);reload.checkpoint();
    $('teleport-status').textContent=`Teleported to ${destination.x}, ${destination.y}. Return to Game and click to continue.`;
  }catch(err){$('teleport-status').textContent=err.message;if(!(err instanceof TeleportTargetError))error(err);}
},true);
function updateGameTitle(){
  if(!game)return;const title=gameText(game,game.title)||selectedSource.label,author=game.env.globals.get('GAME_AUTHOR')?.value?.v;
  $('game-title').textContent=title;$('author').textContent=typeof author==='string'?`By ${author}`:'';
  document.title=title+' · DizzyAGE Web';canvas.setAttribute('aria-label',title+'. Arrow keys or WASD move and navigate, J jumps, Enter or Space performs an action, Escape opens the menu.');
}
function updateLanguage(){const available=!!game?.localization.enabled;$('language-control').hidden=!available;$('game-language').disabled=!available||loading;if(available)$('game-language').value=game.localization.language;}
let languageClockPaused=false,languageResume=false;
$('game-language').addEventListener('pointerdown',()=>{languageResume=active;});
$('game-language').addEventListener('focus',()=>{languageResume=languageResume||active;if(clockState&&!clockState.frozen){clockState.pause();languageClockPaused=true;}});
$('game-language').addEventListener('blur',()=>{if(languageClockPaused){if(!waitingForResume)clockState?.resume();languageClockPaused=false;}});
$('game-language').onchange=()=>{
  if(!game?.localization.enabled||loading)return;
  game.localization.setLanguage($('game-language').value,game.paint);updateGameTitle();
  presentGameFrame(canvas,ctx,game.paint,$('player'));overview.update(game);hints.relocalize();journal.update(true);reload.checkpoint();if(languageResume&&!waitingForResume)canvas.focus();languageResume=false;
};
const download=(name,data,type='application/json')=>{const a=document.createElement('a'),url=URL.createObjectURL(new Blob([data],{type}));a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
setupBugReport({download,onOpen:()=>pauseForStateFile(),getContext:()=>{
  const field=name=>{const v=game?.env.globals.get(name)?.value?.v;return typeof v==='string'?gameText(game,v):typeof v==='number'?String(v):'';};
  const a=game?.audio.diagnostics();
  return {playerVersion:PLAYER_VERSION,gameTitle:game?gameText(game,game.title):'',gameVersion:field('GAME_VERSION'),
    archive:game?reload.package?.label??selectedSource.label:selectedSource.label,userAgent:navigator.userAgent,
    page:location.protocol==='file:'?'Local file':location.origin+location.pathname,
    room:game?[game.g[C.G_ROOMX],game.g[C.G_ROOMY]]:null,frame:game?.frame,error:lastFailure,
    audio:a?{context:a.contextState,currentMusic:a.currentMusic,nextMusic:a.nextMusic,fxVolume:a.fxVolume,musicVolume:a.musicVolume,warnings:a.warnings}:null};
}});
async function saveStorage(){
  const owner=game,key=storageKey;updateSlots();
  try{await saveStore.save(key,owner.vfs);if(game===owner)$('save-status').textContent='Saves stored in this browser, independently of the current session.';}
  catch(error){if(game===owner)$('save-status').textContent='Browser storage failed. Download your save as a backup. '+error.message;}
}
function updateSlots(){const slots=$('slots');slots.replaceChildren();for(let i=1;i<=3;i++){const name=`save${i}.gam`,b=document.createElement('button');b.textContent=game?.vfs.writable.has(name)?`Download slot ${i}`:`Slot ${i} · empty`;b.disabled=!game?.vfs.writable.has(name);b.onclick=()=>download(name,game.vfs.writable.get(name),'application/octet-stream');slots.append(b);}}
function setActive(value){if(!game||fault||game.exited||loading||value&&(waitingForResume||tabs.current!=='game'))return;if(active===value)return;active=value;if(!value){game.input.clear();musicWasPaused=game.audio.paused;game.audio.musicPause(true);reload.checkpoint();}else if(!musicWasPaused)game.audio.musicPause(false);reload.activityChanged();$('resume').hidden=value;$('status').textContent=value?'Playing · Escape opens the menu':'Paused · click the game to continue';}
async function resumePlayback(){
  if(!game||loading||fault||tabs.current!=='game')return;
  const owner=game;
  try{
    if(game.audio.context&&game.audio.context.state!=='running')await game.audio.context.resume();
    if(owner!==game||loading||document.activeElement!==canvas)return;
    if(waitingForResume){clockState.resume();last=game.clock()>>>0;waitingForResume=false;$('resume').textContent='Click to return to the game';}
    setActive(true);
  }catch(err){$('status').textContent='Could not resume audio: '+err.message;}
}
function error(err){lastFailure=err.stack||err.message;fault=true;active=false;$('status').textContent='Player stopped: '+err.message;$('loading').textContent=err.message;$('stats').textContent=err.stack;if(tabs.unlocked)tabs.select('diagnostics');console.error(err);}
function frame(){
  requestAnimationFrame(frame);if(!game||!active||fault)return;
  try{
    const raw=game.clock()>>>0,delta=last===null?0:raw<(last>>>0)?raw:raw-last;
    last=raw;game.outer(delta);updateWebsite();presentGameFrame(canvas,ctx,game.paint,$('player'));updateSupports();
    if(game.exited){active=false;$('status').textContent='Game closed. Restart to play again.';}
    if(raw-lastStats>500){
      lastStats=raw;$('stats').textContent=`Profile: browser animation frames / original no-catch-up scheduler\nGame frame ${game.frame} · outer frame ${game.outerFrame} · remainder ${game.accumulator} ms\nRoom ${game.g[C.G_ROOMX]}, ${game.g[C.G_ROOMY]} · player ${game.player.get(C.P_X)}, ${game.player.get(C.P_Y)}\n${game.env.files.length} scripts · ${game.env.functions.filter(f=>f.code).length} script functions · ${game.paint.tiles.length} tiles\nMusic ${game.audio.musicPlaying()} · ${game.audio.musicPosition()} ms\n${game.traceEnabled?'Recording: '+game.trace.length+' events (last 50,000 retained)':'Trace recording off'}`;
    }
  }catch(err){error(err);}
  overview.update(game);hints.update();journal.update();
}
function selectSource(source){
  selectionVersion++;
  selectedSource=source;$('source-name').textContent=source.label;$('source-name').title=source.label;
  $('start').disabled=source.kind==='none';$('start').textContent=game?'Load selected game':'Load game';
  $('loading').textContent=source.kind==='none'?'':'Ready to load';
}
$('choose-file').onclick=()=>$('package').click();
$('package').onchange=event=>{const file=event.target.files[0];if(file)selectSource({kind:'file',file,label:file.name});event.target.value='';};
$('infinite-lives').onchange=event=>{game?.setInfiniteLives(event.target.checked);reload.checkpoint();};
$('freeze-energy').onchange=event=>{game?.setFreezeEnergy(event.target.checked);reload.checkpoint();};
const loadControls=['choose-url','open-library','clear-game','choose-file','infinite-lives','freeze-energy','show-supports','remember-session','volume','mute','fullscreen','restart','snapshot','record','trace','import','game-language','save-state','load-state'];
let remoteAbort=null;
function showURL(url=''){
  if(loading)return;selectionVersion++;pauseForStateFile();
  $('archive-url').value=url;$('url-status').textContent='';$('url-progress').hidden=true;updateURLLink();
  $('url-dialog').showModal();$('archive-url').focus();
}
function updateURLLink(){
  try{$('url-download').href=archiveURL($('archive-url').value);$('url-download').hidden=false;}
  catch{$('url-download').removeAttribute('href');$('url-download').hidden=true;}
}
async function loadURL(filename=''){
  if(loading)return;
  let url;try{url=archiveURL($('archive-url').value);}catch(err){$('url-status').textContent=err.message;return;}
  selectionVersion++;pauseForStateFile();loading=true;const unlock=lockStateControls(),controller=new AbortController();remoteAbort=controller;
  $('url-submit').disabled=true;$('archive-url').disabled=true;$('url-cancel').hidden=false;$('url-progress').hidden=false;$('url-progress').removeAttribute('value');
  $('url-status').textContent='Connecting…';let file;
  try{file=await downloadArchive(url,{signal:controller.signal,filename,onProgress:({received,total})=>{
    const mb=(received/1024/1024).toFixed(1),progress=$('url-progress');
    if(total){progress.max=total;progress.value=received;}else progress.removeAttribute('value');
    $('url-status').textContent=total?`${mb} / ${(total/1024/1024).toFixed(1)} MiB`:`${mb} MiB downloaded`;
  }});}catch(err){$('url-status').textContent=err.name==='AbortError'?'Download cancelled.':err.message;}
  finally{remoteAbort=null;loading=false;unlock();$('url-submit').disabled=false;$('archive-url').disabled=false;$('url-cancel').hidden=true;$('url-progress').hidden=true;}
  if(!file||controller.signal.aborted||!$('url-dialog').open)return;
  $('url-dialog').close();selectSource({kind:'file',file,label:file.name});await loadSelectedGame(null,true);
}
$('choose-url').onclick=()=>showURL();$('archive-url').oninput=updateURLLink;
$('url-form').onsubmit=event=>{event.preventDefault();loadURL();};
$('url-close').onclick=()=>{remoteAbort?.abort();$('url-dialog').close();};
$('url-cancel').onclick=()=>remoteAbort?.abort();
$('url-dialog').addEventListener('cancel',()=>remoteAbort?.abort());
$('url-dialog').addEventListener('close',()=>remoteAbort?.abort());
setupLibrary({onOpen:()=>{selectionVersion++;pauseForStateFile();},onOpenFile:()=>$('package').click(),onLoad:(url,name)=>{showURL(url);loadURL(name);}});
function stateMessage(message){$('state-file-status').textContent=message;$('state-file-status').hidden=!message;}
function pauseForStateFile(){
  if(!game)return;
  setActive(false);clockState.pause();waitingForResume=true;game.input.clear();
  if(!game.audio.paused){musicWasPaused=false;game.audio.musicPause(true);}
  languageClockPaused=false;
  $('resume').hidden=game.exited;$('resume').textContent='Paused — click to continue';
}
function lockStateControls(){
  const previous=['start',...loadControls].map(id=>[$(id),$(id).disabled]);
  for(const [control] of previous)control.disabled=true;
  return ()=>{for(const [control,disabled] of previous)control.disabled=disabled;};
}
$('clear-game').onclick=async()=>{
  if(loading)return;
  selectionVersion++;pauseForStateFile();loading=true;const unlock=lockStateControls();
  $('loading').textContent='Clearing the current game…';
  try{
    // Keep game-owned save files even if their last write was still pending.
    if(game&&storageKey&&game.vfs.writable.size)await saveStore.save(storageKey,game.vfs);
    await reload.forget();
    // Reinitialise every view and worker through the ordinary empty startup.
    // No remembered package remains, and pagehide cannot checkpoint it again.
    location.reload();
  }catch(err){
    loading=false;unlock();$('loading').textContent='Could not clear the game: '+err.message;
  }
};
$('save-state').onclick=async()=>{
  if(!game||loading)return;
  pauseForStateFile();loading=true;const unlock=lockStateControls();stateMessage('Preparing state file…');
  try{
    const label=reload.package?.label??game.title;
    const record={game:{label,storageKey,entries:game.vfs.entries,writable:game.vfs.writable,modified:game.vfs.modified,configPath:game.vfs.configPath},session:reload.record()};
    const file=await encodeStateFile(record),name=label.replace(/\.(zip|pak|tar)$/i,'').replace(/[<>:"/\\|?*\x00-\x1f]/g,'_').slice(0,120)||'dizzyage';
    download(name+'_'+new Date().toISOString().replace(/[:.]/g,'-')+'.dizzy-state',file,'application/octet-stream');
    stateMessage('State file downloaded, including the game. Return to Game to continue.');
  }catch(err){stateMessage('Could not save state: '+err.message);}
  finally{loading=false;unlock();reload.checkpoint();}
};
$('load-state').onclick=()=>{if(!loading)$('state-file').click();};
$('state-file').onchange=async event=>{
  const file=event.target.files[0];event.target.value='';if(!file||loading)return;
  selectionVersion++;pauseForStateFile();loading=true;const unlock=lockStateControls();
  stateMessage('Reading state file…');
  let record;
  try{record=await decodeStateFile(file);}
  catch(err){stateMessage('Could not load state: '+err.message);}
  finally{loading=false;unlock();}
  if(!record)return;
  const previous=selectedSource;
  // Importing an old checkpoint while its compatible update is loaded applies
  // the progress to the NEW package. It must not reinstall the embedded code.
  if(game&&!fault){
    try{
      if(compatibleUpdate(game,record)&&!sameGamePackage(game.vfs.entries,record.game.entries)){
        selectSource({kind:'cached',package:{label:reload.package?.label??game.title,storageKey,entries:game.vfs.entries,writable:game.vfs.writable,modified:game.vfs.modified,configPath:game.vfs.configPath},label:reload.package?.label??game.title});
        const loaded=await loadSelectedGame(null,true,record);
        if(!loaded){const reason=$('loading').textContent;selectSource(previous);stateMessage('Could not transfer state: '+reason);}
        return;
      }
    }catch(err){stateMessage('Could not transfer state: '+err.message);return;}
  }
  selectSource({kind:'state',package:record.game,label:record.game.label});
  const loaded=await loadSelectedGame(record.session,true);
  if(loaded)stateMessage('State loaded. Return to Game to continue.');
  else{const reason=$('loading').textContent;selectSource(previous);stateMessage('Could not load state: '+reason);}
};
async function loadSelectedGame(restored=null,automatic=false,transfer=null){
  if(loading||selectedSource.kind==='none')return false;
  tabs.select('game');
  const button=$('start');setActive(false);
  const previousSession=!restored&&game&&!fault?reload.record():null;
  const previousRecord=previousSession?{game:{label:reload.package?.label??game.title,storageKey,entries:game.vfs.entries,writable:game.vfs.writable,modified:game.vfs.modified,configPath:game.vfs.configPath},session:previousSession}:null;
  loading=true;button.disabled=true;button.textContent='Loading…';
  const controls=loadControls,fromState=selectedSource.kind==='state';stateMessage('');
  for(const id of controls)$(id).disabled=true;
  let audioContext,preparedAudio,committed=false;
  try{
    audioContext=new AudioContext({sampleRate:44100});
    if(automatic||restored){if(audioContext.state==='running')await audioContext.suspend();}else await audioContext.resume();
    $('loading').textContent='Opening game files…';let source;
    if(selectedSource.kind==='cached'||fromState){
      const cached=selectedSource.package,vfs=new VFS(cached.entries);vfs.writable=structuredClone(cached.writable);vfs.modified=structuredClone(cached.modified);vfs.configPath=cached.configPath;source={vfs,label:cached.label};
    }else if(selectedSource.kind==='file')source=await openGameFile(selectedSource.file);
    else throw Error('Choose a ZIP or PAK file.');
    const {vfs}=source;
    await prepareTileImages(vfs);
    // Upgrade an exact original to its bilingual package without restarting it.
    let upgraded=false;
    if(!restored&&game&&!fault&&!game.localization.enabled&&vfs.get('__player__/locales.json')&&await assetFingerprint(game.vfs)===await assetFingerprint(vfs)){
      restored=previousSession;upgraded=true;
    }
    const audio=preparedAudio=new AudioEngine(vfs,audioContext),clock=sessionClock({time:restored?.state.clock??0,frozen:Boolean(restored||automatic)});
    const next=new Runtime(vfs,{clock:clock.read,audio,infiniteLives:$('infinite-lives').checked,freezeEnergy:$('freeze-energy').checked,log:message=>console.debug('[GS9]',message)});
    if(!restored)next.compile();$('save-status').textContent='';
    // Only an explicit game-owned contract permits replacement of its code.
    let candidate=transfer??previousRecord,plan=null,transferred=false;
    if(!restored&&!candidate&&game&&fault)candidate=await reload.read();
    if(!restored&&candidate)plan=compatibleUpdate(next,candidate);
    if(transfer&&!plan)throw Error('This state has no compatible transfer path to the loaded game.');
    if(plan&&sameGamePackage(vfs.entries,candidate.game.entries)){
      restored=candidate.session;upgraded=true;plan=null;
      clock.time=restored.state.clock;clock.frozen=true;
    }
    // Normal saves remain independent of reload checkpoints.
    const key=upgraded?storageKey:restored?selectedSource.package.storageKey:await gameStorageKey(next);
    if(restored&&!key)throw Error('Saved game identity is missing. Click Try again to start the cached game.');
    let storedFiles=null;
    try{storedFiles=await saveStore.read(key);if(!fromState)mergeSaveFiles(vfs,storedFiles,{preferSource:selectedSource.kind!=='cached'});}
    catch(err){$('save-status').textContent='Stored saves could not be read: '+err.message;}
    if(plan)mergeSaveFiles(vfs,candidate.session.state.vfs);
    await audio.prepare((n,total)=>{$('loading').textContent=`Loading audio · ${n} / ${total}`;});
    clock.epoch=performance.now();
    if(restored){
      restoreSession(next,restored.state);muted=Boolean(restored.ui.muted);volume=volumePercent(restored.ui.volume,volume);next.input.clear();
      // Keep newer manual saves, even when restoring an older crash checkpoint.
      if(!fromState)mergeSaveFiles(vfs,storedFiles);
    }else if(plan){
      $('loading').textContent='Transferring progress to the updated game…';
      await new Promise(resolve=>setTimeout(resolve,0));
      transferred=await transferProgress(next,candidate,plan);
      if(transferred){
        if(audioContext.state==='running')await audioContext.suspend();
        await saveStore.backup(key,previousRecord??candidate);
        restored={...candidate.session,ui:{...candidate.session.ui,last:candidate.session.state.clock}};
        clock.time=candidate.session.state.clock;clock.frozen=true;
        muted=Boolean(restored.ui.muted);volume=volumePercent(restored.ui.volume,volume);
      }else if(transfer)throw Error('This snapshot is outside playable gameplay. Load it on its original package first.');
      else next.boot();
    }else next.boot();
    // Persist package/imported saves too, not only subsequent in-game writes.
    // A state import may rewind progress, but must not erase newer manual slots.
    mergeSaveFiles(vfs,storedFiles);
    await saveStore.save(key,vfs).catch(err=>{$('save-status').textContent='Could not store saves: '+err.message;});
    audio.master.gain.value=muted?0:volume/100;
    if(game){detachInput?.();game.audio.dispose?.();await game.audio.context?.close();}
    game=next;lastFailure='';storageKey=key;clockState=clock;last=restored?.ui.last??null;lastStats=clock.time>>>0;fault=false;active=false;musicWasPaused=restored?Boolean(restored.ui.musicWasPaused):next.audio.paused;waitingForResume=Boolean(restored||automatic);committed=true;
    audio.onWarning=updateAudioWarnings;updateAudioWarnings();
    vfs.onWrite=saveStorage;detachInput=attachInput(game,canvas);
    window.dizzy={snapshot:()=>game.snapshot(),get fault(){return fault;},get game(){return game;}};
    updateGameTitle();updateLanguage();
    $('infinite-lives').checked=game.infiniteLives;$('freeze-energy').checked=game.freezeEnergy;updateVolume();updateWebsite();
    $('welcome').hidden=true;$('record').textContent='Record trace';$('loading').textContent='';button.textContent='Game loaded';updateSlots();overview.reset(game,restored?.ui.overview);hints.attach(game,restored?.ui.hints);journal.attach(game,restored?.ui.journal);
    if(restored)$('map-zoom').value=restored.ui.mapZoom??'fit';
    presentGameFrame(canvas,ctx,game.paint,$('player'));updateSupports();overview.update(game);teleportTap.reset();$('teleport-status').textContent='';
    // Remember the package once; later checkpoints omit its immutable assets.
    const existing=restored&&!upgraded&&!transferred&&selectedSource.kind==='cached'?selectedSource.package:null;
    if(existing)existing.storageKey=key;
    await reload.adopt(game,selectedSource.label,existing);
    if(reload.package)reload.package.storageKey=key;
    $('previous-state').disabled=!(await saveStore.readBackup(key).catch(()=>null));
    if(transferred)stateMessage('Progress transferred to the updated game. Saves, journal and discovered rooms kept. Previous version backed up under Saves.');
  }catch(err){
    lastFailure=err.stack||err.message;preparedAudio?.dispose();await audioContext?.close();$('loading').textContent=err.message;button.disabled=false;button.textContent='Try again';console.error(err);
  }finally{
    loading=false;for(const id of controls)$(id).disabled=['choose-url','open-library','clear-game','choose-file','infinite-lives','freeze-energy','remember-session','volume','load-state'].includes(id)?false:!game;
    updateLanguage();
    if(committed){
      if(waitingForResume){$('resume').hidden=game.exited;$('resume').textContent='Session restored · click to continue';$('status').textContent=game.exited?'Game closed. Restart to play again.':'Restored · paused';}
      else if(tabs.current==='game'){canvas.focus();setActive(true);}
      if(tabs.current!=='game')handleTabChange(tabs.current);
    }
  }
  return committed;
}
$('start').onclick=()=>loadSelectedGame();
$('previous-state').onclick=async()=>{
  const key=storageKey;
  try{const record=await saveStore.readBackup(key);if(!record)throw Error('No previous-version backup.');download('previous-version.dizzy-state',await encodeStateFile(record),'application/octet-stream');}
  catch(err){stateMessage('Could not download backup: '+err.message);}
};
$('dismiss-website').onclick=()=>{if(game)game.externalWebsite=null;updateWebsite();reload.checkpoint();canvas.focus();};
canvas.addEventListener('focus',()=>resumePlayback());canvas.addEventListener('blur',()=>setActive(false));canvas.addEventListener('pointerdown',()=>{canvas.focus();resumePlayback();});$('resume').onclick=()=>{canvas.focus();resumePlayback();};
window.addEventListener('blur',()=>setActive(false));window.addEventListener('focus',()=>{if(document.activeElement===canvas&&!waitingForResume)resumePlayback();});document.addEventListener('visibilitychange',()=>{if(document.hidden)setActive(false);else if(document.activeElement===canvas&&!waitingForResume)resumePlayback();});
$('volume').oninput=()=>{volume=volumePercent($('volume').value,volume);if(volume>0)muted=false;updateVolume();try{localStorage.setItem(volumePreference,String(volume));}catch{}};
$('volume').onchange=()=>reload.checkpoint();
$('map-show-all').addEventListener('change',()=>reload.checkpoint());
$('map-coordinates').addEventListener('change',()=>{hints.update(true);journal.update(true);reload.checkpoint();});
$('mute').onclick=()=>{muted=!muted;updateVolume();canvas.focus();resumePlayback();};
$('fullscreen').onclick=async()=>{try{if(!document.fullscreenElement)await $('player').requestFullscreen();else await document.exitFullscreen();canvas.focus();}catch(err){$('status').textContent=err.message;}};
$('restart').onclick=()=>{game.command=C.CMD_START;game.exited=false;fault=false;canvas.focus();setActive(true);};
$('snapshot').onclick=()=>download('dizzyageweb-diagnostics.json',JSON.stringify({...game.snapshot(),audioOutput:game.audio.diagnostics()},null,2));
$('record').onclick=()=>{game.traceEnabled=!game.traceEnabled;if(game.traceEnabled){game.record('infinite-lives',game.infiniteLives);game.record('freeze-energy',game.freezeEnergy);}$('record').textContent=game.traceEnabled?'Stop recording':'Record trace';canvas.focus();};
$('trace').onclick=()=>download('dizzyageweb-trace.json',JSON.stringify({profile:'browser-raf-v1',game:game.env.globals.get('GAME_ID')?.value?.v??game.title,infiniteLives:game.infiniteLives,freezeEnergy:game.freezeEnergy,events:game.trace},null,2));
$('import').onchange=async event=>{const file=event.target.files[0],owner=game;if(!file||!owner)return;try{const bytes=new Uint8Array(await file.arrayBuffer());if(game!==owner||loading)throw Error('Game changed during import. Select the save again.');const id=game.env.globals.get('GAME_ID')?.value?.v,header='DIZZYAGE\r\n'+(typeof id==='string'?id+'\r\n':'');if(!bytesToString(bytes.subarray(0,header.length)).startsWith(header))throw Error('This save does not match the loaded game.');const name=`save${$('slot').value}.gam`;game.vfs.writable.set(name,bytes);game.vfs.modified.set(name,Math.max(Date.now(),(game.vfs.modified.get(name)??0)+1));await saveStorage();$('save-status').textContent=`Imported slot ${$('slot').value}. Load it from the game menu.`;}catch(err){$('save-status').textContent=err.message;}event.target.value='';};
document.addEventListener('keydown',event=>{if(document.activeElement!==canvas)return;if(event.code==='F9'){event.preventDefault();$('mute').click();}if(event.code==='F10'){event.preventDefault();$('fullscreen').click();}});
updateSlots();updateVolume();requestAnimationFrame(frame);
const initialSelection=selectionVersion;
reload.read().then(async cached=>{
  if(!cached||!reload.enabled||game||loading||selectionVersion!==initialSelection)return;
  selectedSource={kind:'cached',package:cached.game,label:cached.game.label};$('source-name').textContent=cached.game.label;$('source-name').title=cached.game.label;
  await loadSelectedGame(cached.session,true);
});
