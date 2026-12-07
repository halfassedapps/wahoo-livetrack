// Everything remembered between visits.
const UNITS = 'lt_units';
const LAYER = 'lt_layer';

export const prefs = {
  // null until the viewer has chosen, so Wahoo's own setting can apply.
  get units() { return localStorage.getItem(UNITS); },
  set units(v) { localStorage.setItem(UNITS, v); },
  get layer() { return localStorage.getItem(LAYER); },
  set layer(v) { localStorage.setItem(LAYER, v); },
};
