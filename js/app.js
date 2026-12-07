import { inflate } from 'https://cdn.jsdelivr.net/npm/pako@2.1.0/dist/pako.esm.mjs';
import { decodeChunk, decodeFit, toRecord, toSession, MSG } from './fit.js';
import { drawChart } from './chart.js';
import { cumulative, matchRoute, readCues } from './route.js';

const VERSION = '0.3.0';
const WAHOO = 'https://www.wahooligan.com';
const POLL_MS = 30000;       // page re-fetch when the live feed is quiet
const STALE_MS = 90000;      // "no data" warning threshold

const $ = (id) => document.getElementById(id);

// ---------- state ----------
const S = {
  token: null,
  cfg: null,                 // data-* attrs from Wahoo's page
  records: new Map(),        // FIT timestamp -> record (dedupes overlap between page + live feed)
  session: null,
  route: null,               // { coords: [[lat,lon]], dist: [m] | null, total: m | null }
  routeKey: null,
  state: 'loading',
  lastMsgAt: 0,
  follow: false,
  didInitialFit: false,
  metric: localStorage.getItem('lt_units') === 'metric',
  faye: null,
};

function parseToken(s) {
  s = s.trim();
  const m = s.match(/\/users\/live\/([A-Za-z0-9_-]+)/);
  if (m) return m[1];
  return /^[A-Za-z0-9_-]{6,}$/.test(s) ? s : null;
}

function showLanding(err) {
  $('landing').classList.remove('hidden');
  $('viewer').classList.add('hidden');
  if (err) { $('landing-error').textContent = err; $('landing-error').classList.remove('hidden'); }
  $('link-form').onsubmit = (e) => {
    e.preventDefault();
    const t = parseToken($('link-input').value);
    if (!t) { showLanding("That doesn't look like a LiveTrack link."); return; }
    location.search = '?t=' + encodeURIComponent(t);
  };
}

// ---------- map ----------
let map, trackLine, routeLine, rider, startPin, finishPin;

function initMap() {
  map = L.map('map', { zoomControl: false, preferCanvas: true, zoomSnap: 0.25 }).setView([39.5, -98.35], 4);
  // On phones the stats sheet owns the bottom, so map controls go top right.
  const corner = isMobile() ? 'topright' : 'bottomleft';
  L.control.zoom({ position: corner }).addTo(map);
  // OSM requires a Referer. Send the origin only, never the ?t= token.
  const referrerPolicy = 'origin';

  const streets = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19, referrerPolicy, attribution: '&copy; OpenStreetMap contributors',
  });
  const topo = L.tileLayer('https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', {
    maxZoom: 17, referrerPolicy, attribution: '&copy; OpenStreetMap contributors, SRTM | &copy; OpenTopoMap (CC-BY-SA)',
  });
  const sat = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
    maxZoom: 19, referrerPolicy, attribution: 'Imagery &copy; Esri',
  });
  const layers = { Streets: streets, Topo: topo, Satellite: sat };
  const saved = layers[localStorage.getItem('lt_layer')] || streets;
  saved.addTo(map);
  L.control.layers(layers, null, { position: corner }).addTo(map);
  map.on('baselayerchange', (e) => localStorage.setItem('lt_layer', e.name));

  routeLine = L.polyline([], { color: '#2f6bff', weight: 5, opacity: 0.55 }).addTo(map);
  trackLine = L.polyline([], { color: '#ff4f2e', weight: 4, opacity: 0.95 }).addTo(map);

  // Any manual pan turns Follow off: the map never moves unless you asked it to.
  map.on('dragstart', () => setFollow(false));
}

function setFollow(on) {
  S.follow = on;
  $('btn-follow').setAttribute('aria-pressed', String(on));
  $('btn-follow').textContent = 'Follow: ' + (on ? 'on' : 'off');
  if (on) centerOnRider();
}

function centerOnRider() {
  if (rider) map.panTo(rider.getLatLng());
}

const isMobile = () => window.matchMedia('(max-width: 700px)').matches;

