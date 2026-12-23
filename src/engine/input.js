import {gameConfig} from './config.js';
export const KEY_CODES={Escape:1,Digit1:2,Digit2:3,Digit3:4,Digit4:5,Digit5:6,Digit6:7,Digit7:8,Digit8:9,Digit9:10,Digit0:11,Minus:12,Equal:13,Backspace:14,Tab:15,BracketLeft:26,BracketRight:27,Enter:28,Semicolon:39,Quote:40,Backquote:41,Backslash:43,Comma:51,Period:52,Slash:53,Space:57,Home:199,PageUp:201,End:207,PageDown:209,Insert:210,Delete:211,ArrowUp:200,ArrowLeft:203,ArrowRight:205,ArrowDown:208};
Object.assign(KEY_CODES,{Numpad0:82,Numpad1:79,Numpad2:80,Numpad3:81,Numpad4:75,Numpad5:76,Numpad6:77,Numpad7:71,Numpad8:72,Numpad9:73,NumpadDecimal:83,NumpadAdd:78,NumpadSubtract:74,NumpadMultiply:55,NumpadDivide:181,NumpadEnter:156});
for(let i=1;i<=12;i++)KEY_CODES['F'+i]=i<=10?58+i:76+i;
Object.assign(KEY_CODES,{ControlLeft:0x1d,ControlRight:0x9d,ShiftLeft:0x2a,ShiftRight:0x36,AltLeft:0x38,AltRight:0xb8});
for(const [row,start]of [['QWERTYUIOP',16],['ASDFGHJKL',30],['ZXCVBNM',44]])[...row].forEach((c,i)=>KEY_CODES['Key'+c]=start+i);
export const asciiForCode=code=>{const key=Object.keys(KEY_CODES).find(k=>KEY_CODES[k]===code);return key?.startsWith('Key')?key.charCodeAt(3)+32:key?.startsWith('Digit')?key.charCodeAt(5):key==='Space'?32:key==='Enter'?13:0;};
export const codeForAscii=ascii=>Number(Object.values(KEY_CODES).find(code=>asciiForCode(code)===(ascii|32))??0);
const aliases=[['KeyA'],['KeyD'],['KeyW'],['KeyS'],['KeyJ'],['Space'],['KeyQ']];
export function attachInput(runtime,element){
  const config=gameConfig(runtime.vfs),byCode=new Map(Object.entries(KEY_CODES).map(([k,v])=>[v,k]));
  const reserved=new Set(aliases.flat());
  const controls=config.keys.map((keys,i)=>[...keys.map(k=>byCode.get(k)).filter(k=>k&&!reserved.has(k)),...aliases[i]]);
  const held=new Set(),originalClear=runtime.input.clear;runtime.input.clear=()=>{held.clear();originalClear();};const update=()=>{runtime.input.held=controls.reduce((mask,keys,i)=>mask|(keys.some(k=>held.has(k))?1<<i:0),0);};
  const event=(e,down)=>{
    if(!config.inputEnabled||!KEY_CODES[e.code])return;
    if(e.target!==element&&!element.contains(e.target))return;
    e.preventDefault();if(e.repeat)return;
    const code=KEY_CODES[e.code];if(down){held.add(e.code);runtime.input.keys.add(code);}else{held.delete(e.code);runtime.input.keys.delete(code);}
    if(runtime.input.queue.length<64)runtime.input.queue.push({code,value:Number(down)});update();
  };
  const keydown=e=>event(e,true),keyup=e=>event(e,false);element.addEventListener('keydown',keydown);element.addEventListener('keyup',keyup);
  const clear=()=>{held.clear();runtime.input.clear();};element.addEventListener('blur',clear);
  return ()=>{clear();runtime.input.clear=originalClear;element.removeEventListener('keydown',keydown);element.removeEventListener('keyup',keyup);element.removeEventListener('blur',clear);};
}
