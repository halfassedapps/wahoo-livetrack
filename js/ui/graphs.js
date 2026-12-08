// The popup graph: pick any metrics and they are drawn together.
import { $, h, show } from '../dom.js';
import { convert, fmtClock, fmtDistance, fmtElevation, formatConverted } from '../format.js';
import { hasData } from '../model/ride.js';
import { drawChart } from './chart.js';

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

// Values are in display units. With `along` (route distance per record) x is
// distance, keeping only forward progress.
function buildSeries(records, field, along) {
  const { quantity, color, zero } = GRAPHS[field];
  const points = [];
  let sum = 0, count = 0, max = -Infinity, latest = null, reached = -1;
  records.forEach((r, i) => {
    if (r[field] == null) return;
    const v = convert(quantity, r[field]);
    sum += v;
    count++;
    latest = v;
    if (v > max) max = v;
    if (!along) points.push({ t: r.time, v });
    else if (along[i] != null && along[i] > reached) { points.push({ t: along[i], v }); reached = along[i]; }
  });
  return { key: field, color, zero, points, latest, average: count ? sum / count : null, max: count ? max : null };
}

const routeAxis = (route) => ({
  domain: [0, route.total],
  gap: 500,
  xLabel: fmtDistance,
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

function readingPlace(reading, alongRoute) {
  if (!reading) return 'Latest values. Drag across the graph to read any point.';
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

export function createGraphs() {
  let view = null;
  let isOpen = false;
  const selected = new Set();
  let hoverT = null;

  function renderChoices(records) {
    $('chart-choices').replaceChildren(...Object.entries(GRAPHS)
      .filter(([field]) => hasData(records, field))
      .map(([field, g]) => h('button', {
        attrs: { 'aria-pressed': String(selected.has(field)) },
        onclick: () => toggle(field),
      }, [swatch(g.color), g.label])));
  }

  function render() {
    if (!isOpen || !view) return;
    const { records, route, match } = view;
    renderChoices(records);

    const alongRoute = !!match && route.alt.some((a) => a != null);
    const series = Object.keys(GRAPHS)
      .filter((field) => selected.has(field) && hasData(records, field))
      .map((field) => buildSeries(records, field, alongRoute ? match.along : null));
    const showReading = (reading) => {
      hoverT = reading ? reading.t : null;
      $('chart-readings').replaceChildren(...series.map((s) => legendItem(s, reading)));
      $('chart-at').textContent = series.length ? readingPlace(reading, alongRoute) : '';
    };

    const held = hoverT;
    showReading(null);
    $('chart-note').textContent = chartNote(alongRoute, series.length);
    drawChart($('chart-host'), series, { hoverT: held, onRead: showReading, ...(alongRoute && routeAxis(route)) });
  }

  function setOpen(open) {
    isOpen = open;
    show($('chart-panel'), open);
    $('viewer').classList.toggle('chart-open', open);
  }

  function toggle(field) {
    if (!selected.delete(field)) selected.add(field);
    render();
  }

  // From a stat tile: a closed graph starts with just that one; an open one adds it.
  // Without a field (the "Show graphs" button) it starts with the first available.
  function open(wanted) {
    const field = wanted || (view && Object.keys(GRAPHS).find((f) => hasData(view.records, f)));
    if (!view || !field || !hasData(view.records, field)) return;
    if (!isOpen) { selected.clear(); hoverT = null; }
    selected.add(field);
    setOpen(true);
    render();
  }

  const close = () => setOpen(false);

  $('chart-close').onclick = close;
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
  window.addEventListener('resize', render);

  return {
    open,
    update(next) { view = next; render(); },
  };
}