// Fit bounds into the part of the map not covered by the stats panel
// (bottom sheet on phones, right side otherwise).
function fitBoundsClear(b) {
  if (!b.isValid()) return;
  const panel = $('stats');
  map.fitBounds(b, {
    paddingTopLeft: [40, 60],
    paddingBottomRight: isMobile() ? [40, panel.offsetHeight + 24] : [panel.offsetWidth + 40, 40],
    maxZoom: 16,
  });
}

function fitAll() {
  const b = L.latLngBounds([]);
  if (trackLine.getLatLngs().length) b.extend(trackLine.getBounds());
  if (routeLine.getLatLngs().length) b.extend(routeLine.getBounds());
  fitBoundsClear(b);
}

// Rider and radius views keep Follow as it was (it just keeps that zoom centered);
// the extent views turn it off so the next fix doesn't pan away from them.
function zoomTo(kind, radius) {
  if (kind === 'ride' || kind === 'route') {
    setFollow(false);
    const line = kind === 'ride' ? trackLine : routeLine;
    if (line.getLatLngs().length) fitBoundsClear(line.getBounds());
  } else if (rider) {
    if (radius) {
      const meters = radius * (S.metric ? 1000 : 1609.344);
      fitBoundsClear(rider.getLatLng().toBounds(2 * meters));
    } else {
      map.setView(rider.getLatLng(), 16);
    }
  }
}

function toggleZoomMenu(open) {
  const menu = $('zoom-menu');
  if (open) {
    for (const item of menu.children) {
      const kind = item.dataset.zoom;
      if (kind === 'route') item.classList.toggle('hidden', !routeLine.getLatLngs().length);
      else item.disabled = !rider;
      if (item.dataset.radius) item.textContent = `${item.dataset.radius} ${S.metric ? 'km' : 'mi'} radius`;
    }
  }
  menu.classList.toggle('hidden', !open);
  $('btn-zoom').setAttribute('aria-expanded', String(open));
}

// ---------- data loading ----------
async function start(t) {
  S.token = t;
  $('viewer').classList.remove('hidden');
  initMap();
  wireUi();
  try {
    await loadPage();
  } catch (e) {
    banner('Could not load this LiveTrack link (' + e.message + ').');
    return;
  }
  connectLive();
  setInterval(tick, 1000);
  setInterval(() => { if (Date.now() - S.lastMsgAt > POLL_MS) loadPage().catch(() => {}); }, POLL_MS);
}

// Fetch Wahoo's LiveTrack page and pull out the embedded data.
async function loadPage() {
  const res = await fetch(`${WAHOO}/users/live/${encodeURIComponent(S.token)}`, { cache: 'no-store' });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const html = await res.text();
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const el = doc.querySelector('[data-channel]');
  const title = (doc.title || '').split('|').pop().trim();
  if (title) { $('rider-name').textContent = titleCase(title); document.title = titleCase(title) + ' · LiveTrack'; }

  if (!el || !el.dataset.channel) {
    setState('expired');
    banner('This LiveTrack link has expired or is invalid.');
    return;
  }
  const d = el.dataset;
  const prevChannel = S.cfg && S.cfg.channel;
  S.cfg = {
    channel: d.channel,
    mbUrl: d.mbUrl,
    routeId: d.routeId || null,
    reverse: d.reverse === 'true',
    state: d.workoutState,
    expiresAt: d.expiresAt ? new Date(d.expiresAt.replace(' UTC', 'Z').replace(' ', 'T')) : null,
    lat: parseFloat(d.lat), lon: parseFloat(d.lon),
    metric: d.metricUnits === 'true',
  };
  if (localStorage.getItem('lt_units') == null) S.metric = S.cfg.metric;
  $('units').value = S.metric ? 'metric' : 'imperial';

  const fitMatch = html.match(/window\.livetrack_fit\s*=\s*(\[[\s\S]*?\]);/);
  const rawMatch = html.match(/window\.livetrack_raw_fit\s*=\s*"([^"]*)"/);
  const chunks = fitMatch ? JSON.parse(fitMatch[1]) : [];
  if (rawMatch && rawMatch[1]) chunks.push(rawMatch[1]);
  for (const c of chunks) ingest(c);

  setState(S.cfg.state);
  if (prevChannel && prevChannel !== S.cfg.channel) connectLive();
  await loadRoute(S.cfg.routeId, S.cfg.reverse);
  render();
  if (!S.didInitialFit) {
    S.didInitialFit = true;
    if (S.records.size || S.route) fitAll();
    else if (!Number.isNaN(S.cfg.lat)) map.setView([S.cfg.lat, S.cfg.lon], 15);
  }
}

