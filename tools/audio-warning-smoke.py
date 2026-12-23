"""Exercise visible audio warnings in an isolated offline player.

Usage: python tools/audio-warning-smoke.py /path/to/dizzy.pak
The supplied PAK is read only; extra files are added to temporary test ZIPs.
"""
import argparse,hashlib,json,tempfile,zipfile
from pathlib import Path
from playwright.sync_api import sync_playwright

ap=argparse.ArgumentParser(description=__doc__);ap.add_argument('game',type=Path);args=ap.parse_args()
root=Path(__file__).resolve().parents[1];source=args.game.resolve();data=source.read_bytes();digest=hashlib.sha256(data).hexdigest()
with tempfile.TemporaryDirectory(prefix='dizzy-audio-warning-') as tmp:
    fixture=Path(tmp)/'unsupported-audio.zip'
    with zipfile.ZipFile(fixture,'w',zipfile.ZIP_DEFLATED) as z:
        z.writestr('dizzy.pak',data);z.writestr('data/music/99999 unsupported.flac',b'fixture')
        z.writestr('data/samples/99998 metadata.xmp',b'<metadata/>')
    with sync_playwright() as p:
        browser=p.chromium.launch(channel='chrome',headless=True);context=browser.new_context();context.set_offline(True)
        page=context.new_page();errors=[];page.on('pageerror',lambda error:errors.append(str(error)))
        page.goto((root/'index.html').as_uri());page.locator('#tab-saves').click();page.locator('#remember-session').uncheck();page.locator('#tab-game').click()
        page.locator('#package').set_input_files(str(fixture));page.locator('#start').click()
        page.wait_for_function("window.dizzy?.game && document.querySelector('#start').textContent==='Game loaded' && !document.querySelector('#choose-file').disabled",timeout=60000)
        page.locator('#audio-warning-summary').click()
        assert page.locator('#audio-warnings').is_visible()
        assert '99999 unsupported.flac' in page.locator('#audio-warning-list').inner_text()
        assert 'metadata.xmp' not in page.locator('#audio-warning-list').inner_text()
        # Stop requests remain quiet. Missing IDs report once and stay nonfatal.
        before=page.locator('#audio-warning-list li').count()
        page.evaluate('dizzy.game.audio.musicPlay(-1)')
        assert page.locator('#audio-warning-list li').count()==before
        page.evaluate('()=>{for(let i=0;i<100;i++){dizzy.game.audio.musicPlay(99999);dizzy.game.audio.samplePlay(99997);}}')
        assert page.locator('#audio-warning-list li').count()==before+2
        assert 'Music track 99999' in page.locator('#audio-warning-list').inner_text()
        assert 'Sound effect 99997' in page.locator('#audio-warning-list').inner_text()
        assert not page.evaluate('dizzy.fault')
        assert len(page.evaluate('dizzy.game.audio.diagnostics().warnings'))==before+2
        # Loading the clean game clears the fixture's warning history.
        page.locator('#package').set_input_files(str(source));page.locator('#start').click()
        page.wait_for_function("window.dizzy?.game && document.querySelector('#start').textContent==='Game loaded' && !document.querySelector('#choose-file').disabled",timeout=60000)
        assert page.locator('#audio-warnings').is_hidden()
        assert not errors,errors
        print(json.dumps({'unsupportedFileVisible':True,'companionFilesIgnored':True,'missingRequestsDeduplicated':True,'intentionalSilenceQuiet':True,'newGameClearsWarnings':True,'errors':errors}))
        context.close();browser.close()
assert hashlib.sha256(source.read_bytes()).hexdigest()==digest
