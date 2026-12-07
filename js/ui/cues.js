// Scrolling turn list with the next turn highlighted.
import { $, h, show } from '../dom.js';
import { fmtDistance, isMetric } from '../format.js';

const PASSED_MARGIN = 20; // m beyond a turn before it counts as passed

function note(route) {
  if (!route) return 'No planned route on this ride.';
  if (route.reversed) return "Turn cues aren't shown for a reversed route.";
  return route.cues.length ? '' : 'This route has no turn cues.';
}

export function createCueList() {
  const list = $('cue-list');
  let drawn = null;

  function scrollToNext() {
    const item = list.querySelector('.next');
    if (item) list.scrollTop = item.offsetTop; // the list is the offset parent
  }

  function draw(cues, next) {
    list.replaceChildren(...cues.map((c, i) => h('li', { className: i < next ? 'passed' : i === next ? 'next' : '' }, [
      h('span', { className: 'cue-icon', text: c.icon }),
      h('span', { className: 'cue-text', text: c.text }),
      h('span', { className: 'cue-dist', text: fmtDistance(c.at) }),
    ])));
    scrollToNext();
  }

  return {
    scrollToNext,
    update({ route, routeKey, match }) {
      const cues = route ? route.cues : [];
      show($('cue-block'), cues.length > 0);
      $('cue-note').textContent = note(route);
      if (!cues.length) { drawn = null; return; }

      const here = match ? match.current : 0;
      let next = cues.findIndex((c) => c.at > here + PASSED_MARGIN);
      if (next < 0) next = cues.length;
      // Rebuild only when the next turn changes, so manual scrolling sticks.
      const key = `${routeKey}:${isMetric()}:${next}`;
      if (key !== drawn) { drawn = key; draw(cues, next); }
      const item = list.children[next];
      if (item) item.lastChild.textContent = 'in ' + fmtDistance(Math.max(0, cues[next].at - here));
    },
  };
}
