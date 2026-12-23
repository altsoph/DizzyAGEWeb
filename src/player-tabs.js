export class PlayerTabs{
  constructor({onChange=()=>{},onUnlock=()=>{},onLock=()=>{}}={}){
    this.onChange=onChange;this.onUnlock=onUnlock;this.onLock=onLock;this.current='game';this.unlocked=false;this.sequence='';this.lastKey=0;
    this.list=document.getElementById('player-tabs');
    this.buttons=[...this.list.querySelectorAll('[role="tab"]')];
    this.panels=new Map(this.buttons.map(button=>[button.dataset.tab,document.getElementById(button.getAttribute('aria-controls'))]));
    for(const button of this.buttons)button.addEventListener('click',()=>this.select(button.dataset.tab));
    this.list.addEventListener('keydown',event=>{
      const current=this.buttons.find(button=>button===event.target);if(!current)return;
      const visible=this.buttons.filter(button=>!button.hidden),index=visible.indexOf(current);let next;
      if(event.key==='ArrowRight')next=(index+1)%visible.length;
      else if(event.key==='ArrowLeft')next=(index+visible.length-1)%visible.length;
      else if(event.key==='Home')next=0;
      else if(event.key==='End')next=visible.length-1;
      else return;
      event.preventDefault();visible[next].focus();this.select(visible[next].dataset.tab);
    });
    for(const trigger of document.querySelectorAll('[data-secret-trigger]'))trigger.addEventListener('dblclick',event=>{event.preventDefault();this.unlock();});
    document.getElementById('hide-advanced').addEventListener('click',()=>this.lock());
    document.addEventListener('keydown',event=>{
      if(event.repeat||event.isComposing)return;
      if(event.ctrlKey||event.metaKey||event.altKey||event.target.closest?.('input,textarea,select,[contenteditable]:not([contenteditable="false"])')){this.sequence='';return;}
      const now=performance.now();if(now-this.lastKey>3000)this.sequence='';this.lastKey=now;
      const letter=/^Key[A-Z]$/.test(event.code)?event.code.slice(3).toUpperCase():event.key.toUpperCase();
      this.sequence+=letter;
      while(this.sequence&&!('XYZZY'.startsWith(this.sequence)))this.sequence=this.sequence.slice(1);
      if(this.sequence==='XYZZY'){
        this.sequence='';event.preventDefault();event.stopImmediatePropagation();this.unlock();
      }
    },true);
  }
  select(name){
    const target=this.buttons.find(button=>button.dataset.tab===name);
    if(!target||target.hidden||name===this.current)return false;
    const previous=this.current;this.current=name;
    for(const button of this.buttons){
      const active=button===target;button.setAttribute('aria-selected',String(active));button.tabIndex=active?0:-1;
      this.panels.get(button.dataset.tab).hidden=!active;
    }
    this.onChange(name,previous);
    this.panels.get(previous).dispatchEvent(new Event('tabchange'));
    this.panels.get(name).dispatchEvent(new Event('tabchange'));
    return true;
  }
  unlock(){
    if(this.unlocked)return;
    this.unlocked=true;
    for(const button of this.buttons)button.hidden=false;
    document.getElementById('tab-notice').textContent='Advanced tabs enabled';
    this.onUnlock();
  }
  lock(){
    if(this.buttons.find(button=>button.dataset.tab===this.current)?.hasAttribute('data-secret'))this.select('game');
    this.unlocked=false;this.sequence='';
    this.onLock();
    for(const button of this.buttons)if(button.hasAttribute('data-secret'))button.hidden=true;
    document.getElementById('tab-notice').textContent='';
    this.buttons.find(button=>button.dataset.tab===this.current).focus();
  }
}