function ingest(b64) {
  for (const m of decodeChunk(b64, inflate)) {
    if (m.num === MSG.RECORD && m.f[253] != null) {
      S.records.set(m.f[253], toRecord(m.f));
    } else if (m.num === MSG.SESSION) {
      const s = toSession(m.f);
      if (!S.session || (s.time || 0) >= (S.session.time || 0)) S.session = s;
    }
  }
}

async function loadRoute(id, reverse) {
  const key = id ? id + ':' + reverse : null;
  if (key === S.routeKey) return;
  S.routeKey = key;
  if (!id) { S.route = null; return; }
  try {
    const meta = await fetch(`${WAHOO}/users/live/${encodeURIComponent(S.token)}/routes/${encodeURIComponent(id)}`).then((r) => r.json());
    const url = meta && meta.file && meta.file.url;
    if (!url) throw new Error('no route file');
    const buf = new Uint8Array(await fetch(url).then((r) => r.arrayBuffer()));
    let msgs;
    try { msgs = decodeFit(buf); } catch { msgs = decodeFit(inflate(buf)); }
    let pts = msgs.filter((m) => m.num === MSG.RECORD).map((m) => toRecord(m.f)).filter((r) => r.lat != null);
    const fileTotal = pts.length ? pts[pts.length - 1].dist : null;
    if (reverse) pts = pts.reverse();
    const coords = pts.map((p) => [p.lat, p.lon]);
    const cum = cumulative(coords);
    const total = cum[cum.length - 1];
    S.route = {
      name: (meta.name || '').trim(),
      coords, cum, total,
      alt: pts.map((p) => p.alt),
      ascent: parseFloat(meta.ascent) || computeAscent(pts),
      // Cues describe the forward direction, so they'd be wrong ridden in reverse.
      cues: reverse ? [] : readCues(msgs.filter((m) => m.num === MSG.COURSE_POINT), fileTotal, total),
      reversed: reverse,
    };
  } catch (e) {
    console.warn('Route load failed', e);
    S.route = null;
    banner("Planned route couldn't be loaded.", 6000);
    setTimeout(() => {
      if (S.routeKey !== key) return; // route changed meanwhile
      S.routeKey = null;
      loadRoute(id, reverse).then(render);
    }, 60000);
  }
}

// ---------- live feed ----------
function connectLive() {
  if (!S.cfg || !S.cfg.mbUrl || !window.Faye) return;
  if (S.faye) S.faye.disconnect();
  const client = new Faye.Client(S.cfg.mbUrl);
  S.faye = client;
  const base = '/livetrack/' + S.cfg.channel;
  client.subscribe(base, (msg) => {
    S.lastMsgAt = Date.now();
    if (Array.isArray(msg.fit)) msg.fit.forEach(ingest);
    if (msg.workout_state) setState(msg.workout_state);
    render();
  });
  client.subscribe(base + '/commands', (msg) => {
    S.lastMsgAt = Date.now();
    if (msg.command === 'start_new_workout') {
      S.records.clear(); S.session = null; S.didInitialFit = false;
      loadPage().catch(() => {});
    }
  });
  client.subscribe(base + '/routes', async (msg) => {
    await loadRoute(msg.route_id, !!msg.reverse);
    render();
  });
}

// ---------- rendering ----------
function sortedRecords() {
  return [...S.records.values()].sort((a, b) => a.time - b.time);
}

