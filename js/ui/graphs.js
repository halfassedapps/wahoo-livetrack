// The graph drawer: pick any metrics and they are drawn together.
import { $, h, isPhone, show } from '../dom.js';
import { convert, fmtClock, fmtDistance, fmtDuration, fmtElevation, formatConverted } from '../format.js';
import { hasData } from '../model/ride.js';
import { hasPosition } from '../model/rider.js';
import { inRange, nearestRecord, samples, smooth, stats, timeSpan, xPositions } from '../model/series.js';
import { prefs } from '../prefs.js';
import { distanceTicks } from './axis.js';
import { drawChart } from './chart.js';
import { makeDraggable } from './draggable.js';
import { makeResizable } from './resizable.js';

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

const sizeOf = (node) => `${node.clientWidth}x${node.clientHeight}`;

// onHighlight(coords): the stretch of track being selected or zoomed ([] for none).
// onShow(coords): the viewer asked to see that stretch on the map.
// onPoint(latlng | null): where the rider was at the point being read.
export function createGraphs({ drawers, onHighlight, onPoint, onShow }) {
  let view = null;
  const selected = new Set();
  let hoverT = null;
  let zoom = null; // x range, in ms or route metres
  let zoomAlongRoute = false;
  let stretch = []; // track coordinates of the selection
  let chosen = false; // until then the graph shows a default metric
  let drawnSize = ''; // of the drawing area, at the last draw
  // Redrawing under a pressed pointer would lose the drag, so updates wait.
  let pressed = false;
  let stale = false;

  const panel = $('chart-panel');
  let drawer = null; // set below; the drag code asks about it while setting up
  // Height of the bottom of the map hidden by a docked graph.
  const coveredHeight = () => (drawer?.isOpen() && !panel.classList.contains('moved')
    ? panel.offsetParent.clientHeight - panel.offsetTop : 0);
  const updateCover = () => $('viewer').style.setProperty('--graph-cover', `${coveredHeight()}px`);

  const mover = makeDraggable({
    id: 'chart', panel, handle: panel.querySelector('.chart-head'), floatWidth: 900, onPlace: () => { updateCover(); },
  });
  const sizer = makeResizable({
    panel,
    content: $('chart-host'),
    move: mover.move,
    onResize(height, done) { if (done) prefs.graphHeight = height; },
  });
  sizer.restore(prefs.graphHeight);

  // Open by default where there's room for it beside the stats.
  drawer = drawers.add({
    panel,
    tab: $('graph-tab'),
    button: $('chart-collapse'),
    open: !isPhone() && !prefs.graphHidden,
    onChange(open) {
      pressed = false;
      // On phones the stats close it in passing; only remember it on wide screens.
      if (!isPhone()) prefs.graphHidden = !open;
      updateCover();
      if (!open) onPoint(null);
      else render();
    },
  });
  new ResizeObserver(updateCover).observe(panel);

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
    const first = Object.keys(GRAPHS).find((field) => hasData(records, field));
    if (drawer.isOpen() && !chosen && !selected.size && first) selected.add(first);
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
      const has = reading && Object.values(reading.values).some((v) => v != null);
      const at = has ? nearestRecord(records, xs, reading.t) : null;
      onPoint(at ? [at.lat, at.lon] : null);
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

    drawnSize = sizeOf($('chart-host'));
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
    chosen = true;
    if (!selected.delete(field)) selected.add(field);
    render();
  }

  // From a stat tile: a closed or untouched graph shows just that one; otherwise it's added.
  function open(field) {
    if (!view || !hasData(view.records, field)) return;
    if (!drawer.isOpen() || !chosen) { selected.clear(); hoverT = null; }
    chosen = true;
    selected.add(field);
    if (drawer.isOpen()) render();
    else drawer.open(); // which draws it
  }

  $('chart-reset').onclick = resetZoom;
  $('chart-show').onclick = () => onShow(stretch);
  $('smooth').checked = prefs.smoothPower;
  $('smooth').onchange = (e) => {
    prefs.smoothPower = e.target.checked;
    render();
  };
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') drawer.close(); });
  // Redraw to fit, however the size came to change: window, drag, edges or dock.
  new ResizeObserver(() => { if (sizeOf($('chart-host')) !== drawnSize) render(); }).observe($('chart-host'));

  return {
    open,
    coveredHeight,
    update(next) { view = next; render(); },
  };
}
