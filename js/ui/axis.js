// Round tick positions for the chart's axes, finer as the range narrows.
import { distanceUnit } from '../format.js';

const TIME_STEPS_S = [5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200, 14400];

function niceStep(raw) {
  const mag = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 5, 10].map((m) => m * mag).find((s) => s >= raw);
}

const multiples = (lo, hi, step) => {
  const out = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) out.push(+v.toFixed(6));
  return out;
};

// Values from a round number at or below `lo` to one at or above `hi`.
export function valueTicks(lo, hi, count) {
  const step = niceStep((hi - lo) / count);
  return multiples(Math.floor(lo / step) * step, Math.ceil(hi / step) * step, step);
}

// Clock times on round local minutes: [{ at, label }].
export function timeTicks(lo, hi, count) {
  const raw = (hi - lo) / count / 1000;
  const step = (TIME_STEPS_S.find((s) => s >= raw) || TIME_STEPS_S.at(-1)) * 1000;
  const offset = new Date(lo).getTimezoneOffset() * 60000;
  const format = { hour: 'numeric', minute: '2-digit', ...(step < 60000 && { second: '2-digit' }) };
  return multiples(lo - offset, hi - offset, step)
    .map((local) => ({ at: local + offset, label: new Date(local + offset).toLocaleTimeString([], format) }));
}

// Route distances (metres) on round miles or kilometres.
export function distanceTicks(lo, hi, count) {
  const { label, metres } = distanceUnit();
  const step = niceStep((hi - lo) / metres / count);
  const digits = Math.max(0, -Math.floor(Math.log10(step)));
  return multiples(lo / metres, hi / metres, step)
    .map((d) => ({ at: d * metres, label: `${d.toFixed(digits)} ${label}` }));
}
