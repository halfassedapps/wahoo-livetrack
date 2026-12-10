// The graph drawer: pick any metrics and they are drawn together.
import { $, h, show } from '../dom.js';
import { convert, fmtClock, fmtDistance, fmtDuration, fmtElevation, formatConverted } from '../format.js';
import { hasData } from '../model/ride.js';
import { hasPosition } from '../model/rider.js';
import { inRange, samples, smooth, stats, timeSpan, xPositions } from '../model/series.js';
import { prefs } from '../prefs.js';
import { distanceTicks } from './axis.js';
import { drawChart } from './chart.js';

// Smoothing spans this much of the graph's width, so it stays light when zoomed in.
const SMOOTH_PX = 8;
const MIN_SMOOTH_MS = 5000;
// Narrowest zoom: any closer and there is nothing to see.
const MIN_ZOOM = { time: 30000, distance: 150 };

// Keyed by record field. Colours follow the metric, whatever else is selected.
const GRAPHS = {
  speed: { label: 'Speed', quantity: 'speed', color: '#338ced', zero: true },
  alt: { label: 'Elevation', quantity: 'elevation', color: '#0aac23' },
  hr: { label: 'Heart rate', quantity: 'heartRate', color: '#eb6263' },
  power: { label: 'Power', quantity: 'power', color: '#d28e05', zero: true },
  cad: { label: 'Cadence', quantity: 'cadence', color: '#9887ef', zero: true },
  temp: { label: 'Temp', quantity: 'temperature', color: '#00a888' },
};

const swatch = (color) => h('i', { className: 'swatch', attrs: { style: `background:${color}` } });

// Milliseconds of riding covered by SMOOTH_PX of a graph `width` pixels wide.
function smoothingWindow(list, width) {
  const span = list.length ? list.at(-1).time - list[0].time : 0;
  return Math.max(MIN_SMOOTH_MS, (span * SMOOTH_PX) / width);
}

// A metric ready to draw. Average and max come from the raw samples inside the
// zoomed range, so smoothing never changes them.
function buildSeries(records, field, xs, { zoom, smoothWidth }) {
  const { quantity, color, zero } = GRAPHS[field];
  const raw = samples(records, field, quantity, xs);
  const visible = (list) => (zoom ? list.filter((p) => inRange(p.x, zoom)) : list);
  const shown = smoothWidth ? smooth(raw, smoothingWindow(visible(raw), smoothWidth)) : raw;
  const toPoints = (list) => list.filter((p) => p.x != null).map((p) => ({ t: p.x, v: p.v }));
  const { average, max } = stats(visible(raw));
  return {
    key: field,
    color,
    zero,
    points: toPoints(shown),
    // The scale comes from the unsmoothed line, so toggling doesn't move it.
    scale: toPoints(raw),
    latest: stats(visible(shown)).latest,
    average,
    max,
  };
}

const routeAxis = (route) => ({
  domain: [0, route.total],
  gap: 500,
  ticks: distanceTicks,
  backdrop: {
    points: route.cum.map((d, i) => ({ t: d, v: route.alt[i] })).filter((p) => p.v != null),
    key: 'alt',
    toAxis: (v) => convert('elevation', v),
  },
});

// One legend entry per series: the value under the pointer (or the latest) with
// average and max beneath. Its size doesn't change while reading, so nothing jumps.
function legendItem(series, reading) {
  const { label, quantity, color } = GRAPHS[series.key];
  const format = (v) => (v == null ? '—' : formatConverted(quantity, v));
  const value = reading ? reading.values[series.key] : series.latest;
  return h('div', { className: 'reading', dataset: { series: series.key } }, [
    h('label', {}, [swatch(color), label]),
    h('b', { text: format(value) }),
    h('span', { text: `avg ${format(series.average)} · max ${format(series.max)}` }),
  ]);
}

const fmtRange = ([lo, hi], alongRoute) => (alongRoute
  ? `${fmtDistance(lo)} – ${fmtDistance(hi)}`
  : `${fmtClock(lo)} – ${fmtClock(hi)} (${fmtDuration((hi - lo) / 1000)})`);

function readingPlace(reading, alongRoute, zoom) {
  if (!reading) {
    return zoom ? `Zoomed: ${fmtRange(zoom, alongRoute)}. Average and max are for this stretch.`
      : 'Hover or tap to read a point. Drag across to zoom in.';
  }
  const where = alongRoute ? fmtDistance(reading.t) : fmtClock(reading.t);
  const routeElevation = reading.backdrop == null ? '' : ` · route elevation ${fmtElevation(reading.backdrop)}`;
  return `At ${where}${routeElevation}`;
}

function chartNote(alongRoute, count) {
  const notes = [];
  if (alongRoute) notes.push('Shaded: planned route elevation.');
  if (count > 1) notes.push('Each line is scaled to its own range.');
  return notes.join(' ');
}

