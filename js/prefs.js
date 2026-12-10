// Everything remembered between visits.
const UNITS = 'lt_units';
const LAYER = 'lt_layer';
const ROUTE = 'lt_route:';
const SMOOTH = 'lt_smooth';
const STATS_HIDDEN = 'lt_stats_hidden';

export const prefs = {
  // null until the viewer has chosen, so Wahoo's own setting can apply.
  get units() { return localStorage.getItem(UNITS); },
  set units(v) { localStorage.setItem(UNITS, v); },
  get layer() { return localStorage.getItem(LAYER); },
  set layer(v) { localStorage.setItem(LAYER, v); },
  get smoothPower() { return localStorage.getItem(SMOOTH) === '1'; },
  set smoothPower(on) { localStorage.setItem(SMOOTH, on ? '1' : '0'); },
  get statsHidden() { return localStorage.getItem(STATS_HIDDEN) === '1'; },
  set statsHidden(on) { localStorage.setItem(STATS_HIDDEN, on ? '1' : '0'); },
  // The last route seen on a link: { id, reverse } or null.
  recallRoute: (token) => JSON.parse(localStorage.getItem(ROUTE + token)),
  rememberRoute: (token, route) => localStorage.setItem(ROUTE + token, JSON.stringify(route)),
  forgetRoute: (token) => localStorage.removeItem(ROUTE + token),
};
