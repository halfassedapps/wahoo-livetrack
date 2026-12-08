"""Build every brand image from icons/favicon.svg. Needs Chrome and `pip install playwright`.

Run after changing the bike drawing: python3 tools/brand.py
"""
import re
from pathlib import Path

from playwright.sync_api import sync_playwright

ICONS = Path(__file__).resolve().parent.parent / 'icons'
FONT = "-apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif"


def badge(icon):
    """'LiveTrack, powered by Half Assed Apps' on its own dark card, for light or dark pages."""
    bike = icon[icon.index('>') + 1:icon.rindex('</svg>')]
    return f'''<svg xmlns="http://www.w3.org/2000/svg" width="320" height="80" viewBox="0 0 320 80">
  <title>LiveTrack, powered by Half Assed Apps</title>
  <rect width="320" height="80" rx="14" fill="#0f1115"/>
  <svg x="12" y="12" width="56" height="56" viewBox="0 0 64 64">{bike}</svg>
  <g font-family="{FONT}">
    <text x="82" y="39" font-size="27" font-weight="700" fill="#ffffff">LiveTrack</text>
    <text x="82" y="61" font-size="15" fill="#9097a3">powered by <tspan font-weight="700" fill="#ff4f2e">Half Assed Apps</tspan></text>
  </g>
</svg>
'''


def png(page, svg, path, width, height):
    """Render an SVG at the given pixel size on a transparent background."""
    sized = re.sub(r'<svg ([^>]*?)(?: width="\d+" height="\d+")?( viewBox)', rf'<svg \1 width="{width}" height="{height}"\2', svg, count=1)
    page.set_viewport_size({'width': width, 'height': height})
    page.set_content(f'<style>body{{margin:0}}svg:first-child{{display:block}}</style>{sized}')
    page.screenshot(path=str(path), omit_background=True)


def main():
    icon = (ICONS / 'favicon.svg').read_text()
    powered_by = badge(icon)
    (ICONS / 'powered-by.svg').write_text(powered_by)
    # iOS rounds the corners itself, so its icon is a full square with a little margin.
    square = (icon.replace(' rx="14"', '').replace('viewBox="0 0 64 64"', 'viewBox="-3 -3 70 70"')
              .replace('<rect width="64" height="64"', '<rect x="-3" y="-3" width="70" height="70"'))
    with sync_playwright() as p:
        browser = p.chromium.launch(channel='chrome')
        page = browser.new_page()
        png(page, square, ICONS / 'apple-touch-icon.png', 180, 180)
        png(page, icon, ICONS / 'livetrack-bike.png', 256, 256)
        png(page, powered_by, ICONS / 'powered-by.png', 640, 160)  # 2x, for sharp email
        browser.close()


if __name__ == '__main__':
    main()
