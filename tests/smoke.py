"""Browser smoke test against a synthetic ride. Needs Chrome and `pip install playwright`."""
import base64, functools, gzip, http.server, json, math, struct, sys, tempfile, threading, time
from pathlib import Path
from playwright.sync_api import sync_playwright

APP = str(Path(__file__).resolve().parent.parent)
FIT_EPOCH = 631065600


def fit(messages):
    """messages: [(global_num, [(field, struct_fmt, base_type)], rows)] -> FIT bytes."""
    body = b''
    for num, fields, rows in messages:
        body += bytes([0x40, 0, 0]) + struct.pack('<HB', num, len(fields))
        for field, fmt, base in fields:
            body += bytes([field, struct.calcsize('<' + fmt), base])
        for row in rows:
            body += b'\x00' + struct.pack('<' + ''.join(f[1] for f in fields), *row)
    return struct.pack('<BBHI4s', 12, 16, 100, len(body), b'.FIT') + body + b'\0\0'


semi = lambda deg: int(deg * 2**31 / 180)
metres = lambda a, b: math.hypot((b[0] - a[0]) * 111195, (b[1] - a[1]) * 111195 * math.cos(math.radians(a[0])))
loop = lambda f: (39.10 + 0.03 * math.sin(2 * math.pi * f), -84.50 + 0.04 * (1 - math.cos(2 * math.pi * f)))
altitude = lambda f: 200 + 80 * math.sin(6 * math.pi * f) ** 2 + 40 * f * (1 - f)


def ride_chunk(mode):
    """800 s of riding 40% of the loop, then 100 s stopped."""
    now = int(time.time()) - FIT_EPOCH
    fields = [(253, 'I', 0x86), (0, 'i', 0x85), (1, 'i', 0x85), (2, 'H', 0x84), (3, 'B', 0x02), (5, 'I', 0x86),
              (7, 'H', 0x84), (9, 'h', 0x83), (31, 'B', 0x02), (81, 'B', 0x02), (6, 'H', 0x84)]
    rows, dist, previous = [], 0, None
    for i in range(900):
        stop = 600 if mode == 'coffee' else 800  # 'coffee': stopped for the last 5 minutes
        f = 0.4 * min(i, stop) / stop
        lat, lon = loop(1 - f if mode == 'reverse' else f)
        if mode == 'off' and i > 600:
            lat += 0.01
        if previous:
            dist += metres(previous, (lat, lon))
        previous = (lat, lon)
        rows.append((now - 900 + i, semi(lat), semi(lon), int((altitude(f) + 500) * 5), 130 + int(20 * math.sin(i / 60)),
                     int(dist * 100), 200 + int(60 * math.sin(i / 25)), 350, 4, 174 if i % 300 == 0 else 255, 6000))
    session = [(253, 'I', 0x86), (7, 'I', 0x86), (8, 'I', 0x86), (9, 'I', 0x86)]
    data = fit([(20, fields, rows), (18, session, [(now, 900000, 900000, int(dist * 100))])])
    return base64.b64encode(gzip.compress(data)).decode()


def route_file():
    points = [loop(i / 400) for i in range(401)]
    cum = [0]
    for a, b in zip(points, points[1:]):
        cum.append(cum[-1] + metres(a, b))
    names = [b'Turn left onto Maple St', b'Turn right onto River Road', b'', b'Sharp left onto Hill Lane']
    cues = [(0, semi(points[k][0]), semi(points[k][1]), int(cum[k] * 100), [6, 7, 23, 20][j % 4], names[j % 4])
            for j, k in enumerate(range(20, 400, 25))]
    track = [(semi(p[0]), semi(p[1]), int((altitude(i / 400) + 500) * 5), int(cum[i] * 100)) for i, p in enumerate(points)]
    return fit([(20, [(0, 'i', 0x85), (1, 'i', 0x85), (2, 'H', 0x84), (5, 'I', 0x86)], track),
                (32, [(1, 'I', 0x86), (2, 'i', 0x85), (3, 'i', 0x85), (4, 'I', 0x86), (5, 'B', 0x00), (6, '40s', 0x07)], cues)])


