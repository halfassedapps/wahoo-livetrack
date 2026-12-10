// Resize by grabbing a panel's border: only the top while docked, every side and
// corner once dragged loose.
import { h } from '../dom.js';

const MIN_HEIGHT = 90;
const MIN_WIDTH = 340;
const ROOM = 70; // always leave this much of the window above
const EDGE = 8;
// Compass points; a corner is two of them.
const HANDLES = ['n', 's', 'e', 'w', 'nw', 'ne', 'sw', 'se'];

const between = (v, lo, hi) => Math.round(Math.max(lo, Math.min(v, hi)));

// `content` is the element that takes up the extra height. move({ x, y, width })
// places a loose panel; onResize(height, done) follows each change.
export function makeResizable({ panel, content, move, onResize }) {
  const maxHeight = () => panel.offsetParent.clientHeight - (panel.offsetHeight - content.offsetHeight) - ROOM;
  const setHeight = (px) => {
    panel.style.setProperty('--content-height', `${between(px, MIN_HEIGHT, maxHeight())}px`);
  };

  function resize(edges, start, dx, dy) {
    const loose = panel.classList.contains('moved');
    // Width first: it changes how the text above the content wraps.
    if (loose && edges.includes('e')) move({ width: between(start.width + dx, MIN_WIDTH, panel.offsetParent.clientWidth - start.left - EDGE) });
    if (loose && edges.includes('w')) {
      const width = between(start.width - dx, MIN_WIDTH, start.left + start.width - EDGE);
      move({ x: start.left + start.width - width, width });
    }
    if (edges.includes('s')) setHeight(start.content + dy);
    if (edges.includes('n')) {
      setHeight(start.content - dy);
      if (loose) move({ y: start.bottom - panel.offsetHeight }); // the bottom stays put
    }
    onResize(content.offsetHeight, false);
  }

  function wire(edges) {
    const handle = h('div', { className: 'resize-edge', title: 'Drag to resize', dataset: { edge: edges } });
    let start = null;
    handle.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      const { offsetLeft: left, offsetTop: top, offsetWidth: width, offsetHeight } = panel;
      start = { px: e.clientX, py: e.clientY, left, width, bottom: top + offsetHeight, content: content.offsetHeight };
      handle.setPointerCapture(e.pointerId);
    });
    handle.addEventListener('pointermove', (e) => {
      if (start) resize(edges, start, e.clientX - start.px, e.clientY - start.py);
    });
    const drop = () => {
      if (start) onResize(content.offsetHeight, true);
      start = null;
    };
    handle.addEventListener('pointerup', drop);
    handle.addEventListener('pointercancel', drop);
    panel.append(handle);
  }

  HANDLES.forEach(wire);

  return {
    restore(height) { if (height) panel.style.setProperty('--content-height', `${height}px`); },
  };
}
