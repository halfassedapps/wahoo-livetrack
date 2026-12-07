// The only module that knows how Wahoo's LiveTrack works. It's an undocumented
// internal API, so breakage from Wahoo's side should be fixable here alone.
import { inflate } from 'https://cdn.jsdelivr.net/npm/pako@2.1.0/dist/pako.esm.mjs';
import { decodeChunk, decodeFit } from './fit.js';

const WAHOO = 'https://www.wahooligan.com';

// Accepts a full LiveTrack link or a bare token.
export function parseToken(input) {
  const s = input.trim();
  const m = s.match(/\/users\/live\/([A-Za-z0-9_-]+)/);
  if (m) return m[1];
  return /^[A-Za-z0-9_-]{6,}$/.test(s) ? s : null;
}

const pageUrl = (token) => `${WAHOO}/users/live/${encodeURIComponent(token)}`;
const decodeChunks = (chunks) => chunks.flatMap((c) => decodeChunk(c, inflate));
const titleCase = (s) => s.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());

function parseConfig(d) {
  return {
    channel: d.channel,
    feedUrl: d.mbUrl,
    routeId: d.routeId || null,
    reverse: d.reverse === 'true',
    state: d.workoutState,
    expiresAt: d.expiresAt ? new Date(d.expiresAt.replace(' UTC', 'Z').replace(' ', 'T')) : null,
    lat: parseFloat(d.lat),
    lon: parseFloat(d.lon),
    metric: d.metricUnits === 'true',
  };
}

// -> { riderName, config (null if expired or invalid), messages }
export async function fetchLiveTrack(token) {
  const res = await fetch(pageUrl(token), { cache: 'no-store' });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const html = await res.text();
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const riderName = titleCase((doc.title || '').split('|').pop().trim());
  const el = doc.querySelector('[data-channel]');
  if (!el || !el.dataset.channel) return { riderName, config: null, messages: [] };

  const embedded = html.match(/window\.livetrack_fit\s*=\s*(\[[\s\S]*?\]);/);
  const raw = html.match(/window\.livetrack_raw_fit\s*=\s*"([^"]*)"/);
  const chunks = embedded ? JSON.parse(embedded[1]) : [];
  if (raw && raw[1]) chunks.push(raw[1]);
  return { riderName, config: parseConfig(el.dataset), messages: decodeChunks(chunks) };
}

// -> { name, ascent (m, may be NaN), messages }
export async function fetchRoute(token, id) {
  const meta = await fetch(`${pageUrl(token)}/routes/${encodeURIComponent(id)}`).then((r) => r.json());
  const url = meta && meta.file && meta.file.url;
  if (!url) throw new Error('no route file');
  const bytes = new Uint8Array(await fetch(url).then((r) => r.arrayBuffer()));
  let messages;
  try { messages = decodeFit(bytes); } catch { messages = decodeFit(inflate(bytes)); }
  return { name: (meta.name || '').trim(), ascent: parseFloat(meta.ascent), messages };
}

// Subscribe to the push feed. Returns a function that disconnects.
export function connectFeed({ feedUrl, channel }, { onData, onNewWorkout, onRoute }) {
  if (!feedUrl || !window.Faye) return () => {};
  const client = new window.Faye.Client(feedUrl);
  const base = '/livetrack/' + channel;
  client.subscribe(base, (msg) => onData({
    messages: Array.isArray(msg.fit) ? decodeChunks(msg.fit) : [],
    state: msg.workout_state,
  }));
  client.subscribe(base + '/commands', (msg) => {
    if (msg.command === 'start_new_workout') onNewWorkout();
  });
  client.subscribe(base + '/routes', (msg) => onRoute(msg.route_id, !!msg.reverse));
  return () => client.disconnect();
}