def mock_wahoo(mode):
    state = 'paused' if mode == 'paused' else 'in_progress'
    page = ('<html><head><title>Wahoo | TEST RIDER</title></head><body><div data-channel="abc" '
            'data-mb-url="https://mb.test.invalid/faye" data-route-id="7" '
            f'data-reverse="{str(mode == "reverse").lower()}" data-workout-state="{state}" data-lat="39.1" '
            'data-lon="-84.5" data-metric-units="false"></div>'
            f'<script>window.livetrack_fit = {json.dumps([ride_chunk(mode)])};</script></body></html>')
    cors = {'access-control-allow-origin': '*'}

    def handle(route):
        url = route.request.url
        if '/routes/' in url:
            route.fulfill(headers=cors, json={'name': 'Test Loop', 'ascent': '240.0',
                                              'file': {'url': 'https://cdn.wahooligan.com/r.fit'}})
        elif url.endswith('r.fit'):
            route.fulfill(headers=cors, body=route_file())
        else:
            route.fulfill(headers=cors, content_type='text/html', body=page)
    return handle


def ended_page():
    # A finished ride: not live, no chunks, one uncompressed FIT file.
    raw = base64.b64encode(gzip.decompress(base64.b64decode(ride_chunk('normal')))).decode()
    return ('<html><head><title>Wahoo | TEST RIDER</title></head><body><div class="livetrack" data-live="false" '
            'data-channel="abc" data-mb-url="https://mb.test.invalid/faye" data-workout-state="in_progress" '
            'data-expires-at="2000-01-01 00:00:00 UTC" data-lat="39.1" data-lon="-84.5"></div>'
            f'<script>window.livetrack_fit = []; window.livetrack_raw_fit = "{raw}";</script></body></html>')


def check_ended(browser, base):
    pg = browser.new_page(reduced_motion='reduce')
    errors, feed = [], []
    pg.on('pageerror', lambda e: errors.append(str(e)))
    pg.on('request', lambda r: 'mb.test' in r.url and feed.append(r.url))
    html = ended_page()
    pg.route('https://www.wahooligan.com/**', lambda r: r.fulfill(
        headers={'access-control-allow-origin': '*'}, content_type='text/html', body=html))
    pg.goto(base + '?t=t_testtoken')
    pg.wait_for_selector('#state-badge.ended')
    pg.wait_for_timeout(1500)  # let the ticker run: it must not turn Ended into Expired
    assert pg.inner_text('#state-badge') == 'Ended'
    assert pg.inner_text('#updated').startswith('Finished ')
    assert pg.inner_text('#s-dist').startswith('5.3'), pg.inner_text('#s-dist')
    assert pg.locator('.rider-dot').count() == 1 and pg.locator('.rider').count() == 0
    pg.click('[data-metric=hr]')
    labels = lambda: pg.eval_on_selector_all('#chart-host svg > text:not(.y-label)', 'l => l.map(t => t.textContent)')
    assert all(t.count(':') == 1 for t in labels()), labels()
    box = pg.locator('#chart-host svg').bounding_box()
    pg.mouse.move(box['x'] + box['width'] * 0.4, box['y'] + 60)
    pg.mouse.down()
    pg.mouse.move(box['x'] + box['width'] * 0.47, box['y'] + 60, steps=5)
    pg.mouse.up()
    pg.wait_for_selector('#chart-reset:not(.hidden)')
    assert len(labels()) >= 3 and all(t.count(':') == 2 for t in labels()), f'close zoom needs seconds: {labels()}'
    assert not feed, 'a finished ride must not open the live feed'
    assert not errors, errors
    pg.close()
    print('ok ended')


