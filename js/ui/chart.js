// Ride chart: any number of series over clock time (or route distance, with the
// route's elevation shaded behind). Each series is scaled to its own range; value
// labels appear only when there is a single series, so there is never a second axis.
// It draws only; readings under the pointer are handed back for the caller to show.
import { fmtClock } from '../format.js';

const NS = 'http://www.w3.org/2000/svg';
const GAP_MS = 30000; // break the line across pauses and dropouts
const MARGIN = { l: 44, r: 10, t: 8, b: 20 };
const GRID_LINES = 4;

function el(parent, tag, attrs, text) {
  const n = document.createElementNS(NS, tag);
  for (const k in attrs) n.setAttribute(k, attrs[k]);
  if (text != null) n.textContent = text;
  parent.appendChild(n);
  return n;
}

// Average into at most `n` buckets so long rides stay readable.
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

const extent = (points) => points.reduce(([lo, hi], p) => [Math.min(lo, p.v), Math.max(hi, p.v)], [Infinity, -Infinity]);

const nearest = (points, t) => points.reduce((best, p) => (Math.abs(p.t - t) < Math.abs(best.t - t) ? p : best), points[0]);

// Value range for one series: padded so a flat line isn't magnified into noise.
function valueTicks(points, zero) {
  let [lo, hi] = points.length ? extent(points) : [0, 100];
  if (zero) lo = Math.min(0, lo);
  if (hi - lo < 4) { hi += 2; if (!zero) lo -= 2; }
  return niceTicks(lo, hi, GRID_LINES);
}

// Horizontal geometry shared by every series.
function makeFrame(width, height, [t0, t1]) {
  const plotW = width - MARGIN.l - MARGIN.r;
  const plotH = height - MARGIN.t - MARGIN.b;
  const bottom = height - MARGIN.b;
  return {
    width, height, plotW, plotH, bottom, t0, t1,
    x: (t) => MARGIN.l + (plotW * (t - t0)) / (t1 - t0),
    timeAt: (px) => t0 + (t1 - t0) * Math.min(1, Math.max(0, (px - MARGIN.l) / plotW)),
  };
}

function valueScale(f, ticks) {
  const lo = ticks[0], hi = ticks[ticks.length - 1];
  return (v) => f.bottom - (f.plotH * (v - lo)) / (hi - lo);
}

// Heights for a backdrop whose own series isn't plotted.
function silhouette(f, backdrop) {
  const [low, high] = extent(backdrop);
  // At least 60 m of range so flat routes don't look mountainous.
  const range = Math.max(high - low, 60);
  return (v) => f.bottom - f.plotH * (0.05 + (0.8 * (v - low)) / range);
}

function drawBackdrop(svg, f, points, y) {
  const line = points.map((p) => `L${f.x(p.t).toFixed(1)} ${y(p.v).toFixed(1)}`).join('');
  const d = `M${f.x(points[0].t).toFixed(1)} ${f.bottom}${line}L${f.x(points.at(-1).t).toFixed(1)} ${f.bottom}Z`;
  el(svg, 'path', { d, class: 'backdrop' });
}

function drawGridLine(svg, f, y) {
  el(svg, 'line', { x1: MARGIN.l, x2: f.width - MARGIN.r, y1: y, y2: y, class: 'grid-line' });
}

// Labelled values for a lone series, otherwise plain rules.
function drawValueGrid(svg, f, lone) {
  if (!lone) {
    for (let i = 0; i <= GRID_LINES; i++) drawGridLine(svg, f, MARGIN.t + (f.plotH * i) / GRID_LINES);
    return;
  }
  for (const v of lone.ticks) {
    drawGridLine(svg, f, lone.y(v));
    el(svg, 'text', { x: MARGIN.l - 6, y: lone.y(v) + 3, 'text-anchor': 'end', class: 'y-label' }, v.toLocaleString());
  }
}

function drawTimeLabels(svg, f, xLabel) {
  for (const [share, anchor] of [[0, 'start'], [0.5, 'middle'], [1, 'end']]) {
    const t = f.t0 + (f.t1 - f.t0) * share;
    el(svg, 'text', { x: f.x(t), y: f.height - 5, 'text-anchor': anchor }, xLabel(t));
  }
}

function drawLine(svg, f, { points, y, color }, gap) {
  const widest = Math.max(gap, (3 * (f.t1 - f.t0)) / f.plotW);
  const d = points.map((p, i) => {
    const broken = i === 0 || p.t - points[i - 1].t > widest;
    return `${broken ? 'M' : 'L'}${f.x(p.t).toFixed(1)} ${y(p.v).toFixed(1)}`;
  }).join('');
  if (d) el(svg, 'path', { d, class: 'series', stroke: color });
}

