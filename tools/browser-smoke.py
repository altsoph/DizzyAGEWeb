"""Offline browser checks; requires Python Playwright and an installed browser.

Run with a game archive as a fixture. No personal saves are shipped in this repo.
"""
import argparse
import json
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--game", type=Path, required=True, help="External ZIP or PAK fixture")
parser.add_argument("--entry", type=Path, default=ROOT / "index.html")
parser.add_argument("--channel", default="chrome", help="Installed Chrome/Edge Playwright channel")
parser.add_argument("--expect-ym", action="store_true")
parser.add_argument("--expect-bilingual", action="store_true")
parser.add_argument("--state", type=Path, help="Optional existing portable state to import separately")
args = parser.parse_args()
output = ROOT / "test-results"
output.mkdir(exist_ok=True)
report = {"browser": args.channel, "errors": [], "network": [], "checks": []}

INSTRUMENT = """
window.workerLog=[]; const BaseWorker=Worker;
window.Worker=class extends BaseWorker {
  constructor(url,options){
    super(url,options);
    const log={name:options?.name,url,messages:0,errors:[]};workerLog.push(log);
    this.addEventListener('message',()=>log.messages++);
    this.addEventListener('error',e=>log.errors.push(e.message));
  }
};
"""

with sync_playwright() as p:
    browser = p.chromium.launch(channel=args.channel, headless=True)

    def new_page():
        context = browser.new_context(viewport={"width": 1280, "height": 1100}, accept_downloads=True)
        context.set_offline(True)
        context.add_init_script(INSTRUMENT)
        page = context.new_page()
        page.on("pageerror", lambda e: report["errors"].append(str(e)))
        page.on("request", lambda r: report["network"].append(r.url) if r.url.startswith(("http:", "https:")) else None)
        page.goto(args.entry.resolve().as_uri())
        return context, page

    def loaded(page):
        page.wait_for_function("window.dizzy?.game && document.querySelector('#start').textContent==='Game loaded'", timeout=120000)
        assert not page.evaluate("dizzy.fault"), page.locator("#status").inner_text()

    def hold(page, key, ms=140):
        page.keyboard.down(key)
        page.wait_for_timeout(ms)
        page.keyboard.up(key)

    def snapshot(page):
        return page.evaluate("dizzy.snapshot()")

    def import_state(page, filename):
        page.locator("#state-file").set_input_files(str(filename.resolve()))
        loaded(page)
        page.wait_for_function("document.querySelector('#state-file-status').textContent.startsWith('State loaded')")
        assert "paused" in page.locator("#status").inner_text().lower()

    context, page = new_page()
    page.wait_for_timeout(200)
    assert page.locator("#start").is_disabled()
    assert page.locator("#volume").input_value() == "50"
    assert not page.evaluate("Boolean(window.dizzy)")
    assert page.locator('[role="tab"]:visible').count() == 4
    assert page.locator('[role="tabpanel"]:visible').count() == 1
    assert page.locator('details:not(#audio-warnings)').count() == 0
    assert page.locator('#audio-warnings').is_hidden()
    assert page.title() == 'DizzyAGE Web'
    assert page.locator('#secret-trigger').inner_text() == 'A'
    assert page.locator('.brand').inner_text() == 'DizzyAGE Web'
    page.locator('.welcome-brand [data-secret-trigger]').dblclick()
    assert page.locator('[role="tab"]:visible').count() == 8
    page.locator('#tab-settings').click()
    page.locator('#hide-advanced').click()
    assert page.locator('[role="tab"]:visible').count() == 4
    assert 'DizzyAGE and GS9 are created and copyrighted by Alexandru Simion' in page.locator('footer').inner_text()
    assert page.locator('#save-state').is_hidden()
    page.locator('#tab-game').focus()
    page.keyboard.press('ArrowLeft')
    assert page.locator('#tab-saves').get_attribute('aria-selected') == 'true'
    assert page.locator('#load-state').is_visible()
    page.keyboard.press('ArrowRight')
    assert page.locator('#tab-game').get_attribute('aria-selected') == 'true'
    page.screenshot(path=str(output / "empty-desktop.png"), full_page=True)
    page.set_viewport_size({"width": 390, "height": 844})
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), "Small-screen overflow"
    page.screenshot(path=str(output / "empty-narrow.png"), full_page=True)
    page.set_viewport_size({"width": 1280, "height": 1100})
    report["checks"].append("clean offline start and narrow layout")

    page.locator("#package").set_input_files(str(args.game.resolve()))
    page.locator("#start").click()
    loaded(page)
    page.wait_for_timeout(1000)
    page.locator("#screen").focus()
    hold(page, "Enter")
    page.wait_for_timeout(1000)
    hold(page, "Enter")
    page.wait_for_timeout(800)
    before = page.evaluate("dizzy.game.frame")
    hold(page, "ArrowRight", 350)
    page.wait_for_timeout(300)
    assert page.evaluate("dizzy.game.frame") > before
    assert not page.evaluate("dizzy.fault")
    page.screenshot(path=str(output / "game-desktop.png"), full_page=True)
    report["checks"].append("game package, keyboard and advancing frames")

    # Leaving gameplay freezes the simulation clock, not only animation frames.
    page.locator('#screen').focus()
    page.keyboard.down('ArrowRight')
    page.locator('#tab-map').click()
    page.keyboard.up('ArrowRight')
    paused_view = page.evaluate('({frame:dizzy.game.frame,clock:dizzy.game.clock()})')
    page.wait_for_timeout(800)
    assert page.evaluate('({frame:dizzy.game.frame,clock:dizzy.game.clock()})') == paused_view
    assert page.evaluate('dizzy.game.input.held') == 0
    assert page.evaluate('!dizzy.game.audio.current || dizzy.game.audio.paused')
    page.locator('#tab-dialogues').click()
    page.locator('#journal-search').focus()
    page.keyboard.type('xyzzy', delay=40)
    assert page.locator('[role="tab"]:visible').count() == 4, 'Typing in search unlocked advanced tabs'
    page.locator('#journal-search').fill('')
    page.locator('#tab-map').click()
    page.keyboard.type('xyzzy', delay=40)
    assert page.locator('[role="tab"]:visible').count() == 8
    page.locator('#tab-settings').click()
    page.locator('#hide-advanced').click()
    assert page.locator('[role="tab"]:visible').count() == 4
    assert page.locator('#tab-game').get_attribute('aria-selected') == 'true'
    page.locator('#secret-trigger').dblclick()
    assert page.locator('[role="tab"]:visible').count() == 8
    for tab in ['map','dialogues','saves','settings','collectibles','help','diagnostics']:
        page.locator('#tab-'+tab).click()
        assert page.locator('[role="tabpanel"]:visible').count() == 1
        assert page.evaluate('({frame:dizzy.game.frame,clock:dizzy.game.clock()})') == paused_view
    page.locator('#tab-dialogues').click()
    page.locator('#journal-return').click()
    page.wait_for_timeout(400)
    assert page.evaluate('dizzy.game.frame') > paused_view['frame']
    assert page.locator('#tab-game').get_attribute('aria-selected') == 'true'
    report['checks'].append('four default tabs, keyboard navigation, both secret triggers, search isolation and exact tab pause')

    # Export is also an explicit pause, making exact restore comparisons possible.
    page.locator("#tab-saves").click()
    with page.expect_download() as download:
        page.locator("#save-state").click()
    download.value.save_as(output / "before-language.dizzy-state")
    paused = snapshot(page)
    if args.expect_bilingual:
        page.locator("#tab-game").click()
        page.locator("#game-language").select_option("ru")
        assert page.evaluate("dizzy.game.localization.language") == "ru"
        after = snapshot(page)
        for field in ["frame", "player", "room", "game", "latent"]:
            assert paused[field] == after[field], f"Language change altered {field}"
        page.locator("#game-language").select_option("en")
        report["checks"].append("bilingual switching preserves gameplay state")

    page.locator("#tab-map").click()
    page.wait_for_function("!document.querySelector('#map-screen').hidden", timeout=30000)
    assert "unavailable" not in page.locator("#map-status").inner_text().lower()
    for zoom in ["quarter", "native", "fit"]:
        page.locator("#map-zoom").select_option(zoom)
        page.wait_for_function("!document.querySelector('#map-screen').hidden && !document.querySelector('#map-zoom').disabled", timeout=30000)
    page.locator("#secret-trigger").dblclick()
    page.locator("#tab-collectibles").click()
    page.locator("#hint-enabled").check()
    page.wait_for_function("workerLog.some(w=>w.name==='dizzy-collectibles'&&w.messages>0)", timeout=30000)
    workers = page.evaluate("workerLog")
    report["workers"] = [{"name": w["name"], "messages": w["messages"], "errors": w["errors"]} for w in workers]
    assert all(w["url"].startswith("blob:") and not w["errors"] for w in workers)
    for name in ["dizzy-overview", "dizzy-collectibles"] + (["dizzy-ym"] if args.expect_ym else []):
        assert any(w["name"] == name and w["messages"] > 0 for w in workers), name
    report["map"] = page.locator("#map-status").inner_text()
    report["checks"].append("embedded map, hint and audio workers; map resolutions")

    page.locator("#tab-saves").click()
    with page.expect_download() as download:
        page.locator("#save-state").click()
    state = output / "roundtrip.dizzy-state"
    download.value.save_as(state)
    expected = snapshot(page)
    page.wait_for_function("document.querySelector('#session-status').textContent==='Saved for reload'", timeout=30000)
    page.wait_for_timeout(400)
    page.reload()
    loaded(page)
    assert page.locator('[role="tab"]:visible').count() == 4
    assert "paused" in page.locator("#status").inner_text().lower()
    assert snapshot(page) == expected, "Reload changed the paused state"
    report["checks"].append("reload restores exact paused engine state")
    page.screenshot(path=str(output / "restored-desktop.png"), full_page=True)
    context.close()

    context, page = new_page()
    import_state(page, state)
    assert snapshot(page) == expected, "Portable file changed the paused state"
    assert page.locator("#hint-enabled").is_checked()
    page.locator("#resume").click()
    page.wait_for_timeout(600)
    assert page.evaluate("dizzy.game.frame") > expected["frame"]
    report["checks"].append("portable state import into fresh browser; play resumes")
    context.close()

    if args.state:
        context, page = new_page()
        import_state(page, args.state)
        report["checks"].append("existing external player snapshot imports paused")
        context.close()

    browser.close()

assert not report["errors"], report["errors"]
assert not report["network"], report["network"]
(output / "browser-smoke.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
print(json.dumps(report, ensure_ascii=True, indent=2))