def check_route_kept_after_end(browser, base):
    pg = browser.new_page(reduced_motion='reduce')
    live = mock_wahoo('normal')
    ended = ('<html><head><title>Wahoo | TEST RIDER</title></head><body><div data-channel="abc" data-live="true" '
             'data-route-id="" data-workout-state="completed" data-lat="39.1" data-lon="-84.5"></div>'
             f'<script>window.livetrack_fit = {json.dumps([ride_chunk("normal")])};</script></body></html>')
    over = []

    def handle(route):
        if over and route.request.url.endswith('t_testtoken'):
            route.fulfill(headers={'access-control-allow-origin': '*'}, content_type='text/html', body=ended)
        else:
            live(route)
    pg.route('https://www.wahooligan.com/**', handle)
    pg.route('https://cdn.wahooligan.com/**', handle)
    pg.goto(base + '?t=t_testtoken')
    pg.wait_for_selector('#route-row:not(.hidden)')
    over.append(True)
    pg.reload()
    pg.wait_for_selector('#state-badge.ended')
    pg.wait_for_selector('#route-row:not(.hidden)')
    assert pg.inner_text('#route-name') == 'Test Rider followed a route: Test Loop'
    pg.close()
    print('ok route kept after end')


# Stands in for the Faye client so the test can push feed messages itself.
FAKE_FAYE = '''window.__feed = {};
window.Faye = { Client: function () {
  this.subscribe = (channel, fn) => { window.__feed[channel] = fn; };
  this.disconnect = () => {};
} };'''


def check_feed(browser, base):
    pg = browser.new_page(reduced_motion='reduce')
    errors, loads = [], []
    pg.on('pageerror', lambda e: errors.append(str(e)))
    pg.on('request', lambda r: r.url.endswith('/users/live/t_testtoken') and loads.append(1))
    handler = mock_wahoo('normal')
    pg.route('**/faye-browser-min.js', lambda r: r.fulfill(content_type='application/javascript', body=FAKE_FAYE))
    pg.route('https://www.wahooligan.com/**', handler)
    pg.route('https://cdn.wahooligan.com/**', handler)
    pg.goto(base + '?t=t_testtoken')
    pg.wait_for_function("!!window.__feed?.['/livetrack/abc']")
    push = lambda channel, msg: pg.evaluate('([c, m]) => window.__feed[c](m)', [channel, msg])
    badge = lambda: pg.inner_text('#state-badge')

    push('/livetrack/abc', {'fit': [], 'workout_state': 'paused'})
    assert badge() == 'Paused'
    push('/livetrack/abc/routes', {'route_id': None})
    pg.wait_for_selector('#route-row', state='hidden')  # rider turned the route off
    push('/livetrack/abc', {'workout_state': 'completed'})
    assert badge() == 'Ended'
    pg.wait_for_selector('#route-row:not(.hidden)')  # a finished ride gets it back
    pg.click('[data-metric=hr]')
    box = pg.locator('#chart-host svg').bounding_box()
    pg.mouse.move(box['x'] + box['width'] * 0.2, box['y'] + 60)
    pg.mouse.down()
    pg.mouse.move(box['x'] + box['width'] * 0.4, box['y'] + 60, steps=4)
    push('/livetrack/abc', {'fit': [], 'workout_state': 'completed'})
    pg.mouse.move(box['x'] + box['width'] * 0.6, box['y'] + 60, steps=4)
    pg.mouse.up()
    pg.wait_for_selector('#chart-reset:not(.hidden)')
    pg.click('#chart-collapse')
    before = len(loads)
    push('/livetrack/abc/commands', {'command': 'start_new_workout'})
    pg.wait_for_function("document.getElementById('state-badge').textContent === 'Live'")
    assert len(loads) == before + 1, 'a new workout must reload the page data'
    assert not errors, errors
    pg.close()
    print('ok live feed')


def check_stamped():
    sys.path.insert(0, APP + '/tools')
    from stamp import stamped
    html = Path(APP, 'index.html').read_text()
    assert html == stamped(html), 'run python3 tools/stamp.py'
    print('ok version stamps')


