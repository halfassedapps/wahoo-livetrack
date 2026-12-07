// Single-series ride graph: SVG line over clock time (or route distance, with the
// route's elevation shaded behind it) and a hover/touch readout.
const NS = 'http://www.w3.org/2000/svg';
import { fmtClock } from '../format.js';

const GAP_MS = 30000; // break the line across pauses and dropouts

function el(parent, tag, attrs, text) {
  const n = document.createElementNS(NS, tag);
  for (const k in attrs) n.setAttribute(k, attrs[k]);
  if (text != null) n.textContent = text;
  parent.appendChild(n);
  return n;
}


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

const MARGIN = { l: 44, r: 10, t: 22, b: 20 };

const extent = (points) => points.reduce(([lo, hi], p) => [Math.min(lo, p.v), Math.max(hi, p.v)], [Infinity, -Infinity]);

const nearest = (points, t) => points.reduce((best, p) => (Math.abs(p.t - t) < Math.abs(best.t - t) ? p : best), points[0]);

// Value axis: padded so a flat line isn't magnified into noise.
function valueTicks(points, zero) {
  let [lo, hi] = points.length ? extent(points) : [0, 100];
  if (zero) lo = Math.min(0, lo);
  if (hi - lo < 4) { hi += 2; if (!zero) lo -= 2; }
  return niceTicks(lo, hi, 4);
}

// Pixel geometry for one chart.
function makeFrame(width, height, [t0, t1], ticks) {
  const lo = ticks[0], hi = ticks[ticks.length - 1];
  const plotW = width - MARGIN.l - MARGIN.r;
  const plotH = height - MARGIN.t - MARGIN.b;
  const bottom = height - MARGIN.b;
  return {
    width, height, plotW, plotH, bottom, t0, t1,
    x: (t) => MARGIN.l + (plotW * (t - t0)) / (t1 - t0),
    y: (v) => bottom - (plotH * (v - lo)) / (hi - lo),
    timeAt: (px) => t0 + (t1 - t0) * Math.min(1, Math.max(0, (px - MARGIN.l) / plotW)),
  };
}

// Heights for a backdrop that has no axis of its own.
function silhouette(f, backdrop) {
  const [low, high] = extent(backdrop);
  // At least 60 m of range so flat routes don't look mountainous.
  const range = Math.max(high - low, 60);
  return (v) => f.bottom - f.plotH * (0.05 + (0.8 * (v - low)) / range);
}

// Context shading behind the series. y maps a backdrop value to a pixel.
function drawBackdrop(svg, f, backdrop, y) {
  const line = backdrop.map((p) => `L${f.x(p.t).toFixed(1)} ${y(p.v).toFixed(1)}`).join('');
  const d = `M${f.x(backdrop[0].t).toFixed(1)} ${f.bottom}${line}L${f.x(backdrop.at(-1).t).toFixed(1)} ${f.bottom}Z`;
  el(svg, 'path', { d, class: 'backdrop' });
}

function drawAxes(svg, f, ticks, xLabel) {
  for (const v of ticks) {
    el(svg, 'line', { x1: MARGIN.l, x2: f.width - MARGIN.r, y1: f.y(v), y2: f.y(v), class: 'grid-line' });
    el(svg, 'text', { x: MARGIN.l - 6, y: f.y(v) + 3, 'text-anchor': 'end' }, v.toLocaleString());
  }
  for (const [share, anchor] of [[0, 'start'], [0.5, 'middle'], [1, 'end']]) {
    const t = f.t0 + (f.t1 - f.t0) * share;
    el(svg, 'text', { x: f.x(t), y: f.height - 5, 'text-anchor': anchor }, xLabel(t));
  }
}

function drawSeries(svg, f, points, gap) {
  const widest = Math.max(gap, (3 * (f.t1 - f.t0)) / f.plotW);
  const d = points.map((p, i) => {
    const broken = i === 0 || p.t - points[i - 1].t > widest;
    return `${broken ? 'M' : 'L'}${f.x(p.t).toFixed(1)} ${f.y(p.v).toFixed(1)}`;
  }).join('');
  if (d) el(svg, 'path', { d, class: 'series' });
}

