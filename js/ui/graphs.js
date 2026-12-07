// The popup graph: which metrics can be plotted and how their series are built.
import { $, h, show } from '../dom.js';
import { convert, fmtDistance, fmtElevation, formatConverted } from '../format.js';
import { hasData } from '../model/ride.js';
import { drawChart } from './chart.js';

// Keyed by record field. `overRoute` plots along the route over its elevation.
const GRAPHS = {
  speed: { label: 'Speed', quantity: 'speed', zero: true, overRoute: true },
  alt: { label: 'Elevation', quantity: 'elevation', overRoute: true },
  hr: { label: 'Heart rate', quantity: 'heartRate', overRoute: true },
  power: { label: 'Power', quantity: 'power', zero: true, overRoute: true },
  cad: { label: 'Cadence', quantity: 'cadence', zero: true },
  temp: { label: 'Temp', quantity: 'temperature' },
};

// Values are in display units so the axis ticks come out round. With `along`
// (route distance per record) x is distance, keeping only forward progress.
function buildSeries(records, field, quantity, along) {
  const points = [];
  let sum = 0, count = 0, max = -Infinity, reached = -1;
  records.forEach((r, i) => {
    if (r[field] == null) return;
    const v = convert(quantity, r[field]);
    sum += v;
    count++;
    if (v > max) max = v;
    if (!along) points.push({ t: r.time, v });
    else if (along[i] != null && along[i] > reached) { points.push({ t: along[i], v }); reached = along[i]; }
  });
  return { points, average: count ? sum / count : null, max: count ? max : null };
}

// An elevation graph shares its axis with the profile, so ridden and planned
// heights compare directly; for other metrics the profile is only a silhouette.
const routeAxis = (route, quantity) => ({
  backdropScale: quantity === 'elevation' ? (v) => convert(quantity, v) : null,
  domain: [0, route.total],
  gap: 500,
  xLabel: fmtDistance,
  backdrop: route.cum.map((d, i) => ({ t: d, v: route.alt[i] })).filter((p) => p.v != null),
  backdropLabel: (v) => 'elev ' + fmtElevation(v),
});

export function createGraphs() {
  let view = null;
  let selected = null;
  let hoverT = null;

  function render() {
    if (!selected || !view) return;
    const { records, route, match } = view;
    $('chart-tabs').replaceChildren(...Object.entries(GRAPHS)
      .filter(([field]) => hasData(records, field))
      .map(([field, g]) => h('button', { text: g.label, attrs: { 'aria-pressed': String(field === selected) }, onclick: () => open(field) })));

    const graph = GRAPHS[selected];
    const alongRoute = graph.overRoute && match && route.alt.some((a) => a != null);
    const { points, average, max } = buildSeries(records, selected, graph.quantity, alongRoute ? match.along : null);
    const format = (v) => formatConverted(graph.quantity, v);
    $('chart-summary').textContent = average == null ? 'No data yet.' : `Average ${format(average)} · Max ${format(max)}`;
    $('chart-note').textContent = alongRoute ? `Shaded: planned route elevation. Line: ${graph.label.toLowerCase()} where ridden.` : '';
    drawChart($('chart-host'), points, {
      zero: graph.zero,
      format,
      hoverT,
      onHover: (t) => { hoverT = t; },
      ...(alongRoute && routeAxis(route, graph.quantity)),
    });
  }

  function setOpen(isOpen) {
    show($('chart-panel'), isOpen);
    $('viewer').classList.toggle('chart-open', isOpen);
  }

  function open(field) {
    if (!view || !hasData(view.records, field)) return;
    selected = field;
    hoverT = null;
    setOpen(true);
    render();
  }

  function close() {
    selected = null;
    setOpen(false);
  }

  $('chart-close').onclick = close;
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
  window.addEventListener('resize', render);

  return {
    open,
    update(next) { view = next; render(); },
  };
}