def check_stuck_start(browser, base):
    pg = browser.new_page(reduced_motion='reduce')
    broken = []
    # The mismatch seen after a release: a script the page needs isn't usable.
    pg.route('**/js/ui/panel.js*', lambda r: r.fulfill(content_type='application/javascript', body='export const x = 1;')
             if not broken else r.continue_())
    handler = mock_wahoo('normal')
    pg.route('https://www.wahooligan.com/**', handler)
    pg.route('https://cdn.wahooligan.com/**', handler)
    pg.goto(base + '?t=t_testtoken')
    pg.wait_for_selector('#stuck:not(.hidden)', timeout=8000)
    broken.append('fixed')
    pg.click('#stuck')
    pg.wait_for_selector('#state-badge.live')
    assert not pg.is_visible('#stuck') and 't=t_testtoken' in pg.url
    pg.close()
    print('ok stuck start recovers')


def check_rider_and_graphs(browser, base):
    for mode, marker in [('normal', '.rider.riding'), ('paused', '.rider.resting'), ('coffee', '.rider.resting')]:
        pg = browser.new_page(reduced_motion='reduce')
        handler = mock_wahoo(mode)
        pg.route('https://www.wahooligan.com/**', handler)
        pg.route('https://cdn.wahooligan.com/**', handler)
        pg.goto(base + '?t=t_testtoken')
        pg.wait_for_selector(marker)
        if mode == 'normal':
            assert pg.locator('.stat.graphable').count() == 4  # speed, elevation, HR, power
            pg.click('.stat.graphable')
            assert pg.is_visible('#chart-panel') and pg.locator('#chart-host path.series').count() == 1
        pg.close()
    print('ok rider markers and graphs')


def check_zoom(pg, device):
    """Starts with only the heart rate series plotted."""
    path = lambda: pg.get_attribute('#chart-host path.series', 'd')
    xs = lambda: pg.eval_on_selector_all('#chart-host svg > text:not(.y-label)', 'l => l.map(t => t.textContent)')
    assert not pg.is_visible('#smooth-label'), 'smoothing only applies to power'
    pg.click('#chart-choices button:has-text("Power")')
    pg.click('#chart-choices button:has-text("Heart rate")')
    rough, stat = path(), pg.inner_text('#chart-readings span')
    pg.check('#smooth')
    assert path() != rough and pg.inner_text('#chart-readings span') == stat, 'smooth the line, not the figures'
    pg.uncheck('#smooth')
    assert path() == rough
    full = xs()
    assert len(full) >= 3 and not pg.is_visible('#chart-reset'), full
    box = pg.locator('#chart-host svg').bounding_box()
    drag = lambda a, b: (pg.mouse.move(box['x'] + box['width'] * a, box['y'] + 60), pg.mouse.down(),
                         pg.mouse.move(box['x'] + box['width'] * b, box['y'] + 60, steps=6), pg.mouse.up())
    drag(0.3, 0.45)
    pg.wait_for_selector('#chart-reset:not(.hidden)')
    assert xs() != full and len(xs()) >= 2, (full, xs())
    assert pg.is_visible('#chart-show')
    pg.mouse.move(5, 5)
    assert pg.inner_text('#chart-at').startswith('Zoomed: '), pg.inner_text('#chart-at')
    pg.screenshot(path=f'{tempfile.gettempdir()}/smoke-{device}-zoom.png')
    pg.click('#chart-show')
    pg.wait_for_timeout(500)
    pg.screenshot(path=f'{tempfile.gettempdir()}/smoke-{device}-shown.png')
    pg.click('#chart-reset')
    assert xs() == full and not pg.is_visible('#chart-reset')
    drag(0.2, 0.8)
    pg.wait_for_selector('#chart-reset:not(.hidden)')
    pg.mouse.dblclick(box['x'] + box['width'] / 2, box['y'] + 60)
    pg.wait_for_selector('#chart-reset', state='hidden')
    pg.click('#chart-choices button:has-text("Heart rate")')
    pg.click('#chart-choices button:has-text("Power")')


