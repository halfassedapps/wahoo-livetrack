// Everything remembered between visits.
const UNITS = 'lt_units';
const LAYER = 'lt_layer';
const ROUTE = 'lt_route:';
const SMOOTH = 'lt_smooth';
const PANEL = 'lt_panel:';
const LAYOUT_RIDE = 'lt_layout_ride';
const STATS_HIDDEN = 'lt_stats_hidden';
const GRAPH_HIDDEN = 'lt_graph_hidden';
const GRAPH_HEIGHT = 'lt_graph_height';

export const prefs = {
  // Where the panels are belongs to one ride: a new link starts from the defaults.
  startLayout(token) {
    if (localStorage.getItem(LAYOUT_RIDE) === token) return;
    [PANEL + 'stats', PANEL + 'chart', STATS_HIDDEN, GRAPH_HIDDEN, GRAPH_HEIGHT].forEach((k) => localStorage.removeItem(k));
    localStorage.setItem(LAYOUT_RIDE, token);
  },
  // null until the viewer has chosen, so Wahoo's own setting can apply.
  get units() { return localStorage.getItem(UNITS); },
  set units(v) { localStorage.setItem(UNITS, v); },
  get layer() { return localStorage.getItem(LAYER); },
  set layer(v) { localStorage.setItem(LAYER, v); },
  get smoothPower() { return localStorage.getItem(SMOOTH) === '1'; },
  set smoothPower(on) { localStorage.setItem(SMOOTH, on ? '1' : '0'); },
  get statsHidden() { return localStorage.getItem(STATS_HIDDEN) === '1'; },
  set statsHidden(on) { localStorage.setItem(STATS_HIDDEN, on ? '1' : '0'); },
  get graphHidden() { return localStorage.getItem(GRAPH_HIDDEN) === '1'; },
  set graphHidden(on) { localStorage.setItem(GRAPH_HIDDEN, on ? '1' : '0'); },
  get graphHeight() { return Number(localStorage.getItem(GRAPH_HEIGHT)) || null; },
  set graphHeight(px) { localStorage.setItem(GRAPH_HEIGHT, px); },
  // Where a panel was dragged to: { x, y, width }, or null.
  panelSpot: (id) => JSON.parse(localStorage.getItem(PANEL + id)),
  setPanelSpot: (id, spot) => localStorage.setItem(PANEL + id, JSON.stringify(spot)),
  // The last route seen on a link: { id, reverse } or null.
  recallRoute: (token) => JSON.parse(localStorage.getItem(ROUTE + token)),
  rememberRoute: (token, route) => localStorage.setItem(ROUTE + token, JSON.stringify(route)),
  forgetRoute: (token) => localStorage.removeItem(ROUTE + token),
};