const drawDot = (svg, f, series, point) =>
  el(svg, 'circle', { cx: f.x(point.t), cy: series.y(point.v), r: 4, class: 'dot', fill: series.color });

// Crosshair; returns a function giving each series' value at t.
function createReadout(svg, f, plotted, { partial, backdrop }) {
  const cross = el(svg, 'line', { y1: MARGIN.t, y2: f.bottom, class: 'cross', visibility: 'hidden' });
  const marks = el(svg, 'g', {});
  // When a series covers only part of the axis, far from it there is no value.
  const reach = (f.t1 - f.t0) * 0.02;
  const valueAt = (points, t) => {
    const p = points.length ? nearest(points, t) : null;
    return p && !(partial && Math.abs(p.t - t) > reach) ? p : null;
  };
  return (t) => {
    cross.setAttribute('x1', f.x(t));
    cross.setAttribute('x2', f.x(t));
    cross.setAttribute('visibility', 'visible');
    marks.textContent = '';
    const values = {};
    for (const series of plotted) {
      const p = valueAt(series.points, t);
      values[series.key] = p ? p.v : null;
      if (p) drawDot(marks, f, series, p);
    }
    return { t, values, backdrop: backdrop?.length ? nearest(backdrop, t).v : null };
  };
}

// Thin a series to about one point per 1.5 px of the width it actually covers.
function fitToWidth(points, width, domain) {
  const share = domain && points.length > 1 ? (points.at(-1).t - points[0].t) / (domain[1] - domain[0]) : 1;
  const plotW = width - MARGIN.l - MARGIN.r;
  return downsample(points, Math.max(2, Math.floor((plotW * share) / 1.5)));
}

function timeExtent(series) {
  const times = series.flatMap((s) => (s.points.length ? [s.points[0].t, s.points.at(-1).t] : []));
  const range = [Math.min(...times), Math.max(...times)];
  return times.length && range[1] > range[0] ? range : null;
}

// series: [{ key, color, zero, points: [{t, v}] sorted by t }]
// backdrop: { points, key, toAxis } is shaded context. If the series named `key` is
// plotted, the two share its scale (toAxis converts backdrop values to its units).
// t is a timestamp unless domain/xLabel say otherwise. onRead(reading | null).
export function drawChart(host, series, opts) {
  const { domain, gap = GAP_MS, xLabel = fmtClock, backdrop, hoverT, onRead } = opts;
  host.textContent = '';
  const width = host.clientWidth, height = host.clientHeight;
  const fitted = series.map((s) => ({ ...s, points: fitToWidth(s.points, width, domain) }));
  const span = domain || timeExtent(fitted);
  if (!span) { host.textContent = series.length ? 'Not enough data yet.' : 'Choose something to graph.'; return; }

  const f = makeFrame(width, height, span);
  const shared = backdrop && fitted.find((s) => s.key === backdrop.key);
  const onAxis = shared ? backdrop.points.map((p) => ({ t: p.t, v: backdrop.toAxis(p.v) })) : null;
  const plotted = fitted.map((s) => {
    const ticks = valueTicks(s === shared ? s.points.concat(onAxis) : s.points, s.zero);
    return { ...s, ticks, y: valueScale(f, ticks) };
  });

  const svg = el(host, 'svg', { width, height, role: 'img' });
  if (backdrop?.points.length > 1) {
    const sharedScale = shared && plotted.find((s) => s.key === backdrop.key).y;
    drawBackdrop(svg, f, onAxis || backdrop.points, sharedScale || silhouette(f, backdrop.points));
  }
  drawValueGrid(svg, f, plotted.length === 1 ? plotted[0] : null);
  drawTimeLabels(svg, f, xLabel);
  for (const s of plotted) drawLine(svg, f, s, gap);
  // "You are here", visible even before a line is long enough to see.
  if (domain) for (const s of plotted) if (s.points.length) drawDot(svg, f, s, s.points.at(-1));

  const read = createReadout(svg, f, plotted, { partial: !!domain, backdrop: backdrop?.points });
  const move = (e) => onRead(read(f.timeAt(e.clientX - svg.getBoundingClientRect().left)));
  svg.addEventListener('pointerdown', move);
  svg.addEventListener('pointermove', move);
  // A finger lifting keeps its reading; a mouse leaving goes back to the latest.
  svg.addEventListener('pointerleave', (e) => {
    if (e.pointerType !== 'mouse') return;
    svg.querySelector('.cross').setAttribute('visibility', 'hidden');
    svg.querySelector('g').textContent = '';
    onRead(null);
  });
  if (hoverT != null && hoverT >= f.t0 && hoverT <= f.t1) onRead(read(hoverT));
}
