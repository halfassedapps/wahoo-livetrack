import { $, show } from '../dom.js';

export function showLanding(parse) {
  show($('landing'), true);
  $('link-form').onsubmit = (e) => {
    e.preventDefault();
    const token = parse($('link-input').value);
    if (token) { location.search = '?t=' + encodeURIComponent(token); return; }
    $('landing-error').textContent = "That doesn't look like a LiveTrack link.";
    show($('landing-error'), true);
  };
}
