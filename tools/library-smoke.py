"""Exercise offline branding/library and explicit remote loading with a local HTTP fixture."""
import argparse
import json
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--game', type=Path, required=True)
parser.add_argument('--channel', default='chrome')
args = parser.parse_args()
archive = args.game.read_bytes()
report = {'checks': [], 'errors': []}
out = ROOT / 'test-results'
out.mkdir(exist_ok=True)

class ArchiveServer(BaseHTTPRequestHandler):
    def log_message(self, *_): pass
    def do_GET(self):
        self.send_response(200)
        if self.path != '/blocked': self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Access-Control-Expose-Headers', 'Content-Disposition')
        self.send_header('Content-Type', 'application/zip')
        self.send_header('Content-Disposition', 'attachment; filename="test-game.zip"')
        self.send_header('Content-Length', str(len(archive)))
        self.end_headers()
        try:
            for i in range(0,len(archive),16384):
                self.wfile.write(archive[i:i+16384]); self.wfile.flush()
                if self.path == '/slow': time.sleep(.12)
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError): pass

server = ThreadingHTTPServer(('127.0.0.1', 0), ArchiveServer)
threading.Thread(target=server.serve_forever, daemon=True).start()
base = f'http://127.0.0.1:{server.server_port}'
with sync_playwright() as pw:
    browser = pw.chromium.launch(channel=args.channel, headless=True)
    context = browser.new_context(viewport={'width':1280,'height':1100},accept_downloads=True)
    page = context.new_page()
    page.on('pageerror', lambda e: report['errors'].append(str(e)))
    context.set_offline(True)
    page.goto((ROOT/'index.html').as_uri())
    page.wait_for_function("[...document.images].every(i=>i.complete&&i.naturalWidth>0)")
    assert page.locator('#choose-folder').count() == 0
    assert page.locator('[role=tab]:visible').count() == 4
    page.screenshot(path=str(out/'new-player.png'),full_page=True)
    page.locator('#open-library').click()
    assert page.locator('.library-row').count() == 23
    assert page.locator('.library-row a').count() == 46
    page.locator('#library-search').fill('Teal')
    assert page.locator('.library-row').count() == 8
    page.locator('#library-search').fill('nothing matches this')
    assert page.locator('.library-row').count() == 0
    page.locator('#library-search').fill('')
    page.screenshot(path=str(out/'game-library.png'),full_page=True)
    page.locator('#library-close').click()
    report['checks'].append('offline startup; 23 library entries; title/author search; no folder picker; four tabs')
    assert page.locator('#open-appearance').count() == 0
    assert page.locator('#appearance-dialog').count() == 0
    page.evaluate("localStorage.setItem('dizzynewage.appearance.v1',JSON.stringify({frame:'wood',tabs:'steps',accent:'green',logo:'curled'}))")
    page.reload()
    assert page.locator('html').get_attribute('data-frame') == 'ribbon'
    assert page.locator('html').get_attribute('data-tabs') == 'blocks'
    assert page.locator('html').get_attribute('data-accent') == 'gold'
    assert page.locator('#welcome img').get_attribute('src').endswith('tail.png')
    assert page.locator('.credit-author .project-logo img').get_attribute('src').endswith('tail.png')
    for width in [390,320]:
        page.set_viewport_size({'width':width,'height':844})
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
    page.screenshot(path=str(out/'fixed-narrow.png'),full_page=True)
    page.set_viewport_size({'width':1280,'height':1100})
    page.screenshot(path=str(out/'fixed-player.png'),full_page=True)
    report['checks'].append('fixed ribbon/cartridges/gold/tail ignores old preferences; no appearance controls; footer logo; 320px layout')
    context.set_offline(False)

    def start_url(path):
        page.locator('#choose-url').click()
        page.locator('#archive-url').fill(base+path)
        page.locator('#url-submit').click()

    start_url('/blocked')
    page.wait_for_function("document.querySelector('#url-status').textContent.includes('CORS')")
    assert page.locator('#url-download').is_visible()
    assert not page.evaluate('!!window.dizzy?.game')
    page.locator('#url-close').click()
    start_url('/slow')
    page.wait_for_function("document.querySelector('#url-progress').value>0")
    page.locator('#url-cancel').click()
    page.wait_for_function("document.querySelector('#url-status').textContent==='Download cancelled.'")
    assert not page.evaluate('!!window.dizzy?.game')
    page.locator('#url-close').click()
    start_url('/download.php')
    page.wait_for_function("window.dizzy?.game && document.querySelector('#start').textContent==='Game loaded'",timeout=120000)
    assert not page.evaluate('dizzy.fault')
    assert page.locator('#source-name').inner_text() == 'test-game.zip'
    assert page.locator('#welcome').is_hidden()
    page.wait_for_function("!document.querySelector('#choose-url').disabled")
    assert 'paused' in page.locator('#status').inner_text().lower()
    page.locator('#screen').click()
    page.wait_for_timeout(400)
    assert page.evaluate('dizzy.game.frame')>0
    page.locator('#open-library').click()
    before=page.evaluate('({frame:dizzy.game.frame,time:dizzy.game.clock()})')
    page.wait_for_timeout(400)
    assert page.evaluate('({frame:dizzy.game.frame,time:dizzy.game.clock()})')==before
    page.locator('#library-close').click()
    start_url('/slow')
    page.wait_for_function("document.querySelector('#url-progress').value>0")
    page.keyboard.press('Escape')
    page.wait_for_function("!document.querySelector('#choose-url').disabled")
    assert page.evaluate('({frame:dizzy.game.frame,time:dizzy.game.clock()})')==before
    assert page.locator('#source-name').inner_text() == 'test-game.zip'
    report['checks'].append('actual cross-origin fetch from file://; CORS failure; progress/cancel/Escape; PHP filename; paused load; old game preserved on cancellation; library pauses simulation')
    page.locator('#volume').fill('73')
    # Synthetic native slot bytes test preservation separately from session data.
    page.evaluate("""()=>{dizzy.game.vfs.writable.set('save1.gam',new Uint8Array([8,6,7,5,3,0,9]));dizzy.game.vfs.modified.set('save1.gam',Date.now());}""")
    with page.expect_navigation(): page.locator('#clear-game').click()
    page.wait_for_timeout(500)
    assert not page.evaluate('!!window.dizzy?.game')
    assert page.locator('#welcome').is_visible()
    assert page.locator('#start').is_disabled()
    assert page.locator('#source-name').inner_text() == 'No file selected'
    assert page.locator('#volume').input_value() == '73'
    assert page.locator('#remember-session').is_checked()
    assert page.locator('[role=tab]:visible').count() == 4
    assert page.locator('#save-state').is_disabled()
    assert page.locator('#game-title').inner_text() == 'No game loaded'
    assert page.evaluate("""async()=>{
      const db=await new Promise((ok,no)=>{const r=indexedDB.open('dizzyage-player-sessions-v1');r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error);});
      const game=await new Promise((ok,no)=>{const r=db.transaction('game').objectStore('game').get('current');r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error);});db.close();return !game;
    }""")
    page.reload();page.wait_for_timeout(400)
    assert not page.evaluate('!!window.dizzy?.game'), 'Old game restored after clear and reload'
    # A file selected but not loaded must also be cleared.
    page.locator('#package').set_input_files(str(args.game.resolve()))
    assert not page.locator('#start').is_disabled()
    with page.expect_navigation(): page.locator('#clear-game').click()
    assert page.locator('#start').is_disabled()
    page.locator('#package').set_input_files(str(args.game.resolve()))
    page.locator('#start').click()
    page.wait_for_function("window.dizzy?.game && !document.querySelector('#clear-game').disabled",timeout=120000)
    assert page.evaluate("Array.from(dizzy.game.vfs.writable.get('save1.gam'))") == [8,6,7,5,3,0,9]
    report['checks'].append('Clear game removes runtime, selected file and reload package; reload stays empty; native slot bytes, volume and Remember session retained; reopening game works')
    browser.close()
server.shutdown()
assert not report['errors'],report['errors']
(out/'library-smoke.json').write_text(json.dumps(report,indent=2),encoding='utf-8')
print(json.dumps(report,indent=2))
