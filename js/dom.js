export const $ = (id) => document.getElementById(id);

export const isPhone = () => window.matchMedia('(max-width: 700px)').matches;

// Create an element; `text` is always set as text, never HTML (much of it is Wahoo data).
export function h(tag, props = {}, children = []) {
  const node = document.createElement(tag);
  const { text, dataset, attrs, ...rest } = props;
  Object.assign(node, rest);
  Object.assign(node.dataset, dataset);
  for (const [k, v] of Object.entries(attrs || {})) node.setAttribute(k, v);
  if (text != null) node.textContent = text;
  node.append(...children);
  return node;
}

export const show = (node, visible) => node.classList.toggle('hidden', !visible);
