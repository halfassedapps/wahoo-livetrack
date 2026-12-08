// Header logo: hover (mouse) or tap (touch) to see the full badge.
import { $, show } from '../dom.js';

export function wireLogo() {
  const button = $('logo-button');
  const popup = $('logo-popup');
  let pinned = false; // opened by a tap or click, so leaving doesn't close it

  const toggle = (open) => {
    show(popup, open);
    button.setAttribute('aria-expanded', String(open));
  };
  const pin = (on) => { pinned = on; toggle(on); };
  const hover = (open) => (e) => { if (e.pointerType === 'mouse' && !pinned) toggle(open); };

  button.addEventListener('pointerenter', hover(true));
  button.addEventListener('pointerleave', hover(false));
  button.addEventListener('click', () => pin(!pinned));
  document.addEventListener('pointerdown', (e) => { if (!button.contains(e.target)) pin(false); }, true);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') pin(false); });
}
