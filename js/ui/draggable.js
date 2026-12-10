// Lets an open panel be moved by its header on wide screens. Where it was left is
// remembered; double-click the header to put it back.
import { isPhone } from '../dom.js';
import { prefs } from '../prefs.js';

const DRAG_PX = 4;
const EDGE = 8;

const within = (v, max) => Math.min(Math.max(v, EDGE), Math.max(EDGE, max));

// floatWidth narrows a full-width panel once it is dragged loose; onPlace() runs
// whenever the panel has been put somewhere.
export function makeDraggable({ id, panel, handle, floatWidth = Infinity, onPlace = () => {} }) {
  let spot = prefs.panelSpot(id); // { x, y, width } wanted by the viewer, or null when docked
  let drag = null;

  // Applied clamped to the window; `spot` is kept, so a bigger window can go back to it.
  function place() {
    const floating = !!spot && !isPhone();
    panel.classList.toggle('moved', floating);
    if (!floating) {
      Object.assign(panel.style, { left: '', top: '', right: '', bottom: '', width: '' });
      onPlace();
      return;
    }
    const area = panel.offsetParent;
    if (!area) return; // not on screen yet
    panel.style.width = `${Math.min(spot.width, area.clientWidth - 2 * EDGE)}px`;
    Object.assign(panel.style, { right: 'auto', bottom: 'auto' });
    panel.style.left = `${within(spot.x, area.clientWidth - panel.offsetWidth - EDGE)}px`;
    panel.style.top = `${within(spot.y, area.clientHeight - panel.offsetHeight - EDGE)}px`;
    onPlace();
  }

  handle.addEventListener('pointerdown', (e) => {
    if (isPhone() || e.button !== 0 || e.target.closest('button, input, label, select, a')) return;
    const width = Math.min(panel.offsetWidth, floatWidth);
    // A panel that narrows stays under the pointer at the same relative spot.
    const x = e.clientX - ((e.clientX - panel.offsetLeft) * width) / panel.offsetWidth;
    drag = { px: e.clientX, py: e.clientY, x, y: panel.offsetTop, width, moving: false };
    handle.setPointerCapture(e.pointerId);
  });
  handle.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const dx = e.clientX - drag.px, dy = e.clientY - drag.py;
    drag.moving ||= Math.hypot(dx, dy) > DRAG_PX;
    if (!drag.moving) return;
    spot = { x: drag.x + dx, y: drag.y + dy, width: drag.width };
    place();
  });
  const drop = () => {
    if (drag?.moving) {
      // Keep what's on screen, not a point beyond the edge.
      spot = { ...spot, x: panel.offsetLeft, y: panel.offsetTop };
      prefs.setPanelSpot(id, spot);
    }
    drag = null;
  };
  handle.addEventListener('pointerup', drop);
  handle.addEventListener('pointercancel', drop);
  // On the header, not the grip: a captured pointer reports its clicks there.
  handle.addEventListener('dblclick', (e) => {
    if (e.target.closest('button, input, label, select, a')) return;
    spot = null;
    prefs.setPanelSpot(id, null);
    place();
  });

  // The panel last touched goes on top of the other.
  panel.addEventListener('pointerdown', () => {
    document.querySelectorAll('.front').forEach((p) => p.classList.remove('front'));
    panel.classList.add('front');
  }, true);

  window.addEventListener('resize', place);
  // Content growing can push it off screen.
  new ResizeObserver(() => { if (!drag) place(); }).observe(panel);
  place();

  return {
    // Changes any of { x, y, width } of a loose panel.
    move(next) {
      if (!spot) return;
      spot = { ...spot, ...next };
      prefs.setPanelSpot(id, spot);
      place();
    },
  };
}