function render() {
  const recs = sortedRecords();
  const pts = recs.filter((r) => r.lat != null && r.lon != null && !(r.lat === 0 && r.lon === 0));
  trackLine.setLatLngs(pts.map((r) => [r.lat, r.lon]));

  if (S.route) {
    routeLine.setLatLngs(S.route.coords);
    const c = S.route.coords;
    if (c.length) {
      if (!startPin) startPin = L.marker(c[0], { icon: pinIcon('start'), interactive: false }).addTo(map);
      if (!finishPin) finishPin = L.marker(c[c.length - 1], { icon: pinIcon('finish'), interactive: false }).addTo(map);
      startPin.setLatLng(c[0]); finishPin.setLatLng(c[c.length - 1]);
    }
  } else {
    routeLine.setLatLngs([]);
    if (startPin) { startPin.remove(); startPin = null; }
    if (finishPin) { finishPin.remove(); finishPin = null; }
  }

  const last = pts[pts.length - 1];
  if (last) {
    const ll = [last.lat, last.lon];
    if (!rider) rider = L.marker(ll, { icon: L.divIcon({ className: '', html: '<div class="rider-dot"></div>', iconSize: [18, 18] }), zIndexOffset: 1000 }).addTo(map);
    rider.setLatLng(ll);
    rider.getElement()?.firstChild?.classList.toggle('idle', S.state !== 'in_progress');
    if (S.follow) map.panTo(ll, { animate: true });
  }
  S.match = S.route && S.route.coords.length > 1 ? matchRoute(S.route, recs) : null;
  renderRouteName();
  renderStats(recs);
  renderInfo(recs);
  markGraphable(recs);
  renderChart(recs);
}

function renderRouteName() {
  const name = S.route && S.route.name;
  const done = S.state === 'completed' || S.state === 'expired';
  $('route-name').textContent = name ? `${$('rider-name').textContent} ${done ? 'followed' : 'is following'} a route: ${name}` : '';
  $('route-name').classList.toggle('hidden', !name);
  $('viewer').classList.toggle('has-route', !!name);
}

function renderStats(recs) {
  const last = recs[recs.length - 1] || {};
  const lastWith = (k) => { for (let i = recs.length - 1; i >= 0; i--) if (recs[i][k] != null) return recs[i][k]; return null; };
  const s = S.session || {};
  const dist = s.dist || lastWith('dist');

  $('s-dist').textContent = fmtDist(dist);
  $('s-time').textContent = fmtDur(s.timer ?? s.elapsed);
  $('s-speed').textContent = fmtSpeed(last.speed);
  $('s-avg').textContent = fmtSpeed(s.avgSpeed || (dist && s.timer ? dist / s.timer : null));
  $('s-alt').textContent = fmtElev(lastWith('alt'));
  $('s-asc').textContent = fmtElev(s.ascent ?? computeAscent(recs));
  $('s-hr').textContent = last.hr != null ? last.hr + ' bpm' : '—';
  $('s-pwr').textContent = last.power != null ? last.power + ' W' : '—';
  $('s-cad').textContent = last.cad != null ? last.cad + ' rpm' : '—';
  const t = lastWith('temp');
  $('s-temp').textContent = t == null ? '—' : S.metric ? t + '°C' : Math.round(t * 9 / 5 + 32) + '°F';

  if (S.route && S.route.total) {
    $('route-row').classList.remove('hidden');
    const done = S.match ? S.match.current : 0;
    $('route-bar').style.width = (100 * done / S.route.total).toFixed(1) + '%';
    const off = S.match && !S.match.onRoute && S.records.size ? ' · off route' : '';
    $('route-text').textContent = `${fmtDist(done)} of ${fmtDist(S.route.total)} · ${fmtDist(S.route.total - done)} to go${off}`;
  } else {
    $('route-row').classList.add('hidden');
  }
}

// ---------- info tab ----------
// Seconds actually moving, judged by the odometer so it works with auto-pause off.
function movingSeconds(recs) {
  let s = 0;
  for (let i = 1; i < recs.length; i++) {
    const a = recs[i - 1], b = recs[i];
    const dt = (b.time - a.time) / 1000;
    if (dt > 0 && a.dist != null && b.dist != null && (b.dist - a.dist) / dt >= 0.5) s += dt;
  }
  return s;
}

