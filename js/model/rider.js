// What the rider is doing, for the map marker.
import { metresBetween } from './geo.js';

const REST_MS = 3 * 60 * 1000;
const REST_RADIUS = 30; // m, wider than GPS wobble

export const hasPosition = (r) => r.lat != null && r.lon != null && !(r.lat === 0 && r.lon === 0);

// True when every fix of the last 3 minutes is within a few metres of the latest.
// Judged on the ride's own timestamps, so a lost signal isn't mistaken for a stop.
export function isStationary(records) {
  const fixes = records.filter(hasPosition);
  const last = fixes.at(-1);
  if (!last) return false;
  for (let i = fixes.length - 2; i >= 0; i--) {
    if (metresBetween([fixes[i].lat, fixes[i].lon], [last.lat, last.lon]) > REST_RADIUS) return false;
    if (last.time - fixes[i].time >= REST_MS) return true;
  }
  return false;
}

// -> 'riding' | 'resting' | 'off'
export function riderActivity(state, records) {
  if (state === 'paused') return 'resting';
  if (state !== 'in_progress') return 'off';
  return isStationary(records) ? 'resting' : 'riding';
}