def check_drawers(browser, base):
    pg = browser.new_page(reduced_motion='reduce', viewport={'width': 1280, 'height': 800})
    errors = []
    pg.on('pageerror', lambda e: errors.append(str(e)))
    handler = mock_wahoo('normal')
    pg.route('https://www.wahooligan.com/**', handler)
    pg.route('https://cdn.wahooligan.com/**', handler)
    pg.goto(base + '?t=t_testtoken')
    pg.wait_for_selector('#route-row:not(.hidden)')
    gone = lambda sel: pg.wait_for_selector(sel, state='hidden')
    here = lambda sel: pg.wait_for_selector(sel, state='visible')
    series = lambda: pg.locator('#chart-host path.series').count()

    here('#chart-panel')
    assert not pg.is_visible('#graph-tab') and not pg.is_visible('#stats-tab')
    assert series() == 1, 'opens by default with a first metric'
    box = lambda sel: pg.locator(sel).bounding_box()
    full = box('#chart-panel')
    assert full['x'] == 0 and full['width'] == 1280 and abs(full['y'] + full['height'] - 800) < 1, full
    clear = lambda a, b_: box(a)['y'] + box(a)['height'] <= box(b_)['y'] + 1
    assert clear('.leaflet-control-attribution', '#chart-panel') and clear('#stats', '#chart-panel'), 'nothing is hidden under it'
    pg.click('#chart-choices button:has-text("Power")')
    pg.click('#chart-collapse')
    gone('#chart-panel')
    pg.reload()
    pg.wait_for_selector('#state-badge.live')
    assert not pg.is_visible('#chart-panel'), 'stays put away'
    pg.click('#graph-tab')
    here('#chart-panel')
    pg.click('#chart-choices button:has-text("Power")')
    assert series() == 2
    pg.click('#chart-collapse')
    gone('#chart-panel')
    pg.click('#graph-tab')
    here('#chart-panel')
    assert series() == 2, 'series survive being put away'

    def pull(sel, dx, dy):
        r = box(sel)
        x, y = r['x'] + r['width'] / 2, r['y'] + r['height'] / 2
        pg.mouse.move(x, y)
        pg.mouse.down()
        pg.mouse.move(x + dx, y + dy, steps=6)
        pg.mouse.up()

    was = box('#chart-host')['height']
    pull('[data-edge=n]', 0, -80)
    assert abs(box('#chart-host')['height'] - was - 80) < 2 and abs(box('#chart-host svg')['height'] - was - 80) < 2
    assert clear('#stats', '#chart-panel')
    pull('[data-edge=n]', 0, 80)
    assert not pg.is_visible('[data-edge=e]'), 'docked: only the top edge'

    # reading the graph marks that spot on the map
    plot = pg.locator('#chart-host svg').bounding_box()
    pg.mouse.move(plot['x'] + plot['width'] * 0.1, plot['y'] + 60)
    first = pg.locator('.scrub-dot').bounding_box()
    pg.mouse.move(plot['x'] + plot['width'] * 0.3, plot['y'] + 60)
    assert pg.locator('.scrub-dot').bounding_box() != first
    pg.mouse.move(5, 5)
    assert pg.locator('.scrub-dot').count() == 0

    docked = {sel: box(sel) for sel in ['#stats', '#chart-panel']}

    def fits():
        pg.wait_for_timeout(100)  # the redraw follows the size change by a frame
        wide = lambda sel: pg.eval_on_selector(sel, 'e => e.getBoundingClientRect().width')
        assert abs(wide('#chart-host svg') - wide('#chart-host')) < 2, (wide('#chart-host svg'), wide('#chart-host'))

    drag = lambda sel, dx, dy: pull(sel + ' .grip', dx, dy)
    drag('#stats', -300, 100)
    after = box('#stats')
    assert abs(after['x'] - docked['#stats']['x'] + 300) < 2 and abs(after['y'] - docked['#stats']['y'] - 100) < 2, after
    drag('#chart-panel', 100, -200)
    loose = box('#chart-panel')
    fits()
    assert loose['width'] == 900 and abs(loose['y'] - docked['#chart-panel']['y'] + 200) < 2, loose
    near = lambda a, b_: abs(a - b_) < 2
    pull('[data-edge=se]', -100, 40)
    sized = box('#chart-panel')
    assert near(sized['width'], 800) and near(sized['height'], loose['height'] + 40), sized
    fits()
    pull('[data-edge=w]', 60, 0)
    sized = box('#chart-panel')
    assert near(sized['width'], 740) and near(sized['x'], loose['x'] + 60), sized
    fits()
    pull('[data-edge=e]', -40, 0)
    assert near(box('#chart-panel')['width'], 700)
    top = box('#chart-panel')
    pull('[data-edge=n]', 0, -30)
    sized = box('#chart-panel')
    assert near(sized['y'], top['y'] - 30) and near(sized['y'] + sized['height'], top['y'] + top['height']), (top, sized)
    pg.click('#chart-collapse')
    gone('#chart-panel')
    pg.click('#graph-tab')
    here('#chart-panel')
    assert box('#chart-panel') == sized, 'reopens as it was left'
    fits()
    pg.dblclick('#chart-panel .grip')
    assert box('#chart-panel')['width'] == 1280, 'double-click puts it back'
    fits()
    pg.set_viewport_size({'width': 1000, 'height': 800})
    fits()
    pg.set_viewport_size({'width': 1280, 'height': 800})
    drag('#stats', -3000, -3000)
    assert box('#stats')['x'] == 8 and box('#stats')['y'] == 8, ('a panel stays on screen', box('#stats'))
    pg.dblclick('#stats .grip')
    assert abs(box('#stats')['x'] - docked['#stats']['x']) < 2
    # the same ride keeps its layout; a different one starts from the defaults
    drag('#stats', -300, 100)
    moved = box('#stats')
    pg.reload()
    pg.wait_for_selector('#state-badge.live')
    assert box('#stats') == moved
    pg.goto(base + '?t=t_anotherride')
    pg.wait_for_selector('#state-badge.live')
    here('#chart-panel')
    assert box('#stats')['x'] == docked['#stats']['x'] and box('#chart-panel')['width'] == 1280, 'new ride, default layout'
    pg.goto(base + '?t=t_testtoken')
    pg.wait_for_selector('#route-row:not(.hidden)')
    drag('#stats', -300, 100)  # left moved, to check phones ignore it
    pg.keyboard.press('Escape')
    gone('#chart-panel')

    pg.set_viewport_size({'width': 390, 'height': 760})
    pg.click('#graph-tab')
    here('#chart-panel')
    gone('#stats')
    assert not pg.is_visible('#stats .grip') and pg.is_visible('#graph-tab'), 'phones keep panels put and both tabs'
    pg.screenshot(path=f'{tempfile.gettempdir()}/smoke-drawers-phone.png')
    pg.click('#stats-tab')
    here('#stats')
    gone('#chart-panel')
    pg.screenshot(path=f'{tempfile.gettempdir()}/smoke-drawers-phone-stats.png')
    pg.set_viewport_size({'width': 1280, 'height': 800})
    pg.wait_for_timeout(200)
    if not pg.is_visible('#chart-panel'):
        pg.click('#graph-tab')
    box_ = pg.locator('#chart-host svg').bounding_box()
    pg.mouse.move(box_['x'] + box_['width'] * 0.25, box_['y'] + 60)
    pg.wait_for_timeout(400)
    pg.screenshot(path=f'{tempfile.gettempdir()}/smoke-drawers-desktop.png')
    pg.click('#stats-collapse')
    pg.wait_for_timeout(400)
    pg.screenshot(path=f'{tempfile.gettempdir()}/smoke-drawers-docked.png')
    assert not errors, errors
    pg.close()
    print('ok drawers')


