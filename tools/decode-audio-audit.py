"""Decode an inventory corpus in isolated offline Chromium using player code.

Requires Python playwright and installed Chrome. Run npm run build first.
Usage: python tools/decode-audio-audit.py /path/to/audit
"""
import argparse,base64,json,subprocess,time
from collections import Counter
from pathlib import Path
from playwright.sync_api import sync_playwright

ap=argparse.ArgumentParser(description=__doc__);ap.add_argument('audit',type=Path);args=ap.parse_args()
root=Path(__file__).resolve().parents[1];out=args.audit.resolve()
inventory=json.loads((out/'inventory.json').read_text(encoding='utf-8'))
helper=subprocess.check_output(['node',str(root/'tools/audio-audit-bundle.mjs')],cwd=root).decode('utf-8')
results=[]
with sync_playwright() as p:
    browser=p.chromium.launch(channel='chrome',headless=True)
    context=browser.new_context();context.set_offline(True)
    page=context.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
    page.add_init_script('Object.defineProperty(globalThis,"WebAssembly",{value:undefined,configurable:true});')
    page.goto((root/'index.html').as_uri());page.add_script_tag(content=helper)
    cdp=context.new_cdp_session(page)
    with (out/'decode-results.jsonl').open('w',encoding='utf-8') as log:
        for i,asset in enumerate(inventory['assets']):
            name=asset['references'][0]['path'];started=time.monotonic()
            data=base64.b64encode((out/'corpus'/asset['file']).read_bytes()).decode('ascii')
            result=page.evaluate('([name,data])=>runAudioAudit(name,data)',[name,data])
            result.update(file=asset['file'],seconds=round(time.monotonic()-started,3));results.append(result)
            log.write(json.dumps(result)+'\n');log.flush()
            if i%20==0 or result['status']!='decoded': print(json.dumps({'done':i+1,'total':len(inventory['assets']),**result}),flush=True)
            if i%50==0: cdp.send('HeapProfiler.collectGarbage')
    context.close();browser.close()
summary={'assets':len(results),'status':dict(Counter(r['status'] for r in results)),'formats':inventory['summary']['formats'],'pageErrors':errors,'scope':'Full browser decoding for WAV/OGG/YM; metadata plus first ten seconds of PCM for tracker modules. Not a complete gameplay or listening audit.'}
(out/'decode-summary.json').write_text(json.dumps(summary,indent=2),encoding='utf-8')
print(json.dumps(summary),flush=True)
