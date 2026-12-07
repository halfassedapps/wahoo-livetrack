// The ride so far, and every figure derived from it.
import { MSG, toRecord, toSession } from '../data/fit.js';

const MOVING_MS = 0.5; // m/s
const ASCENT_STEP = 3; // m of hysteresis, to ignore barometer noise

export function computeAscent(records) {
  let up = 0, ref = null;
  for (const { alt } of records) {
    if (alt == null) continue;
    if (ref == null) ref = alt;
    else if (alt - ref >= ASCENT_STEP) { up += alt - ref; ref = alt; }
    else if (ref - alt >= ASCENT_STEP) ref = alt;
  }
  return records.length ? up : null;
}

// Seconds actually moving, judged by the odometer so it works with auto-pause off.
export function movingSeconds(records) {
  let s = 0;
  for (let i = 1; i < records.length; i++) {
    const a = records[i - 1], b = records[i];
    const dt = (b.time - a.time) / 1000;
    if (dt > 0 && a.dist != null && b.dist != null && (b.dist - a.dist) / dt >= MOVING_MS) s += dt;
  }
  return s;
}

function lastWith(records, key) {
  for (let i = records.length - 1; i >= 0; i--) if (records[i][key] != null) return records[i][key];
  return null;
}

export const hasData = (records, key) => records.some((r) => r[key] != null);

export class Ride {
  #byTime = new Map(); // FIT timestamp -> record (dedupes overlap between page and feed)
  #sorted = null;
  #session = null;

  add(messages) {
    for (const m of messages) {
      if (m.num === MSG.RECORD && m.f[253] != null) {
        this.#byTime.set(m.f[253], toRecord(m.f));
        this.#sorted = null;
      } else if (m.num === MSG.SESSION) {
        const s = toSession(m.f);
        if (!this.#session || (s.time || 0) >= (this.#session.time || 0)) this.#session = s;
      }
    }
  }

  clear() {
    this.#byTime.clear();
    this.#sorted = null;
    this.#session = null;
  }

  get records() {
    this.#sorted ??= [...this.#byTime.values()].sort((a, b) => a.time - b.time);
    return this.#sorted;
  }

  summary() {
    const records = this.records;
    const session = this.#session || {};
    const first = records[0];
    const last = records[records.length - 1] || {};
    const dist = session.dist || lastWith(records, 'dist');
    const elapsed = session.elapsed ?? (first ? (last.time - first.time) / 1000 : null);
    const moving = movingSeconds(records);
    return {
      dist,
      moving,
      time: session.timer ?? session.elapsed,
      stopped: elapsed == null ? null : Math.max(0, elapsed - moving),
      speed: last.speed,
      avgSpeed: session.avgSpeed || (dist && session.timer ? dist / session.timer : null),
      ascent: session.ascent ?? computeAscent(records),
      alt: lastWith(records, 'alt'),
      temp: lastWith(records, 'temp'),
      battery: lastWith(records, 'battery'),
      hr: last.hr,
      power: last.power,
      cad: last.cad,
      grade: last.grade,
      gpsAcc: last.gpsAcc,
    };
  }
}

// Arrival time from the distance left at the average moving speed so far, or null.
export function estimateFinish({ dist, moving, time }, distanceLeft, now = Date.now()) {
  if (!(dist > 800) || !(moving > 0)) return null;
  const speed = dist / (time && time < moving ? time : moving);
  return speed > 1 ? now + (distanceLeft / speed) * 1000 : null;
}
