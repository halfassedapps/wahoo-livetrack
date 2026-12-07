// Top bar (name, state, freshness, route name) and the error banner.
import { $, show } from '../dom.js';
import { fmtAgo, fmtClock } from '../format.js';
import { describeState } from '../model/states.js';

const STALE_MS = 90000;

export function createHeader() {
  let bannerTimer;
  return {
    update({ riderName, state, route }) {
      const { label, badge, over } = describeState(state);
      if (riderName) {
        $('rider-name').textContent = riderName;
        document.title = `${riderName} · LiveTrack`;
      }
      $('state-badge').textContent = label;
      $('state-badge').className = 'badge ' + (badge || '');
      const name = route && route.name;
      $('route-name').textContent = name ? `${$('rider-name').textContent} ${over ? 'followed' : 'is following'} a route: ${name}` : '';
      show($('route-name'), !!name);
      $('viewer').classList.toggle('has-route', !!name);
    },

    updateAge(lastFixAt, state) {
      const el = $('updated');
      if (!lastFixAt) { el.textContent = 'No data yet'; return; }
      const age = Date.now() - lastFixAt;
      el.textContent = describeState(state).over ? 'Finished ' + fmtClock(lastFixAt) : 'Last fix ' + fmtAgo(age);
      el.classList.toggle('stale', state === 'in_progress' && age > STALE_MS);
    },

    banner(text, ms) {
      const b = $('banner');
      b.textContent = text;
      show(b, true);
      clearTimeout(bannerTimer);
      if (ms) bannerTimer = setTimeout(() => show(b, false), ms);
    },
  };
}
