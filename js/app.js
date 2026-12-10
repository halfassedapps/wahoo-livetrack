// Entry point: builds the screen and connects it to a ride session.
import { $, show } from './dom.js';
import * as wahoo from './data/wahoo.js';
import { setMetric } from './format.js';
import { hasPosition, riderActivity } from './model/rider.js';
import { prefs } from './prefs.js';
import { createSession } from './session.js';
import { createDrawerGroup } from './ui/drawer.js';
import { createGraphs } from './ui/graphs.js';
import { createHeader } from './ui/header.js';
import { showLanding } from './ui/landing.js';
import { wireLogo } from './ui/logo.js';
import { createRideMap } from './ui/map.js';
import { showFollow, wireMapControls } from './ui/map-controls.js';
import { createPanel } from './ui/panel.js';

const VERSION = '0.9.1';

// All the on-screen components, updated together from one session snapshot.
function createScreen() {
  const header = createHeader();
  const drawers = createDrawerGroup();
  const graphs = createGraphs({
    drawers,
    onHighlight: (coords) => map.setHighlight(coords),
    onPoint: (latlng) => map.setPointer(latlng),
    onShow: (coords) => map.showStretch(coords),
  });
  const panel = createPanel({ drawers, onGraph: graphs.open });
  const map = createRideMap({ container: 'map', panel: $('stats'), coveredBottom: graphs.coveredHeight, onFollowChange: showFollow });
  wireMapControls(map);
  wireLogo();

  return {
    header,
    map,
    render(view) {
      const track = view.records.filter(hasPosition).map((r) => [r.lat, r.lon]);
      map.setTrack(track);
      map.setRoute(view.route ? view.route.coords : []);
      map.setRider(track.at(-1), riderActivity(view.state, view.records));
      header.update(view);
      panel.update(view);
      graphs.update(view);
    },
  };
}

function chooseUnits(metric) {
  setMetric(metric);
  $('units').value = metric ? 'metric' : 'imperial';
}

function startViewer(token) {
  show($('viewer'), true);
  prefs.startLayout(token);
  const screen = createScreen();
  let needsFit = true;
  const render = () => screen.render(session.snapshot());

  // Fit the map once per ride; after that it only moves when asked.
  function fitOnce(config) {
    if (!needsFit) return;
    needsFit = false;
    const { records, route } = session.snapshot();
    if (records.length || route) screen.map.fitAll();
    else if (!Number.isNaN(config.lat)) screen.map.setView([config.lat, config.lon], 15);
  }

  const session = createSession({
    token,
    source: wahoo,
    memory: prefs,
    on: {
      change: render,
      loaded(config) {
        if (prefs.units == null) chooseUnits(config.metric);
        render();
        fitOnce(config);
      },
      newRide: () => { needsFit = true; },
      problem: screen.header.banner,
      tick: screen.header.updateAge,
    },
  });

  chooseUnits(prefs.units === 'metric');
  $('units').onchange = (e) => {
    prefs.units = e.target.value;
    chooseUnits(e.target.value === 'metric');
    render();
  };

  session.start().catch((e) => screen.header.banner(`Could not load this LiveTrack link (${e.message}).`));
}

const token = wahoo.parseToken(new URLSearchParams(location.search).get('t') || '');
$('version').textContent = 'v' + VERSION;
if (token) startViewer(token); else showLanding(wahoo.parseToken);
