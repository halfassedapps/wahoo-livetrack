// Panels that slide away to a tab on the nearest edge. On phones they share the
// bottom of the screen, so opening one closes the others.
import { isPhone } from '../dom.js';

export function createDrawerGroup() {
  const drawers = [];

  return {
    // button: collapses from inside the panel. onChange(open) runs after a change.
    add({ panel, tab, button, open = false, onChange = () => {} }) {
      const isOpen = () => !panel.classList.contains('docked');
      const apply = (next) => {
        panel.classList.toggle('docked', !next);
        tab.setAttribute('aria-expanded', String(next));
      };
      function set(next) {
        if (next === isOpen()) return;
        if (next && isPhone()) drawers.filter((d) => d !== drawer).forEach((d) => d.close());
        apply(next);
        onChange(next);
      }
      const drawer = { open: () => set(true), close: () => set(false), isOpen };

      apply(open);
      tab.onclick = () => set(!isOpen());
      button.onclick = () => set(false);
      drawers.push(drawer);
      return drawer;
    },
  };
}
