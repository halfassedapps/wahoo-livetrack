// The info box: Stats and Info tabs.
import { $, h, show } from '../dom.js';
import { fmtDistance } from '../format.js';
import { hasData } from '../model/ride.js';
import { createCueList } from './cues.js';
import { INFO_TILES, STAT_TILES } from './tiles.js';

function buildTile(def, onGraph) {
  const value = h('b', { id: def.id, text: '—' });
  const node = h('div', { className: 'stat' }, [h('label', { text: def.label }), value]);
  if (def.graph) {
    node.dataset.metric = def.graph;
    node.setAttribute('role', 'button');
    node.tabIndex = 0;
    node.onclick = () => onGraph(def.graph);
    node.onkeydown = (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onGraph(def.graph); }
    };
  }
  return { def, node, value };
}

function updateRouteProgress({ route, match, records }) {
  show($('route-row'), !!route);
  if (!route) return;
  const done = match ? match.current : 0;
  const off = match && !match.onRoute && records.length ? ' · off route' : '';
  $('route-bar').style.width = `${((100 * done) / route.total).toFixed(1)}%`;
  $('route-text').textContent = `${fmtDistance(done)} of ${fmtDistance(route.total)} · ${fmtDistance(route.total - done)} to go${off}`;
}

export function createPanel({ onGraph }) {
  const cues = createCueList();
  const tiles = [['stat-grid', STAT_TILES], ['info-grid', INFO_TILES]].flatMap(([grid, defs]) => {
    const built = defs.map((def) => buildTile(def, onGraph));
    $(grid).append(...built.map((t) => t.node));
    return built;
  });
  const tabs = [...document.querySelectorAll('[data-tab]')];
  $('btn-graphs').onclick = () => onGraph();

  function setCollapsed(collapsed) {
    $('stats').classList.toggle('collapsed', collapsed);
    $('stats-toggle').setAttribute('aria-expanded', String(!collapsed));
  }

  function showTab(name) {
    for (const tab of tabs) {
      const selected = tab.dataset.tab === name;
      tab.setAttribute('aria-selected', String(selected));
      show($('tab-' + tab.dataset.tab), selected);
    }
    setCollapsed(false);
    cues.scrollToNext(); // can't scroll while hidden
  }

  for (const tab of tabs) tab.onclick = () => showTab(tab.dataset.tab);
  $('stats-toggle').onclick = () => setCollapsed(!$('stats').classList.contains('collapsed'));

  return {
    update(view) {
      for (const { def, node, value } of tiles) {
        value.textContent = def.value(view);
        if (def.routeOnly) show(node, !!view.route);
        if (def.graph) node.classList.toggle('graphable', hasData(view.records, def.graph));
      }
      $('btn-graphs').disabled = !tiles.some(({ def }) => def.graph && hasData(view.records, def.graph));
      updateRouteProgress(view);
      cues.update(view);
    },
  };
}
