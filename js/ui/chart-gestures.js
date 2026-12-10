// Pointer handling on a drawn chart: hovering or tapping reads a point, dragging
// across selects a range. Positions are pixels from the chart's left edge.
const DRAG_PX = 8;

export function wireGestures(svg, { onPress, onRead, onLeave, onDrag, onSelect, onReset }) {
  let start = null;
  let dragging = false;
  const px = (e) => e.clientX - svg.getBoundingClientRect().left;

  function finish() {
    start = null;
    dragging = false;
    onPress(false);
  }

  svg.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    start = px(e);
    svg.setPointerCapture(e.pointerId);
    onPress(true);
    onRead(start);
  });
  svg.addEventListener('pointermove', (e) => {
    const at = px(e);
    onRead(at);
    if (start == null) return;
    dragging ||= Math.abs(at - start) > DRAG_PX;
    if (dragging) onDrag(start, at);
  });
  svg.addEventListener('pointerup', (e) => {
    if (start == null) return;
    if (dragging) onSelect(start, px(e));
    finish();
  });
  svg.addEventListener('pointercancel', () => {
    if (start == null) return;
    onDrag(null);
    finish();
  });
  // A finger lifting keeps its reading; a mouse leaving goes back to the latest.
  svg.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse' && start == null) onLeave(); });
  svg.addEventListener('dblclick', onReset);
}
