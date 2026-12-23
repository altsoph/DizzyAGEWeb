"""Render editable HTML artwork to the social-card PNG. Requires Playwright + Chrome."""
from pathlib import Path
import json
from playwright.sync_api import sync_playwright

root=Path(__file__).resolve().parents[1]
target=root/json.loads((root/'site.json').read_text(encoding='utf-8'))['image']
with sync_playwright() as p:
    browser=p.chromium.launch(channel='chrome',headless=True)
    context=browser.new_context(viewport={'width':1200,'height':630},device_scale_factor=1)
    context.set_offline(True)
    page=context.new_page()
    page.goto((root/'assets/social-preview.html').as_uri())
    page.evaluate('document.fonts.ready')
    assert page.evaluate('Array.from(document.images).every(i=>i.complete&&i.naturalWidth>0)')
    assert page.evaluate('document.documentElement.scrollWidth===1200&&document.documentElement.scrollHeight===630')
    page.screenshot(path=str(target))
    browser.close()
print(f'Rendered {target.relative_to(root)} (1200 x 630).')
