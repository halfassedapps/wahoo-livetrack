// Holds the current route: loads it when it changes and retries after a failure.
const RETRY_MS = 60000;

export function createRouteStore({ load, onError, onRetried }) {
  let key = null;
  let route = null;

  async function select(id, reverse) {
    const wanted = id ? `${id}:${reverse}` : null;
    if (wanted === key) return;
    key = wanted;
    route = null;
    if (!id) return;
    try {
      const loaded = await load(id, reverse);
      if (key === wanted) route = loaded; // ignore a route that was replaced meanwhile
    } catch (e) {
      console.warn('Route load failed', e);
      onError(e);
      setTimeout(() => {
        if (key !== wanted) return;
        key = null;
        select(id, reverse).then(onRetried);
      }, RETRY_MS);
    }
  }

  return {
    select,
    get route() { return route; },
    get key() { return key; },
  };
}
