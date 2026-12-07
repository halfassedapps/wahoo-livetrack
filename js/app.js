// Entry point: connects the Wahoo data to the ride model and the screen.
import { $, show } from './dom.js';
import { connectFeed, fetchLiveTrack, fetchRoute, parseToken } from './data/wahoo.js';
import { setMetric } from './format.js';
import { prefs } from './prefs.js';
import { estimateFinish, Ride } from './model/ride.js';
import { buildRoute, matchRoute } from './model/route.js';
import { createRouteStore } from './model/route-store.js';
import { describeState } from './model/states.js';
import { createGraphs } from './ui/graphs.js';
import { createHeader } from './ui/header.js';
import { showLanding } from './ui/landing.js';
import { createRideMap } from './ui/map.js';
import { showFollow, wireMapControls } from './ui/map-controls.js';
import { createPanel } from './ui/panel.js';

const VERSION = '0.3.0';
const POLL_MS = 30000; // page re-fetch when the live feed is quiet

function startViewer(token) {
  show($('viewer'), true);

  const ride = new Ride();
  const header = createHeader();
  const graphs = createGraphs();
  const panel = createPanel({ onGraph: graphs.open });
  const map = createRideMap({ container: 'map', panel: $('stats'), onFollowChange: showFollow });
  const routes = createRouteStore({
    load: async (id, reverse) => buildRoute(await fetchRoute(token, id), reverse),
    onError: () => header.banner("Planned route couldn't be loaded.", 6000),
    onRetried: () => render(),
  });

  let config = null;
  let riderName = '';
  let state = 'loading';
  let disconnect = () => {};
  let lastFeedAt = 0;
  let needsFit = true;
  let assigned = null; // the route Wahoo currently names: { id, reverse } or null

  // Wahoo drops the route when a ride ends, so a finished ride falls back to
  // the last one this browser saw.
  async function syncRoute() {
    if (assigned) prefs.rememberRoute(token, assigned);
    const wanted = assigned || (describeState(state).over ? prefs.recallRoute(token) : null);
    await routes.select(wanted?.id ?? null, wanted?.reverse ?? false);
  }
  const assign = (id, reverse) => { assigned = id ? { id, reverse } : null; };

  // One snapshot of everything on screen, handed to each view.
  function snapshot() {
    const { records } = ride;
    const { route, key: routeKey } = routes;
    const summary = ride.summary();
    const match = route ? matchRoute(route, records) : null;
    const finishAt = match && describeState(state).underway ? estimateFinish(summary, route.total - match.current) : null;
    return { riderName, state, records, summary, route, routeKey, match, finishAt };
  }

  function render() {
    const view = snapshot();
    const track = view.records.filter((r) => r.lat != null && r.lon != null && !(r.lat === 0 && r.lon === 0)).map((r) => [r.lat, r.lon]);
    map.setTrack(track);
    map.setRoute(view.route ? view.route.coords : []);
    map.setRider(track[track.length - 1], state === 'in_progress');
    header.update(view);
    panel.update(view);
    graphs.update(view);
  }

  function connect() {
    disconnect();
    disconnect = connectFeed(config, {
      onData: ({ messages, state: next }) => {
        lastFeedAt = Date.now();
        ride.add(messages);
        const changed = next && next !== state;
        if (next) state = next;
        render();
        if (changed) syncRoute().then(render);
      },
      onNewWorkout: () => {
        lastFeedAt = Date.now();
        ride.clear();
        prefs.forgetRoute(token);
        needsFit = true;
        refresh().catch(() => {});
      },
      onRoute: async (id, reverse) => {
        assign(id, reverse);
        await syncRoute();
        render();
      },
    });
  }

  // Fit the map once on first load; after that it only moves when asked.
  function fitOnce() {
    if (!needsFit) return;
    needsFit = false;
    if (ride.records.length || routes.route) map.fitAll();
    else if (!Number.isNaN(config.lat)) map.setView([config.lat, config.lon], 15);
  }

  async function refresh() {
    const page = await fetchLiveTrack(token);
    riderName = page.riderName || riderName;
    if (!page.config) {
      state = 'expired';
      header.update(snapshot());
      header.banner('This LiveTrack link has expired or is invalid.');
      return;
    }
    const channelChanged = config && config.channel !== page.config.channel;
    config = page.config;
    if (prefs.units == null) chooseUnits(config.metric);
    ride.add(page.messages);
    state = config.state || 'none';
    if (channelChanged) connect();
    assign(config.routeId, config.reverse);
    await syncRoute();
    render();
    fitOnce();
  }

  function chooseUnits(metric) {
    setMetric(metric);
    $('units').value = metric ? 'metric' : 'imperial';
  }

  function tick() {
    header.updateAge(ride.records.at(-1)?.time, state);
    // A finished ride stays "Ended"; only one that never finished becomes "Expired".
    if (config?.expiresAt && Date.now() > config.expiresAt && !describeState(state).over) {
      state = 'expired';
      render();
    }
  }

  wireMapControls(map);
  chooseUnits(prefs.units === 'metric');
  $('units').onchange = (e) => {
    prefs.units = e.target.value;
    chooseUnits(e.target.value === 'metric');
    render();
  };

  refresh().then(() => {
    if (config) connect();
    setInterval(tick, 1000);
    // Once Wahoo says the page is no longer live there is nothing new to fetch.
    setInterval(() => {
      if (config?.live !== false && Date.now() - lastFeedAt > POLL_MS) refresh().catch(() => {});
    }, POLL_MS);
  }, (e) => header.banner(`Could not load this LiveTrack link (${e.message}).`));
}

const token = parseToken(new URLSearchParams(location.search).get('t') || '');
$('version').textContent = 'v' + VERSION;
if (token) startViewer(token); else showLanding(parseToken);