def check(browser, base, mode, device, size):
    pg = browser.new_page(reduced_motion='reduce', viewport={'width': size[0], 'height': size[1]})
    errors = []
    pg.on('pageerror', lambda e: errors.append(str(e)))
    handler = mock_wahoo(mode)
    pg.route('https://www.wahooligan.com/**', handler)
    pg.route('https://cdn.wahooligan.com/**', handler)
    pg.goto(base + '?t=t_testtoken')
    pg.wait_for_selector('#route-row:not(.hidden)')
    text = lambda i: pg.inner_text('#' + i)

    assert text('rider-name') == 'Test Rider'
    assert text('state-badge') == ('Paused' if mode == 'paused' else 'Live')
    assert text('route-name') == 'Test Rider is following a route: Test Loop'
    assert text('s-hr').endswith(' bpm') and text('s-pwr').endswith(' W')
    assert 'of 13.3 mi' in text('route-text')
    assert ('off route' in text('route-text')) == (mode == 'off'), text('route-text')
    if mode != 'off':
        assert text('route-text').startswith('5.3'), text('route-text')

    for control in ['.leaflet-control-zoom-in', '.leaflet-control-layers-toggle']:
        assert pg.eval_on_selector(control, '''e => { const r = e.getBoundingClientRect();
            return e.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); }'''), control + ' covered'

    pg.click('[data-tab=info]')
    assert text('i-climb') == '787 ft' and text('i-batt') == '87%' and text('i-grade') == '3.5%'
    assert text('i-stopped') == '1:40' and text('i-gps') == '±13 ft' and text('i-eta') != '—'
    cues = pg.locator('#cue-list li').count()
    if mode == 'reverse':
        assert cues == 0 and 'reversed' in text('cue-note')
    else:
        assert cues == 16 and 'in ' in pg.inner_text('#cue-list li.next')
        gap = pg.evaluate('''() => document.querySelector('#cue-list li.next').getBoundingClientRect().top
                                  - document.getElementById('cue-list').getBoundingClientRect().top''')
        assert abs(gap) < 2, f'next turn should be scrolled to the top, off by {gap}'

    pg.click('[data-tab=stats]')
    pg.click('[data-metric=power]')
    series = lambda: pg.locator('#chart-host path.series').count()
    value = lambda key: pg.inner_text(f'#chart-readings [data-series={key}] b')
    choose = lambda label: pg.click(f'#chart-choices button:has-text("{label}")')
    assert series() == 1 and pg.locator('#chart-host .y-label').count() > 2, 'one series has a labelled axis'
    assert pg.locator('#chart-host .backdrop').count() == 1
    for label in ['Speed', 'Elevation', 'Heart rate']:
        choose(label)
    assert series() == 4 and pg.locator('#chart-host .y-label').count() == 0, 'no shared axis for mixed units'
    assert 'its own range' in text('chart-note')
    assert value('power').endswith(' W') and value('hr').endswith(' bpm') and value('speed').endswith(' mph')
    box = pg.locator('#chart-host svg').bounding_box()
    pg.mouse.move(box['x'] + box['width'] * 0.2, box['y'] + box['height'] / 2)
    assert text('chart-at').startswith('At ') and 'route elevation' in text('chart-at'), text('chart-at')
    assert value('alt').endswith(' ft')
    pg.screenshot(path=f'{tempfile.gettempdir()}/smoke-{mode}-{device}-chart.png')
    for label in ['Speed', 'Elevation', 'Heart rate', 'Power']:
        choose(label)
    assert series() == 0 and pg.locator('#chart-readings .reading').count() == 0
    pg.click('[data-metric=hr]') if device == 'desktop' else choose('Heart rate')
    assert series() == 1
    check_zoom(pg, device)
    pg.click('#chart-collapse')
    pg.wait_for_selector('#chart-panel', state='hidden')
    if device == 'phone':
        pg.click('#stats-tab')
        pg.wait_for_selector('#stat-grid')

    pg.click('#btn-zoom')
    assert pg.locator('#zoom-menu button:visible').count() == 6
    pg.click('#btn-zoom')
    for kind in ['rider', 'ride', 'r5', 'r10', 'r20', 'extent']:
        pg.click('#btn-zoom')
        pg.click(f'[data-zoom={kind}]')
    pg.click('#btn-follow')
    assert text('btn-follow') == 'Follow: on'
    pg.wait_for_timeout(800)  # let zoom and pan animations settle before dragging
    pg.mouse.move(size[0] / 2, 250)
    pg.mouse.down()
    pg.mouse.move(size[0] / 2 + 120, 300, steps=8)
    pg.mouse.up()
    assert text('btn-follow') == 'Follow: off', 'dragging must turn Follow off'

    pg.select_option('#units', 'metric')
    assert text('s-dist').endswith(' km') and text('s-alt').endswith(' m')
    assert not pg.is_visible('#logo-popup')
    pg.click('#logo-button')
    assert pg.is_visible('#logo-popup')
    pg.mouse.click(size[0] / 2, 300)
    assert not pg.is_visible('#logo-popup'), 'tapping elsewhere closes the badge'
    for width in [320, size[0]]:
        pg.set_viewport_size({'width': width, 'height': size[1]})
        pg.wait_for_timeout(200)
        gap = pg.evaluate('''() => document.getElementById('btn-follow').getBoundingClientRect().top
                                  - document.querySelector('.topbar').getBoundingClientRect().bottom''')
        assert gap >= 0, f'header overlaps the map buttons at {width}px by {-gap}'
    assert not errors, errors
    assert not pg.is_visible('#stuck')
    pg.close()
    print('ok', mode, device)


