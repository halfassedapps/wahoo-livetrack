export const EARTH_RADIUS = 6371000;
export const RAD = Math.PI / 180;

// Metres between two [lat, lon] points (flat-earth, fine at ride scale).
export function metresBetween(a, b) {
  const x = (b[1] - a[1]) * RAD * Math.cos(((a[0] + b[0]) / 2) * RAD);
  const y = (b[0] - a[0]) * RAD;
  return Math.hypot(x, y) * EARTH_RADIUS;
}
