// The planned route: its geometry, turn cues, and where the rider is along it.
import { MSG, toRecord } from '../data/fit.js';
import { computeAscent } from './ride.js';

const R = 6371000;
const RAD = Math.PI / 180;
const ON_ROUTE_M = 75;

// Flat-earth metres from point p to b/a, good enough at segment scale.
function projectOnSegment(lat, lon, a, b) {
  const k = Math.cos(lat * RAD);
  const ax = (a[1] - lon) * RAD * R * k, ay = (a[0] - lat) * RAD * R;
  const bx = (b[1] - lon) * RAD * R * k, by = (b[0] - lat) * RAD * R;
  const dx = bx - ax, dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const f = len2 ? Math.min(1, Math.max(0, -(ax * dx + ay * dy) / len2)) : 0;
  return { off: Math.hypot(ax + f * dx, ay + f * dy), f };
}

function cumulative(coords) {
  const cum = [0];
  for (let i = 1; i < coords.length; i++) {
    const [a, b] = [coords[i - 1], coords[i]];
    const x = (b[1] - a[1]) * RAD * Math.cos(((a[0] + b[0]) / 2) * RAD);
    const y = (b[0] - a[0]) * RAD;
    cum.push(cum[i - 1] + Math.hypot(x, y) * R);
  }
  return cum;
}

// Distance along the route for each record (null when off route), following the
// ride in order so loops and out-and-backs don't jump to the wrong pass.
export function matchRoute(route, records) {
  const { coords, cum } = route;
  const along = new Array(records.length).fill(null);
  let cur = 0, seg = 0, onRoute = false;

  const search = (r, from, to) => {
    let best = null;
    for (let i = from; i < to; i++) {
      const p = projectOnSegment(r.lat, r.lon, coords[i], coords[i + 1]);
      if (p.off > ON_ROUTE_M) continue;
      const d = cum[i] + p.f * (cum[i + 1] - cum[i]);
      const score = p.off + 0.01 * Math.max(0, d - cur) + 0.05 * Math.max(0, cur - d);
      if (!best || score < best.score) best = { score, d, i };
    }
    return best;
  };

  records.forEach((r, n) => {
    if (r.lat == null || r.lon == null) return;
    let from = seg, to = seg;
    while (from > 0 && cum[from] > cur - 300) from--;
    while (to < coords.length - 1 && cum[to] < cur + 1500) to++;
    // Rejoining after a detour (or first contact): look ahead first, then anywhere.
    const hit = search(r, from, to) || search(r, seg, coords.length - 1) || search(r, 0, seg);
    onRoute = !!hit;
    if (hit) { cur = hit.d; seg = hit.i; along[n] = hit.d; }
  });
  return { along, current: cur, onRoute };
}

// FIT course_point types.
const CUES = {
  1: ['▲', 'Summit'], 2: ['▼', 'Valley'], 3: ['💧', 'Water'], 4: ['🍌', 'Food'], 5: ['⚠', 'Danger'],
  6: ['←', 'Left'], 7: ['→', 'Right'], 8: ['↑', 'Straight'], 16: ['↖', 'Keep left'], 17: ['↗', 'Keep right'],
  18: ['↑', 'Keep middle'], 19: ['↖', 'Slight left'], 20: ['↰', 'Sharp left'], 21: ['↗', 'Slight right'],
  22: ['↱', 'Sharp right'], 23: ['↶', 'U-turn'],
};

// messages: course_point fields 4 = distance (cm), 5 = type, 6 = name.
// fileTotal is the route file's own length, used to rescale onto our distances.
function readCues(messages, fileTotal, total) {
  const scale = fileTotal ? total / fileTotal : 1;
  return messages
    .filter((m) => m.f[4] != null)
    .map((m) => {
      const [icon, label] = CUES[m.f[5]] || ['•', 'Waypoint'];
      return { at: (m.f[4] / 100) * scale, icon, text: m.f[6] || label };
    })
    .sort((a, b) => a.at - b.at);
}

// Build a route from a fetched route file ({ name, ascent, messages }).
export function buildRoute({ name, ascent, messages }, reverse) {
  let points = messages.filter((m) => m.num === MSG.RECORD).map((m) => toRecord(m.f)).filter((r) => r.lat != null);
  if (points.length < 2) throw new Error('route file has no track');
  const fileTotal = points[points.length - 1].dist;
  if (reverse) points = points.reverse();
  const coords = points.map((p) => [p.lat, p.lon]);
  const cum = cumulative(coords);
  const total = cum[cum.length - 1];
  return {
    name,
    coords,
    cum,
    total,
    alt: points.map((p) => p.alt),
    ascent: ascent || computeAscent(points),
    // Cues describe the forward direction, so they'd be wrong ridden in reverse.
    cues: reverse ? [] : readCues(messages.filter((m) => m.num === MSG.COURSE_POINT), fileTotal, total),
    reversed: reverse,
  };
}
