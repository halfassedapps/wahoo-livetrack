// The info box: Stats and Info tabs.
import { $, h, isPhone, show } from '../dom.js';
import { fmtDistance } from '../format.js';
import { hasData } from '../model/ride.js';
import { prefs } from '../prefs.js';
import { createCueList } from './cues.js';
import { makeDraggable } from './draggable.js';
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

export function createPanel({ drawers, onGraph }) {
  const cues = createCueList();
  const tiles = [['stat-grid', STAT_TILES], ['info-grid', INFO_TILES]].flatMap(([grid, defs]) => {
    const built = defs.map((def) => buildTile(def, onGraph));
    $(grid).append(...built.map((t) => t.node));
    return built;
  });
  const tabs = [...document.querySelectorAll('[data-tab]')];

  makeDraggable({ id: 'stats', panel: $('stats'), handle: $('stats').querySelector('.stats-head') });
  drawers.add({
    panel: $('stats'),
    tab: $('stats-tab'),
    button: $('stats-collapse'),
    open: !prefs.statsHidden,
    onChange(open) {
      // On phones the graph closes it in passing; only remember it on wide screens.
      if (!isPhone()) prefs.statsHidden = !open;
      if (open) cues.scrollToNext();
    },
  });

  function showTab(name) {
    for (const tab of tabs) {
      const selected = tab.dataset.tab === name;
      tab.setAttribute('aria-selected', String(selected));
      show($('tab-' + tab.dataset.tab), selected);
    }
    cues.scrollToNext(); // can't scroll while hidden
  }

  for (const tab of tabs) tab.onclick = () => showTab(tab.dataset.tab);

  return {
    update(view) {
      for (const { def, node, value } of tiles) {
        value.textContent = def.value(view);
        if (def.routeOnly) show(node, !!view.route);
        if (def.graph) node.classList.toggle('graphable', hasData(view.records, def.graph));
      }
      updateRouteProgress(view);
      cues.update(view);
    },
  };
}
