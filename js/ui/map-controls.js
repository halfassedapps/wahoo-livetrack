// Follow, Zoom menu and Fit all.
import { $, h, show } from '../dom.js';
import { distanceUnit } from '../format.js';

const RADII = [5, 10, 20]; // in the viewer's distance unit

export function showFollow(on) {
  $('btn-follow').setAttribute('aria-pressed', String(on));
  $('btn-follow').textContent = 'Follow: ' + (on ? 'on' : 'off');
}

// Rider and radius views keep Follow as it was (it just keeps that zoom centered);
// the extent views turn it off so the next fix doesn't pan away from them.
function zoomOptions(map) {
  const extent = (fit) => () => { map.setFollow(false); fit(); };
  return [
    { id: 'rider', label: () => 'Rider', enabled: map.hasRider, run: map.zoomToRider },
    { id: 'ride', label: () => 'Ride so far', enabled: map.hasRider, run: extent(map.fitRide) },
    ...RADII.map((r) => ({
      id: 'r' + r,
      label: () => `${r} ${distanceUnit().label} radius`,
      enabled: map.hasRider,
      run: () => map.fitRadius(r * distanceUnit().metres),
    })),
    { id: 'route', label: () => 'Whole route', visible: map.hasRoute, run: extent(map.fitRoute) },
  ];
}

export function wireMapControls(map) {
  const menu = $('zoom-menu');
  const button = $('btn-zoom');
  const options = zoomOptions(map);
  const items = options.map((o) => h('button', { dataset: { zoom: o.id }, onclick: () => { toggle(false); o.run(); } }));
  menu.append(...items);

  function toggle(open) {
    if (open) {
      options.forEach((o, i) => {
        items[i].textContent = o.label();
        items[i].disabled = !!o.enabled && !o.enabled();
        show(items[i], !o.visible || o.visible());
      });
    }
    show(menu, open);
    button.setAttribute('aria-expanded', String(open));
  }

  button.onclick = () => toggle(menu.classList.contains('hidden'));
  document.addEventListener('pointerdown', (e) => { if (!e.target.closest('.zoom-wrap')) toggle(false); }, true);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') toggle(false); });
  $('btn-follow').onclick = map.toggleFollow;
  $('btn-fit').onclick = () => { map.setFollow(false); map.fitAll(); };
}