function widen([lo, hi], least) {
  const pad = Math.max(0, least - (hi - lo)) / 2;
  return [lo - pad, hi + pad];
}

// onHighlight(coords): the stretch of track being selected or zoomed ([] for none).
// onShow(coords, coveredPx): the viewer asked to see that stretch on the map.
export function createGraphs({ drawers, onHighlight, onShow }) {
  let view = null;
  const selected = new Set();
  let hoverT = null;
  let zoom = null; // x range, in ms or route metres
  let zoomAlongRoute = false;
  let stretch = []; // track coordinates of the selection
  // Redrawing under a pressed pointer would lose the drag, so updates wait.
  let pressed = false;
  let stale = false;

  const drawer = drawers.add({
    panel: $('chart-panel'),
    tab: $('graph-tab'),
    button: $('chart-collapse'),
    onChange(open) {
      pressed = false;
      if (!open || !view) return;
      // Opened from the tab with nothing chosen yet: start with the first metric.
      const first = Object.keys(GRAPHS).find((field) => hasData(view.records, field));
      if (!selected.size && first) selected.add(first);
      render();
    },
  });

  function renderChoices(records) {
    $('chart-choices').replaceChildren(...Object.entries(GRAPHS)
      .filter(([field]) => hasData(records, field))
      .map(([field, g]) => h('button', {
        attrs: { 'aria-pressed': String(selected.has(field)) },
        onclick: () => toggle(field),
      }, [swatch(g.color), g.label])));
  }

  function highlight(range, xs) {
    const span = range && timeSpan(view.records, xs, range);
    stretch = span
      ? view.records.filter((r) => hasPosition(r) && inRange(r.time, span)).map((r) => [r.lat, r.lon])
      : [];
    onHighlight(stretch);
  }

  function render() {
    if (!view) return;
    if (pressed) { stale = true; return; }
    stale = false;
    const { records, route, match } = view;
    renderChoices(records);

    const alongRoute = !!match && route.alt.some((a) => a != null);
    const xs = xPositions(records, alongRoute ? match.along : null);
    // A zoom range means nothing once the axis changes or its data is gone.
    if (zoom && (zoomAlongRoute !== alongRoute || !xs.some((x) => inRange(x, zoom)))) zoom = null;

    const series = Object.keys(GRAPHS)
      .filter((field) => selected.has(field) && hasData(records, field))
      .map((field) => buildSeries(records, field, xs, {
        zoom,
        smoothWidth: field === 'power' && prefs.smoothPower ? $('chart-host').clientWidth : 0,
      }));
    const showReading = (reading) => {
      hoverT = reading ? reading.t : null;
      $('chart-readings').replaceChildren(...series.map((s) => legendItem(s, reading)));
      $('chart-at').textContent = series.length ? readingPlace(reading, alongRoute, zoom) : '';
    };

    const held = hoverT;
    showReading(null);
    $('chart-note').textContent = chartNote(alongRoute, series.length);
    show($('smooth-label'), series.some((s) => s.key === 'power'));
    show($('chart-show'), !!zoom);
    show($('chart-reset'), !!zoom);
    highlight(zoom, xs);
    // Put away, only the highlighted stretch needs keeping up to date.
    if (!drawer.isOpen()) return;

    drawChart($('chart-host'), series, {
      ...(alongRoute && routeAxis(route)),
      zoom,
      hoverT: held,
      onRead: showReading,
      onPress(down) {
        pressed = down;
        // After the gesture's other handlers have run.
        if (!down) queueMicrotask(() => { if (stale) render(); });
      },
      onDrag: (range) => highlight(range || zoom, xs),
      onSelect(range) {
        zoom = widen(range, alongRoute ? MIN_ZOOM.distance : MIN_ZOOM.time);
        zoomAlongRoute = alongRoute;
        hoverT = null;
        stale = true;
      },
      onReset: resetZoom,
    });
  }

  function resetZoom() {
    zoom = null;
    hoverT = null;
    render();
  }

  function toggle(field) {
    if (!selected.delete(field)) selected.add(field);
    render();
  }

  // From a stat tile: a closed graph starts with just that one; an open one adds it.
  function open(field) {
    if (!view || !hasData(view.records, field)) return;
    if (!drawer.isOpen()) { selected.clear(); hoverT = null; }
    selected.add(field);
    if (drawer.isOpen()) render();
    else drawer.open(); // which draws it
  }

  $('chart-reset').onclick = resetZoom;
  $('chart-show').onclick = () => onShow(stretch, $('chart-panel').offsetHeight);
  $('smooth').checked = prefs.smoothPower;
  $('smooth').onchange = (e) => {
    prefs.smoothPower = e.target.checked;
    render();
  };
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') drawer.close(); });
  window.addEventListener('resize', render);

  return {
    open,
    update(next) { view = next; render(); },
  };
}
