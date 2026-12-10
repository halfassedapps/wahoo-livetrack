// Ride chart: any number of series over clock time (or route distance, with the
// route's elevation shaded behind). Each series is scaled to its own range; value
// labels appear only when there is a single series, so there is never a second axis.
// It draws only; readings and selected ranges are handed back to the caller.
import { timeTicks, valueTicks as roundTicks } from './axis.js';
import { wireGestures } from './chart-gestures.js';

const NS = 'http://www.w3.org/2000/svg';
const GAP_MS = 30000; // break the line across pauses and dropouts
const MARGIN = { l: 44, r: 10, t: 8, b: 20 };
const GRID_LINES = 4;
const TICK_SPACING = 90; // px between x labels
const CLIP_ID = 'chart-plot';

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

const extent = (points) => points.reduce(([lo, hi], p) => [Math.min(lo, p.v), Math.max(hi, p.v)], [Infinity, -Infinity]);

const nearest = (points, t) => points.reduce((best, p) => (Math.abs(p.t - t) < Math.abs(best.t - t) ? p : best), points[0]);

// Value range for one series: padded so a flat line isn't magnified into noise.
function valueTicks(points, zero) {
  let [lo, hi] = points.length ? extent(points) : [0, 100];
  if (zero) lo = Math.min(0, lo);
  if (hi - lo < 4) { hi += 2; if (!zero) lo -= 2; }
  return roundTicks(lo, hi, GRID_LINES);
}

// Horizontal geometry shared by every series.
function makeFrame(width, height, [t0, t1]) {
  const plotW = width - MARGIN.l - MARGIN.r;
  const plotH = height - MARGIN.t - MARGIN.b;
  const bottom = height - MARGIN.b;
  return {
    width, height, plotW, plotH, bottom, t0, t1,
    x: (t) => MARGIN.l + (plotW * (t - t0)) / (t1 - t0),
    clamp: (px) => Math.min(MARGIN.l + plotW, Math.max(MARGIN.l, px)),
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

function drawXLabels(svg, f, ticks) {
  for (const { at, label } of ticks(f.t0, f.t1, Math.max(2, Math.floor(f.plotW / TICK_SPACING)))) {
    const x = f.x(at);
    // Keep the outermost labels inside the drawing.
    const anchor = x < MARGIN.l + 30 ? 'start' : x > f.width - MARGIN.r - 30 ? 'end' : 'middle';
    el(svg, 'text', { x, y: f.height - 5, 'text-anchor': anchor }, label);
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
  const read = (t) => {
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
  read.clear = () => {
    cross.setAttribute('visibility', 'hidden');
    marks.textContent = '';
  };
  return read;
}

// The points inside a window, plus one each side so lines run to the edges.
function windowed(points, [lo, hi]) {
  const from = points.findIndex((p) => p.t >= lo);
  if (from < 0) return [];
  let to = from;
  while (to < points.length && points[to].t <= hi) to++;
  return points.slice(Math.max(0, from - 1), to + 1);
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

// series: [{ key, color, zero, points: [{t, v}] sorted by t, scale: points the y range fits }]
// backdrop: { points, key, toAxis } is shaded context. If the series named `key` is
// plotted, the two share its scale (toAxis converts backdrop values to its units).
// t is a timestamp unless domain/ticks say otherwise; zoom narrows the x range.
// onRead(reading | null); onDrag(range | null) while selecting, onSelect(range)
// when done; onPress(bool) while a pointer is down.
export function drawChart(host, series, opts) {
  const { domain, zoom, gap = GAP_MS, ticks = timeTicks, hoverT, onRead } = opts;
  host.textContent = '';
  const width = host.clientWidth, height = host.clientHeight;
  const clip = (points) => (zoom ? windowed(points, zoom) : points);
  const fit = (points) => fitToWidth(clip(points), width, zoom || domain);
  const fitted = series.map((s) => ({ ...s, points: fit(s.points), scale: fit(s.scale) }));
  const span = zoom || domain || timeExtent(fitted);
  if (!span) { host.textContent = series.length ? 'Not enough data yet.' : 'Choose something to graph.'; return; }

  const f = makeFrame(width, height, span);
  const backdrop = opts.backdrop && { ...opts.backdrop, points: clip(opts.backdrop.points) };
  const shared = backdrop && fitted.find((s) => s.key === backdrop.key);
  const onAxis = shared ? backdrop.points.map((p) => ({ t: p.t, v: backdrop.toAxis(p.v) })) : null;
  const plotted = fitted.map((s) => {
    const values = valueTicks(s === shared ? s.scale.concat(onAxis) : s.scale, s.zero);
    return { ...s, ticks: values, y: valueScale(f, values) };
  });

  const svg = el(host, 'svg', { width, height, role: 'img' });
  el(el(svg, 'clipPath', { id: CLIP_ID }), 'rect', { x: MARGIN.l, y: 0, width: f.plotW, height: f.bottom });
  const plot = () => el(svg, 'g', { 'clip-path': `url(#${CLIP_ID})` });
  if (backdrop?.points.length > 1) {
    const sharedScale = shared && plotted.find((s) => s.key === backdrop.key).y;
    drawBackdrop(plot(), f, onAxis || backdrop.points, sharedScale || silhouette(f, backdrop.points));
  }
  drawValueGrid(svg, f, plotted.length === 1 ? plotted[0] : null);
  drawXLabels(svg, f, ticks);
  const lines = plot();
  for (const s of plotted) drawLine(lines, f, s, gap);
  // "You are here", visible even before a line is long enough to see.
  if (domain) {
    for (const s of plotted) {
      const last = s.points.at(-1);
      if (last && last.t >= f.t0 && last.t <= f.t1) drawDot(svg, f, s, last);
    }
  }

  const selection = el(svg, 'rect', { y: MARGIN.t, height: f.plotH, width: 0, class: 'selection' });
  const read = createReadout(svg, f, plotted, { partial: !!domain, backdrop: backdrop?.points });
  const range = (a, b) => [f.timeAt(Math.min(a, b)), f.timeAt(Math.max(a, b))];
  wireGestures(svg, {
    onPress: opts.onPress,
    onRead: (px) => onRead(read(f.timeAt(px))),
    onLeave() {
      read.clear();
      onRead(null);
    },
    onDrag(from, to) {
      const [a, b] = from == null ? [0, 0] : [f.clamp(from), f.clamp(to)];
      selection.setAttribute('x', Math.min(a, b));
      selection.setAttribute('width', Math.abs(b - a));
      opts.onDrag(from == null ? null : range(from, to));
    },
    onSelect: (from, to) => opts.onSelect(range(from, to)),
    onReset: opts.onReset,
  });
  if (hoverT != null && hoverT >= f.t0 && hoverT <= f.t1) onRead(read(hoverT));
}
