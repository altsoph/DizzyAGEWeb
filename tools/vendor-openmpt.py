"""Vendor the JavaScript-only OpenMPT build; run only when updating the decoder."""
from pathlib import Path
import hashlib
import io
import tarfile
import urllib.request

VERSION = '0.8.10'
URL = f'https://lib.openmpt.org/files/libopenmpt/dev/libopenmpt-{VERSION}%2Brelease.dev.js.tar.gz'
ROOT = Path(__file__).resolve().parents[1]
archive = urllib.request.urlopen(URL).read()
assert hashlib.sha256(archive).hexdigest() == '71f930d56141cef1b45d4ecee423617a5daaf9068bb5e2bddd1ce4c3044071a9', 'Upstream archive changed'
with tarfile.open(fileobj=io.BytesIO(archive)) as tar:
    base = f'libopenmpt-{VERSION}+release/'
    original = tar.extractfile(base + 'bin/js/libopenmpt.js').read()
    source = original.decode('utf-8')
    # This build embeds the entire decoder as JavaScript. Remove the unused
    # environment/file loader and make all remaining lazy network paths fail.
    end = source.index('var out=console.log.bind(console);')
    source = '''var Module=libopenmpt;
const ENVIRONMENT_IS_NODE=false,ENVIRONMENT_IS_WORKER=true;
var thisProgram="openmpt";
var quit_=(status,error)=>{throw error;};
const networkUnavailable=()=>{throw Error("External decoder resources are disabled");};
const readAsync=networkUnavailable,readBinary=networkUnavailable;
''' + source[end:]
    # The upstream JavaScript-only runtime uses a *local* compatibility object
    # with this name. Rename it to make independence from the host API explicit.
    source = source.replace('WebAssembly', 'JSRuntime')
    source = source.replace('globalThis.XMLHttpRequest', 'false')
    source = source.replace('new XMLHttpRequest', 'networkUnavailable()')
    source = source.replace('fetch(', 'networkUnavailable(')
    source = source.replace('require("node:crypto")', 'networkUnavailable()')
    source = source.replace('/home/web_user', '/player') # virtual FS, not a host home
    # AudioWorkletGlobalScope has no TextDecoder. OpenMPT uses it for metadata.
    wrapper = '''/*! libopenmpt VERSION, OpenMPT project contributors, BSD-3-Clause.
 * JavaScript-only upstream build; adaptation: tools/vendor-openmpt.py.
 * Full notices: licenses/libopenmpt-NOTICE.txt. */
export function createOpenMPT(){
 return new Promise((resolve,reject)=>{
 const performance=globalThis.performance??{now:()=>(globalThis.currentTime??0)*1000};
 // Worklet fallback is only for the music mixer's variation/dither seed.
 // This is private to the decoder and is never a cryptographic API.
 const crypto=globalThis.crypto??{getRandomValues(view){for(let i=0;i<view.length;i++)view[i]=Math.random()*256;return view;}};
 const TextDecoder=globalThis.TextDecoder??class {
   decode(bytes){let s='';for(const b of bytes)s+=String.fromCharCode(b);try{return decodeURIComponent(escape(s));}catch{return s;}}
 };
 const libopenmpt={onRuntimeInitialized(){
   Object.defineProperty(Module,'heap',{get:()=>HEAPU8});resolve(Module);
 },onAbort:reject};
 try{
'''.replace('VERSION', VERSION)
    source = wrapper + source + '\n}catch(error){reject(error);}\n });\n}\n'
    target = ROOT / 'src/engine/vendor/openmpt.js'
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(source, encoding='utf-8', newline='\n')
    notice = f'libopenmpt {VERSION}\nUpstream: {URL}\nArchive SHA-256: {hashlib.sha256(archive).hexdigest()}\nJavaScript input SHA-256: {hashlib.sha256(original).hexdigest()}\n\n'
    for member in tar.getmembers():
        if member.isfile() and (member.name == base + 'license.txt' or '/licenses/' in member.name):
            notice += '\n===== ' + member.name.split('/')[-1] + ' =====\n\n'
            notice += tar.extractfile(member).read().decode('utf-8')
    (ROOT / 'licenses/libopenmpt-NOTICE.txt').write_text(notice, encoding='utf-8', newline='\n')
print(target)
