"""Offline navigation-assist checks with an external, standard-player game fixture."""
import argparse
import json
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--game', type=Path, required=True)
parser.add_argument('--entry', type=Path, default=ROOT / 'index.html')
parser.add_argument('--channel', default='chrome')
args = parser.parse_args()
output = ROOT / 'test-results'
output.mkdir(exist_ok=True)
report = {'checks': [], 'errors': [], 'network': []}

with sync_playwright() as pw:
    browser = pw.chromium.launch(channel=args.channel, headless=True)
    context = browser.new_context(viewport={'width': 1280, 'height': 1100})
    context.set_offline(True)
    page = context.new_page()
    page.on('pageerror', lambda e: report['errors'].append(str(e)))
    page.on('request', lambda r: report['network'].append(r.url) if r.url.startswith(('http:', 'https:')) else None)
    page.goto(args.entry.resolve().as_uri())
    assert page.locator('#navigation-tools').is_hidden()
    assert page.locator('#map-teleport').is_hidden()
    page.locator('#package').set_input_files(str(args.game.resolve()))
    page.locator('#start').click()
    page.wait_for_function("window.dizzy?.game && document.querySelector('#start').textContent==='Game loaded'", timeout=120000)
    # Advance ordinary title/intro dialogs using real keys, never by changing
    # game flags or teleporting into a fabricated playable starting state.
    playable = '!dizzy.game.player.get(0) && !dizzy.game.g[11] && !dizzy.game.latent.frames.length && dizzy.game.map.width>0'
    for _ in range(24):
        page.locator('#screen').focus()
        page.wait_for_timeout(650)
        if page.evaluate(playable):
            break
        page.keyboard.press('Enter', delay=100)
    try:
        page.wait_for_function(playable, timeout=15000)
    except Exception:
        page.screenshot(path=str(output / 'navigation-start.png'), full_page=True)
        print(json.dumps(page.evaluate('dizzy.snapshot()'), ensure_ascii=True))
        raise
    page.locator('#tab-map').click()
    page.wait_for_function("!document.querySelector('#map-screen').hidden", timeout=30000)

    def position():
        return page.evaluate('dizzy.snapshot().player')

    def target():
        return page.evaluate('''() => {
          const r=dizzy.game,p=r.player.data,m=r.map,rx=r.g[3],ry=r.g[4];
          const phase=((r.env.globals.get('PLAYER_BEGINX')?.value?.v??0)%4+4)%4;
          for(let y=20;y<m.roomH-20;y+=2)for(let x=12+phase;x<m.roomW-12;x+=4){
            if(Math.abs(x+rx*m.roomW-p[4])<8 && Math.abs(y+ry*m.roomH-p[5])<8)continue;
            let clear=true;
            for(let yy=y-10;yy<y+10;yy++)for(let xx=x-8;xx<x+8;xx++)if(r.density[r.materialAt(xx,yy)]===2)clear=false;
            if(clear)return {x:x+rx*m.roomW,y:y+ry*m.roomH};
          }
          throw Error('Fixture room has no free placement');
        }''')

    def aim(point):
        page.locator('#map-scroll').scroll_into_view_if_needed()
        coords = page.evaluate('''point => {
          const c=document.querySelector('#map-screen'),s=document.querySelector('#map-scroll'),m=dizzy.game.map;
          const u=(point.x+.2)/(m.width*m.roomW),v=(point.y+.2)/(m.height*m.roomH);
          const r=c.getBoundingClientRect();s.scrollLeft=u*r.width-s.clientWidth/2;s.scrollTop=v*r.height-s.clientHeight/2;
          const b=c.getBoundingClientRect();return {x:b.left+u*b.width,y:b.top+v*b.height};
        }''', point)
        page.mouse.move(coords['x'], coords['y'])
        page.mouse.click(coords['x'], coords['y'])

    point = target()
    aim(point)
    before = position()
    page.keyboard.press('KeyT'); page.keyboard.press('KeyT')
    assert position() == before, 'Teleport active before unlock'
    page.locator('#secret-trigger').dblclick()
    assert page.locator('#map-teleport').is_visible()
    for zoom in ['4', 'quarter', 'native']:
        page.locator('#map-zoom').select_option(zoom)
        page.wait_for_function("!document.querySelector('#map-screen').hidden && !document.querySelector('#map-zoom').disabled", timeout=30000)
        point = target(); expected_x = point['x']
        if zoom == 'native':
            point['x'] += 1  # An off-grid click must not shift the walking phase.
        aim(point); before = position()
        page.keyboard.down('KeyT'); page.keyboard.down('KeyT')
        assert position() == before, 'Key repeat teleported'
        page.keyboard.up('KeyT'); page.keyboard.press('KeyT')
        actual = position()
        assert actual[4:6] == [expected_x, point['y']], page.locator('#teleport-status').inner_text()
        assert f"Teleported to {expected_x}, {point['y']}" in page.locator('#teleport-status').inner_text()
        assert 'Teleported' in page.locator('#teleport-status').inner_text()
        report['checks'].append('exact paused teleport at map zoom ' + zoom)
    page.locator('#tab-game').click()
    page.locator('#show-supports').check()
    assert page.locator('#support-overlay').is_visible()
    before = page.evaluate('dizzy.snapshot()')
    page.locator('#show-supports').uncheck(); page.locator('#show-supports').check()
    assert page.evaluate('dizzy.snapshot()') == before, 'Overlay changed game state'
    assert page.evaluate("(()=>{const c=document.querySelector('#support-overlay');return c.getContext('2d').getImageData(0,0,c.width,c.height).data.some((v,i)=>i%4===3&&v>0)})()")
    page.screenshot(path=str(output / 'navigation-supports.png'), full_page=True)
    report['checks'].append('live support overlay visible, zero simulation changes')
    page.locator('#tab-settings').click(); page.locator('#hide-advanced').click()
    assert page.locator('#support-overlay').is_hidden()
    assert page.locator('#navigation-tools').is_hidden()
    assert not page.locator('#show-supports').is_checked()
    page.locator('#tab-map').click(); aim(target()); before = position()
    page.keyboard.press('KeyT'); page.keyboard.press('KeyT')
    assert position() == before
    report['checks'].append('locking disables both tools immediately')
    page.locator('#tab-game').click(); page.locator('#screen').click()
    frame = page.evaluate('dizzy.game.frame')
    page.wait_for_function('(frame)=>dizzy.game.frame>frame+8', arg=frame)
    assert not page.evaluate('dizzy.fault')
    report['checks'].append('ordinary gameplay resumes after teleport')
    page.locator('#secret-trigger').dblclick(); page.locator('#show-supports').check()
    page.locator('#tab-saves').click()
    page.wait_for_function("document.querySelector('#session-status').textContent==='Saved for reload'", timeout=30000)
    page.wait_for_timeout(500)
    before = position(); page.reload()
    page.wait_for_function("window.dizzy?.game && document.querySelector('#start').textContent==='Game loaded'", timeout=120000)
    assert position() == before
    assert page.locator('#navigation-tools').is_hidden()
    assert page.locator('#support-overlay').is_hidden()
    assert page.locator('#map-teleport').is_hidden()
    report['checks'].append('reload preserves teleported progress with advanced tools off')
    assert not report['errors'], report['errors']
    assert not report['network'], report['network']
    browser.close()

(output / 'navigation-report.json').write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
print(json.dumps(report, ensure_ascii=True, indent=2))
