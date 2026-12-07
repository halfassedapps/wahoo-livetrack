// Single-series ride graph: SVG line over clock time, with a hover/touch readout.
const NS = 'http://www.w3.org/2000/svg';
const GAP_MS = 30000; // break the line across pauses and dropouts

function el(parent, tag, attrs, text) {
  const n = document.createElementNS(NS, tag);
  for (const k in attrs) n.setAttribute(k, attrs[k]);
  if (text != null) n.textContent = text;
  parent.appendChild(n);
  return n;
}

const clock = (t) => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

// Average into at most `n` time buckets so long rides stay readable.
function downsample(points, n) {
  if (points.length <= n) return points;
  const t0 = points[0].t, width = (points[points.length - 1].t - t0) / n || 1;
  const out = [];
  let key = null, st = 0, sv = 0, c = 0;
  const flush = () => { if (c) out.push({ t: st / c, v: sv / c }); st = sv = c = 0; };
  for (const p of points) {
    const k = Math.floor((p.t - t0) / width);
    if (k !== key) { flush(); key = k; }
    st += p.t; sv += p.v; c++;
  }
  flush();
  return out;
}

function niceTicks(lo, hi, count) {
  const raw = (hi - lo) / count, mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((m) => m * mag).find((s) => s >= raw);
  const ticks = [];
  for (let v = Math.floor(lo / step) * step; v < hi + step; v += step) ticks.push(+v.toFixed(6));
  return ticks;
}

// points: [{t: ms, v: number}] sorted by t. format(v) -> label with unit.
// hoverT keeps the readout in place across live redraws.
export function drawChart(host, points, { zero, format, hoverT, onHover }) {
  host.textContent = '';
  const W = host.clientWidth, H = host.clientHeight;
  const m = { l: 44, r: 10, t: 22, b: 20 };
  const pts = downsample(points, Math.max(50, Math.floor((W - m.l - m.r) / 1.5)));
  if (pts.length < 2) { host.textContent = 'Not enough data yet.'; return; }

  let lo = Infinity, hi = -Infinity;
  for (const p of pts) { if (p.v < lo) lo = p.v; if (p.v > hi) hi = p.v; }
  if (zero) lo = Math.min(0, lo);
  if (hi - lo < 4) { hi += 2; if (!zero) lo -= 2; }
  const ticks = niceTicks(lo, hi, 4);
  lo = ticks[0]; hi = ticks[ticks.length - 1];

  const t0 = pts[0].t, t1 = pts[pts.length - 1].t;
  const x = (t) => m.l + (W - m.l - m.r) * (t - t0) / (t1 - t0);
  const y = (v) => H - m.b - (H - m.t - m.b) * (v - lo) / (hi - lo);

  const svg = el(host, 'svg', { width: W, height: H, role: 'img' });
  for (const v of ticks) {
    el(svg, 'line', { x1: m.l, x2: W - m.r, y1: y(v), y2: y(v), class: 'grid-line' });
    el(svg, 'text', { x: m.l - 6, y: y(v) + 3, 'text-anchor': 'end' }, v.toLocaleString());
  }
  for (const [f, anchor] of [[0, 'start'], [0.5, 'middle'], [1, 'end']]) {
    const t = t0 + (t1 - t0) * f;
    el(svg, 'text', { x: x(t), y: H - 5, 'text-anchor': anchor }, clock(t));
  }
  let d = '';
  pts.forEach((p, i) => {
    const gap = i === 0 || p.t - pts[i - 1].t > Math.max(GAP_MS, 3 * (t1 - t0) / pts.length);
    d += (gap ? 'M' : 'L') + x(p.t).toFixed(1) + ' ' + y(p.v).toFixed(1);
  });
  el(svg, 'path', { d, class: 'series' });

  const cross = el(svg, 'line', { y1: m.t, y2: H - m.b, class: 'cross', visibility: 'hidden' });
  const dot = el(svg, 'circle', { r: 4, class: 'dot', visibility: 'hidden' });
  const tip = el(svg, 'text', { y: 12, class: 'tip' });
  const show = (t) => {
    let best = pts[0];
    for (const p of pts) if (Math.abs(p.t - t) < Math.abs(best.t - t)) best = p;
    const px = x(best.t);
    cross.setAttribute('x1', px); cross.setAttribute('x2', px);
    dot.setAttribute('cx', px); dot.setAttribute('cy', y(best.v));
    cross.setAttribute('visibility', 'visible'); dot.setAttribute('visibility', 'visible');
    tip.textContent = `${format(best.v)} at ${clock(best.t)}`;
    tip.setAttribute('x', px);
    tip.setAttribute('text-anchor', px < W / 3 ? 'start' : px > (2 * W) / 3 ? 'end' : 'middle');
  };
  const move = (e) => {
    const px = e.clientX - svg.getBoundingClientRect().left;
    const t = t0 + (t1 - t0) * Math.min(1, Math.max(0, (px - m.l) / (W - m.l - m.r)));
    show(t); onHover(t);
  };
  svg.addEventListener('pointerdown', move);
  svg.addEventListener('pointermove', move);
  if (hoverT != null) show(hoverT);
}