def main():
    handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=APP)
    handler.func.log_message = lambda *a: None
    server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    base = f'http://127.0.0.1:{server.server_address[1]}/'
    check_stamped()
    with sync_playwright() as p:
        browser = p.chromium.launch(channel='chrome')
        check_ended(browser, base)
        check_rider_and_graphs(browser, base)
        check_stuck_start(browser, base)
        check_route_kept_after_end(browser, base)
        check_feed(browser, base)
        check_drawers(browser, base)
        for mode in ['normal', 'paused', 'off', 'reverse']:
            for device, size in [('desktop', (1280, 800)), ('phone', (390, 760))]:
                check(browser, base, mode, device, size)
        landing = browser.new_page(reduced_motion='reduce')
        landing.goto(base)
        for icon in landing.eval_on_selector_all('link[rel$=icon]', 'links => links.map(l => l.href)'):
            assert landing.request.get(icon).ok, icon + ' is missing'
        assert landing.eval_on_selector('.brand img', 'i => i.complete && i.naturalWidth > 0'), 'badge failed to load'
        landing.set_viewport_size({'width': 320, 'height': 568})
        card = landing.locator('.card').bounding_box()
        assert card['x'] >= 0 and card['x'] + card['width'] <= 320, f'landing card overflows a small phone: {card}'
        landing.set_viewport_size({'width': 1280, 'height': 720})
        landing.fill('#link-input', 'nope')
        landing.click('#link-form button')
        assert landing.is_visible('#landing-error')
        for entry in ['t_AbC123dEf456', 'https://www.wahooligan.com/users/live/t_AbC123dEf456']:
            landing.goto(base)
            landing.fill('#link-input', entry)
            landing.click('#link-form button')
            landing.wait_for_url('**?t=t_AbC123dEf456')
        landing.goto(base)
        landing.screenshot(path=f'{tempfile.gettempdir()}/smoke-landing.png')
        print('ok landing')
        browser.close()
    server.shutdown()


if __name__ == '__main__':
    sys.exit(main())
