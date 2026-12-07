"""Stamp every local script and stylesheet in index.html with the app version.

Hosting caches files for 10 minutes, so right after a release a browser could pair
new files with old ones and hang. A new version number means new URLs.
Run after changing VERSION or adding a file: python3 tools/stamp.py
"""
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def stamped(html):
    version = re.search(r"const VERSION = '([^']+)'", (ROOT / 'js/app.js').read_text()).group(1)
    modules = sorted(p.relative_to(ROOT).as_posix() for p in (ROOT / 'js').rglob('*.js'))
    imports = {f'./{m}': f'./{m}?v={version}' for m in modules}
    import_map = '<script type="importmap">\n' + json.dumps({'imports': imports}, indent=2) + '\n  </script>'
    html = re.sub(r'<script type="importmap">.*?</script>', lambda _: import_map, html, flags=re.S)
    return re.sub(r'((?:href|src)="(?:css|js)/[\w./-]+\.(?:css|js))(?:\?v=[^"]*)?"', rf'\1?v={version}"', html)


if __name__ == '__main__':
    index = ROOT / 'index.html'
    index.write_text(stamped(index.read_text()))
