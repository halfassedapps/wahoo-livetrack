// Units and display formatting. All inputs are SI (metres, m/s, Celsius, seconds).
let metric = false;

export const setMetric = (on) => { metric = on; };
export const isMetric = () => metric;

// Each quantity converts and labels itself once; tiles and graphs share these.
const QUANTITIES = {
  speed: { digits: 1, metric: ['km/h', (v) => v * 3.6], imperial: ['mph', (v) => v * 2.236936] },
  elevation: { digits: 0, metric: ['m', (v) => v], imperial: ['ft', (v) => v * 3.28084] },
  temperature: { digits: 0, joiner: '', metric: ['°C', (v) => v], imperial: ['°F', (v) => (v * 9) / 5 + 32] },
  heartRate: { digits: 0, metric: ['bpm', (v) => v] },
  power: { digits: 0, metric: ['W', (v) => v] },
  cadence: { digits: 0, metric: ['rpm', (v) => v] },
};

const system = (q) => (metric ? q.metric : q.imperial || q.metric);

export const convert = (quantity, v) => system(QUANTITIES[quantity])[1](v);

// Format a value already in display units (as graph axes are).
export function formatConverted(quantity, v) {
  const q = QUANTITIES[quantity];
  const number = v.toLocaleString(undefined, { minimumFractionDigits: q.digits, maximumFractionDigits: q.digits });
  return `${number}${q.joiner ?? ' '}${system(q)[0]}`;
}

const NONE = '—';
const measure = (quantity) => (v) => (v == null ? NONE : formatConverted(quantity, convert(quantity, v)));

export const fmtSpeed = measure('speed');
export const fmtElevation = measure('elevation');
export const fmtTemperature = measure('temperature');
export const fmtHeartRate = measure('heartRate');
export const fmtPower = measure('power');
export const fmtCadence = measure('cadence');

export const distanceUnit = () => (metric ? { label: 'km', metres: 1000 } : { label: 'mi', metres: 1609.344 });

export function fmtDistance(m) {
  if (m == null) return NONE;
  const { label, metres } = distanceUnit();
  const d = m / metres;
  return `${d.toFixed(d < 10 ? 2 : 1)} ${label}`;
}

export function fmtDuration(seconds) {
  if (seconds == null) return NONE;
  const s = Math.round(seconds);
  const hours = Math.floor(s / 3600), min = Math.floor((s % 3600) / 60), sec = String(s % 60).padStart(2, '0');
  return hours ? `${hours}:${String(min).padStart(2, '0')}:${sec}` : `${min}:${sec}`;
}

export function fmtAgo(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  return `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m ago`;
}

export const fmtClock = (t) => (t == null ? NONE : new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }));
export const fmtPercent = (v, digits = 0) => (v == null ? NONE : `${v.toFixed(digits)}%`);
