// The life of one LiveTrack link: loading it, following the feed, polling when the
// feed is quiet, choosing the route, and expiring. It never touches the screen;
// changes are reported through `on`.
import { estimateFinish, Ride } from './model/ride.js';
import { buildRoute, matchRoute } from './model/route.js';
import { createRouteStore } from './model/route-store.js';
import { describeState } from './model/states.js';

const POLL_MS = 30000; // page re-fetch when the live feed is quiet
const TICK_MS = 1000;

// source: { fetchLiveTrack, fetchRoute, connectFeed }
// memory: { recallRoute, rememberRoute, forgetRoute }
// on: { change(), loaded(config), newRide(), problem(message, ms), tick(lastFixAt, state) }
export function createSession({ token, source, memory, on }) {
  const ride = new Ride();
  const routes = createRouteStore({
    load: async (id, reverse) => buildRoute(await source.fetchRoute(token, id), reverse),
    onError: () => on.problem("Planned route couldn't be loaded.", 6000),
    onRetried: () => on.change(),
  });

  let config = null;
  let riderName = '';
  let state = 'loading';
  let assigned = null; // the route Wahoo currently names: { id, reverse } or null
  let disconnect = () => {};
  let lastFeedAt = 0;

  const isOver = () => !!describeState(state).over;
  const assign = (id, reverse) => { assigned = id ? { id, reverse } : null; };

  // Wahoo drops the route when a ride ends, so a finished ride falls back to
  // the last one this browser saw.
  async function syncRoute() {
    if (assigned) memory.rememberRoute(token, assigned);
    const wanted = assigned || (isOver() ? memory.recallRoute(token) : null);
    await routes.select(wanted?.id ?? null, wanted?.reverse ?? false);
  }

  async function refresh() {
    const page = await source.fetchLiveTrack(token);
    riderName = page.riderName || riderName;
    if (!page.config) {
      state = 'expired';
      on.change();
      on.problem('This LiveTrack link has expired or is invalid.');
      return;
    }
    const channelChanged = config && config.channel !== page.config.channel;
    config = page.config;
    ride.add(page.messages);
    state = config.state || 'none';
    if (channelChanged) connect();
    assign(config.routeId, config.reverse);
    await syncRoute();
    on.loaded(config);
  }

  const feedHandlers = {
    onData({ messages, state: next }) {
      lastFeedAt = Date.now();
      ride.add(messages);
      const changed = next && next !== state;
      if (next) state = next;
      on.change();
      if (changed) syncRoute().then(on.change);
    },
    onNewWorkout() {
      lastFeedAt = Date.now();
      ride.clear();
      memory.forgetRoute(token);
      on.newRide();
      refresh().catch(() => {});
    },
    async onRoute(id, reverse) {
      assign(id, reverse);
      await syncRoute();
      on.change();
    },
  };

  function connect() {
    disconnect();
    disconnect = source.connectFeed(config, feedHandlers);
  }

  function poll() {
    // Once Wahoo says the page is no longer live there is nothing new to fetch.
    if (config?.live !== false && Date.now() - lastFeedAt > POLL_MS) refresh().catch(() => {});
  }

  function tick() {
    on.tick(ride.records.at(-1)?.time, state);
    // A finished ride stays "Ended"; only one that never finished becomes "Expired".
    if (config?.expiresAt && Date.now() > config.expiresAt && !isOver()) {
      state = 'expired';
      on.change();
    }
  }

  return {
    async start() {
      await refresh();
      if (config) connect();
      setInterval(tick, TICK_MS);
      setInterval(poll, POLL_MS);
    },

    // Everything a screen needs, computed from the current state.
    snapshot() {
      const { records } = ride;
      const { route, key: routeKey } = routes;
      const summary = ride.summary();
      const match = route ? matchRoute(route, records) : null;
      const underway = describeState(state).underway;
      const finishAt = match && underway ? estimateFinish(summary, route.total - match.current) : null;
      return { riderName, state, records, summary, route, routeKey, match, finishAt };
    },
  };
}