// "You are here", visible even before the line is long enough to see.
function drawLatest(svg, f, points) {
  const last = points.at(-1);
  if (last) el(svg, 'circle', { cx: f.x(last.t), cy: f.y(last.v), r: 4, class: 'dot' });
}

// Crosshair and value label; returns a function that shows the reading at t.
function createReadout(svg, f, points, { partial, format, xLabel, backdrop, backdropLabel }) {
  const cross = el(svg, 'line', { y1: MARGIN.t, y2: f.bottom, class: 'cross', visibility: 'hidden' });
  const dot = el(svg, 'circle', { r: 4, class: 'dot', visibility: 'hidden' });
  const tip = el(svg, 'text', { y: 12, class: 'tip' });
  return (t) => {
    // When the series covers only part of the axis, far from it there is no value.
    let best = points.length ? nearest(points, t) : null;
    if (best && partial && Math.abs(best.t - t) > (f.t1 - f.t0) * 0.02) best = null;
    const at = best ? best.t : t;
    const parts = best ? [format(best.v)] : [];
    if (backdrop?.length) parts.push(backdropLabel(nearest(backdrop, at).v));
    const px = f.x(at);
    cross.setAttribute('x1', px);
    cross.setAttribute('x2', px);
    cross.setAttribute('visibility', 'visible');
    if (best) {
      dot.setAttribute('cx', px);
      dot.setAttribute('cy', f.y(best.v));
    }
    dot.setAttribute('visibility', best ? 'visible' : 'hidden');
    tip.textContent = `${parts.join(' · ')} at ${xLabel(at)}`;
    tip.setAttribute('x', px);
    tip.setAttribute('text-anchor', px < f.width / 3 ? 'start' : px > (2 * f.width) / 3 ? 'end' : 'middle');
  };
}

// Thin the series to about one point per 1.5 px of the width it actually covers.
function fitToWidth(points, width, domain) {
  const share = domain && points.length > 1 ? (points.at(-1).t - points[0].t) / (domain[1] - domain[0]) : 1;
  const plotW = width - MARGIN.l - MARGIN.r;
  return downsample(points, Math.max(2, Math.floor((plotW * share) / 1.5)));
}

// points: [{t: x, v: number}] sorted by t. format(v) -> label with unit.
// t is a timestamp unless domain/xLabel say otherwise. backdrop is context drawn as
// a silhouette, or on the value axis when backdropScale converts it to axis units.
// hoverT keeps the readout in place across live redraws.
export function drawChart(host, points, opts) {
  const { zero, format, hoverT, onHover, domain, gap = GAP_MS, xLabel = fmtClock, backdrop, backdropLabel, backdropScale } = opts;
  host.textContent = '';
  const width = host.clientWidth, height = host.clientHeight;
  const pts = fitToWidth(points, width, domain);
  if (!domain && pts.length < 2) { host.textContent = 'Not enough data yet.'; return; }

  const onAxis = backdropScale && backdrop ? backdrop.map((p) => ({ t: p.t, v: backdropScale(p.v) })) : null;
  const ticks = valueTicks(onAxis ? pts.concat(onAxis) : pts, zero);
  const f = makeFrame(width, height, domain || [pts[0].t, pts.at(-1).t], ticks);
  const svg = el(host, 'svg', { width, height, role: 'img' });
  if (onAxis?.length > 1) drawBackdrop(svg, f, onAxis, f.y);
  else if (backdrop?.length > 1) drawBackdrop(svg, f, backdrop, silhouette(f, backdrop));
  drawAxes(svg, f, ticks, xLabel);
  drawSeries(svg, f, pts, gap);
  if (domain) drawLatest(svg, f, pts);

  const show = createReadout(svg, f, pts, { partial: !!domain, format, xLabel, backdrop, backdropLabel });
  const move = (e) => {
    const t = f.timeAt(e.clientX - svg.getBoundingClientRect().left);
    show(t);
    onHover(t);
  };
  svg.addEventListener('pointerdown', move);
  svg.addEventListener('pointermove', move);
  if (hoverT != null && hoverT >= f.t0 && hoverT <= f.t1) show(hoverT);
}