function renderInfo(recs) {
  const lastWith = (k) => { for (let i = recs.length - 1; i >= 0; i--) if (recs[i][k] != null) return recs[i][k]; return null; };
  const s = S.session || {};
  const first = recs[0], last = recs[recs.length - 1];
  const elapsed = s.elapsed ?? (first ? (last.time - first.time) / 1000 : null);
  const moving = movingSeconds(recs);

  $('i-stopped').textContent = elapsed == null ? '—' : fmtDur(Math.max(0, elapsed - moving));
  const grade = last ? last.grade : null;
  $('i-grade').textContent = grade == null ? '—' : grade.toFixed(1) + '%';
  const batt = lastWith('battery');
  $('i-batt').textContent = batt == null ? '—' : Math.round(batt) + '%';
  const acc = last ? last.gpsAcc : null;
  $('i-gps').textContent = acc == null ? '—' : '±' + fmtElev(acc);

  const route = S.route;
  for (const tile of document.querySelectorAll('.route-only')) tile.classList.toggle('hidden', !route);
  $('i-climb').textContent = route ? fmtElev(route.ascent) : '—';

  // Finish estimate: distance left at the average moving speed so far.
  let eta = '—';
  const dist = s.dist || lastWith('dist');
  const speed = dist > 800 && moving > 0 ? dist / (s.timer && s.timer < moving ? s.timer : moving) : 0;
  const live = S.state === 'in_progress' || S.state === 'paused';
  if (route && S.match && live && speed > 1) {
    const left = route.total - S.match.current;
    eta = new Date(Date.now() + (left / speed) * 1000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  }
  $('i-eta').textContent = eta;
  renderCues();
}

let cueKey = null;
function renderCues() {
  const route = S.route;
  const cues = route ? route.cues : [];
  $('cue-block').classList.toggle('hidden', !cues.length);
  $('cue-note').textContent = !route ? 'No planned route on this ride.' : route.reversed ? "Turn cues aren't shown for a reversed route." : cues.length ? '' : 'This route has no turn cues.';
  if (!cues.length) { cueKey = null; return; }

  const here = S.match ? S.match.current : 0;
  let next = cues.findIndex((c) => c.at > here + 20);
  if (next < 0) next = cues.length;
  const list = $('cue-list');
  const key = `${S.routeKey}:${S.metric}:${next}`;
  if (key !== cueKey) {
    // Only rebuild (and re-scroll) when the next turn changes, so manual scrolling sticks.
    cueKey = key;
    list.textContent = '';
    cues.forEach((c, i) => {
      const li = document.createElement('li');
      li.className = i < next ? 'passed' : i === next ? 'next' : '';
      for (const [cls, text] of [['cue-icon', c.icon], ['cue-text', c.text], ['cue-dist', fmtDist(c.at)]]) {
        const span = document.createElement('span');
        span.className = cls;
        span.textContent = text;
        li.appendChild(span);
      }
      list.appendChild(li);
    });
    scrollToNextCue();
  }
  const item = list.children[next];
  if (item) item.lastChild.textContent = 'in ' + fmtDist(Math.max(0, cues[next].at - here));
}

function scrollToNextCue() {
  const list = $('cue-list');
  const item = list.querySelector('.next');
  if (item) list.scrollTop = item.offsetTop - list.offsetTop;
}

function showTab(name) {
  for (const b of document.querySelectorAll('[data-tab]')) b.setAttribute('aria-selected', String(b.dataset.tab === name));
  $('tab-stats').classList.toggle('hidden', name !== 'stats');
  $('tab-info').classList.toggle('hidden', name !== 'info');
  $('stats').classList.remove('collapsed');
  $('stats-toggle').setAttribute('aria-expanded', 'true');
  if (name === 'info') scrollToNextCue(); // can't scroll while hidden
}

// Ascent fallback with a 3 m hysteresis to ignore barometer noise.
function computeAscent(recs) {
  let up = 0, ref = null;
  for (const r of recs) {
    if (r.alt == null) continue;
    if (ref == null) { ref = r.alt; continue; }
    if (r.alt - ref >= 3) { up += r.alt - ref; ref = r.alt; }
    else if (ref - r.alt >= 3) ref = r.alt;
  }
  return recs.length ? up : null;
}

function tick() {
  const recs = S.records.size ? Math.max(...S.records.keys()) : null;
  const lastTime = recs != null ? S.records.get(recs).time : null;
  const el = $('updated');
  if (!lastTime) { el.textContent = 'No data yet'; return; }
  const age = Date.now() - lastTime;
  el.textContent = 'Last fix ' + fmtAgo(age);
  el.classList.toggle('stale', S.state === 'in_progress' && age > STALE_MS);
  if (S.cfg && S.cfg.expiresAt && Date.now() > S.cfg.expiresAt && S.state !== 'expired') setState('expired');
}

function setState(st) {
  S.state = st || 'none';
  const b = $('state-badge');
  const label = { in_progress: 'Live', paused: 'Paused', completed: 'Ended', expired: 'Expired', none: 'Not started', loading: 'Loading' }[S.state] || S.state;
  b.textContent = label;
  b.className = 'badge ' + ({ in_progress: 'live', paused: 'paused', completed: 'ended', expired: 'expired' }[S.state] || '');
}

// ---------- graphs ----------
// Values are converted to display units before plotting so the axis ticks come out round.
const METRICS = {
  speed: { label: 'Speed', zero: true, conv: (v) => v * (S.metric ? 3.6 : 2.236936), unit: () => (S.metric ? 'km/h' : 'mph'), digits: 1 },
  alt: { label: 'Elevation', conv: (v) => v * (S.metric ? 1 : 3.28084), unit: () => (S.metric ? 'm' : 'ft'), digits: 0 },
  hr: { label: 'Heart rate', overRoute: true, unit: () => 'bpm', digits: 0 },
  power: { label: 'Power', overRoute: true, zero: true, unit: () => 'W', digits: 0 },
  cad: { label: 'Cadence', zero: true, unit: () => 'rpm', digits: 0 },
  temp: { label: 'Temp', conv: (v) => (S.metric ? v : v * 9 / 5 + 32), unit: () => (S.metric ? '°C' : '°F'), digits: 0 },
};
let chartKey = null, chartHoverT = null;

const hasData = (recs, k) => recs.some((r) => r[k] != null);

function markGraphable(recs) {
  for (const tile of document.querySelectorAll('[data-metric]')) {
    tile.classList.toggle('graphable', hasData(recs, tile.dataset.metric));
  }
}

function openChart(key) {
  const recs = sortedRecords();
  if (!hasData(recs, key)) return;
  chartKey = key;
  chartHoverT = null;
  $('chart-panel').classList.remove('hidden');
  $('viewer').classList.add('chart-open');
  renderChart(recs);
}

function closeChart() {
  chartKey = null;
  $('chart-panel').classList.add('hidden');
  $('viewer').classList.remove('chart-open');
}

function renderChart(recs) {
  if (!chartKey) return;
  const tabs = $('chart-tabs');
  tabs.textContent = '';
  for (const [k, def] of Object.entries(METRICS)) {
    if (!hasData(recs, k)) continue;
    const b = document.createElement('button');
    b.textContent = def.label;
    b.setAttribute('aria-pressed', String(k === chartKey));
    b.onclick = () => openChart(k);
    tabs.appendChild(b);
  }
  const def = METRICS[chartKey];
  // Heart rate and power are plotted along the route, over its elevation profile.
  const route = def.overRoute && S.match && S.route.alt.some((a) => a != null) ? S.route : null;
  const points = [];
  let sum = 0, count = 0, max = -Infinity, reached = -1;
  recs.forEach((r, i) => {
    if (r[chartKey] == null) return;
    const v = def.conv ? def.conv(r[chartKey]) : r[chartKey];
    sum += v;
    count++;
    if (v > max) max = v;
    if (!route) { points.push({ t: r.time, v }); return; }
    const d = S.match.along[i];
    if (d != null && d > reached) { points.push({ t: d, v }); reached = d; }
  });
  const format = (v) => `${v.toFixed(def.digits)} ${def.unit()}`;
  $('chart-summary').textContent = count ? `Average ${format(sum / count)} · Max ${format(max)}` : 'No data yet.';
  $('chart-note').textContent = route ? 'Shaded: planned route elevation. Line: ' + def.label.toLowerCase() + ' where ridden.' : '';
  drawChart($('chart-host'), points, {
    zero: def.zero, format, hoverT: chartHoverT, onHover: (t) => { chartHoverT = t; },
    ...(route && {
      domain: [0, route.total],
      gap: 500,
      xLabel: fmtDist,
      backdrop: route.cum.map((d, i) => ({ t: d, v: route.alt[i] })).filter((p) => p.v != null),
      backdropLabel: (v) => 'elev ' + fmtElev(v),
    }),
  });
}

// ---------- UI ----------
function wireUi() {
  for (const tile of document.querySelectorAll('[data-metric]')) {
    tile.onclick = () => openChart(tile.dataset.metric);
    tile.onkeydown = (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openChart(tile.dataset.metric); }
    };
  }
  $('chart-close').onclick = closeChart;
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { closeChart(); toggleZoomMenu(false); } });
  window.addEventListener('resize', () => { if (chartKey) renderChart(sortedRecords()); });
  $('btn-follow').onclick = () => setFollow(!S.follow);
  $('btn-zoom').onclick = () => toggleZoomMenu($('zoom-menu').classList.contains('hidden'));
  for (const item of $('zoom-menu').children) {
    item.onclick = () => { toggleZoomMenu(false); zoomTo(item.dataset.zoom, Number(item.dataset.radius) || 0); };
  }
  document.addEventListener('pointerdown', (e) => { if (!e.target.closest('.zoom-wrap')) toggleZoomMenu(false); }, true);
  $('btn-fit').onclick = () => { setFollow(false); fitAll(); };
  $('units').onchange = (e) => { S.metric = e.target.value === 'metric'; localStorage.setItem('lt_units', e.target.value); render(); };
  for (const b of document.querySelectorAll('[data-tab]')) b.onclick = () => showTab(b.dataset.tab);
  $('stats-toggle').onclick = () => {
    const c = $('stats').classList.toggle('collapsed');
    $('stats-toggle').setAttribute('aria-expanded', String(!c));
  };
}

