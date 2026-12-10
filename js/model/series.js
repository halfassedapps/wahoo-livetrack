// Turning ride records into graphable numbers. No DOM.
import { convert } from '../format.js';

// Where each record sits on the x axis: its time, or with `along` (route distance
// per record) how far down the route it is, keeping only forward progress.
export function xPositions(records, along) {
  if (!along) return records.map((r) => r.time);
  let reached = -1;
  return along.map((d) => {
    if (d == null || d <= reached) return null;
    reached = d;
    return d;
  });
}

// One field in display units: [{ time, x, v }].
export function samples(records, field, quantity, xs) {
  const out = [];
  records.forEach((r, i) => {
    if (r[field] != null) out.push({ time: r.time, x: xs[i], v: convert(quantity, r[field]) });
  });
  return out;
}

// Rolling average over `windowMs` of time, centred on each sample.
function rollingAverage(list, windowMs) {
  const half = windowMs / 2;
  let from = 0, to = 0, sum = 0;
  return list.map((s) => {
    while (to < list.length && list[to].time <= s.time + half) sum += list[to++].v;
    while (list[from].time < s.time - half) sum -= list[from++].v;
    return { ...s, v: sum / (to - from) };
  });
}

// Averaging twice at half the width weights nearby samples most, which avoids the
// straight ramps and flat tops of a single rolling average.
export const smooth = (list, windowMs) => rollingAverage(rollingAverage(list, windowMs / 2), windowMs / 2);

export const inRange = (x, [lo, hi]) => x != null && x >= lo && x <= hi;

export function stats(list) {
  let sum = 0, max = -Infinity;
  for (const { v } of list) { sum += v; if (v > max) max = v; }
  return list.length ? { average: sum / list.length, max, latest: list.at(-1).v } : { average: null, max: null, latest: null };
}

// The record with a position whose x is closest to `x`, or null.
export function nearestRecord(records, xs, x) {
  let best = null, gap = Infinity;
  records.forEach((r, i) => {
    if (xs[i] == null || r.lat == null || r.lon == null || Math.abs(xs[i] - x) >= gap) return;
    best = r;
    gap = Math.abs(xs[i] - x);
  });
  return best;
}

// First and last record times inside an x range, or null.
export function timeSpan(records, xs, range) {
  let first = null, last = null;
  records.forEach((r, i) => {
    if (!inRange(xs[i], range)) return;
    first ??= r.time;
    last = r.time;
  });
  return first == null ? null : [first, last];
}