let bannerTimer;
function banner(text, ms) {
  const b = $('banner');
  b.textContent = text;
  b.classList.remove('hidden');
  clearTimeout(bannerTimer);
  if (ms) bannerTimer = setTimeout(() => b.classList.add('hidden'), ms);
}

function pinIcon(kind) {
  return L.divIcon({ className: '', html: `<div class="pin ${kind}"></div>`, iconSize: [14, 14] });
}

// ---------- formatting ----------
function fmtDist(m) {
  if (m == null) return '—';
  return S.metric ? (m / 1000).toFixed(m < 10000 ? 2 : 1) + ' km' : (m / 1609.344).toFixed(m < 16093 ? 2 : 1) + ' mi';
}
function fmtSpeed(ms) {
  if (ms == null) return '—';
  return S.metric ? (ms * 3.6).toFixed(1) + ' km/h' : (ms * 2.236936).toFixed(1) + ' mph';
}
function fmtElev(m) {
  if (m == null) return '—';
  return S.metric ? Math.round(m) + ' m' : Math.round(m * 3.28084).toLocaleString() + ' ft';
}
function fmtDur(s) {
  if (s == null) return '—';
  s = Math.round(s);
  const h = Math.floor(s / 3600), mi = Math.floor((s % 3600) / 60), se = s % 60;
  return (h ? h + ':' + String(mi).padStart(2, '0') : mi) + ':' + String(se).padStart(2, '0');
}
function fmtAgo(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return s + 's ago';
  if (s < 3600) return Math.floor(s / 60) + 'm ago';
  return Math.floor(s / 3600) + 'h ' + Math.floor((s % 3600) / 60) + 'm ago';
}
function titleCase(s) {
  return s.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
}

// ---------- boot ----------
// Keep this last: start() needs every const/let above it to be initialized.
const token = parseToken(new URLSearchParams(location.search).get('t') || '');
$('version').textContent = 'v' + VERSION;
if (token) start(token); else showLanding();
