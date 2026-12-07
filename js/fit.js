// Minimal FIT decoder for Wahoo LiveTrack chunks.
// Each chunk is base64(gzip(FIT file)). We decode only what the viewer needs.

const FIT_EPOCH = 631065600; // 1989-12-31T00:00:00Z in unix seconds

const BASE = {
  0x00: { size: 1, read: (v, o) => v.getUint8(o), invalid: 0xff },
  0x01: { size: 1, read: (v, o) => v.getInt8(o), invalid: 0x7f },
  0x02: { size: 1, read: (v, o) => v.getUint8(o), invalid: 0xff },
  0x83: { size: 2, read: (v, o, le) => v.getInt16(o, le), invalid: 0x7fff },
  0x84: { size: 2, read: (v, o, le) => v.getUint16(o, le), invalid: 0xffff },
  0x85: { size: 4, read: (v, o, le) => v.getInt32(o, le), invalid: 0x7fffffff },
  0x86: { size: 4, read: (v, o, le) => v.getUint32(o, le), invalid: 0xffffffff },
  0x88: { size: 4, read: (v, o, le) => v.getFloat32(o, le), invalid: null },
  0x89: { size: 8, read: (v, o, le) => v.getFloat64(o, le), invalid: null },
  0x0a: { size: 1, read: (v, o) => v.getUint8(o), invalid: 0 },
  0x8b: { size: 2, read: (v, o, le) => v.getUint16(o, le), invalid: 0 },
  0x8c: { size: 4, read: (v, o, le) => v.getUint32(o, le), invalid: 0 },
  0x0d: { size: 1, read: (v, o) => v.getUint8(o), invalid: 0xff },
};

// Decode one FIT byte stream (may hold several concatenated FIT files).
// Returns [{num, f: {fieldNum: rawValue}}]
export function decodeFit(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out = [];
  let pos = 0;
  while (pos + 12 <= bytes.length) {
    const hdrSize = view.getUint8(pos);
    const dataSize = view.getUint32(pos + 4, true);
    const sig = String.fromCharCode(...bytes.subarray(pos + 8, pos + 12));
    if (sig !== '.FIT') break;
    const start = pos + hdrSize;
    const end = Math.min(start + dataSize, bytes.length);
    decodeRecords(view, bytes, start, end, out);
    pos = end + 2; // skip CRC
  }
  return out;
}

function decodeRecords(view, bytes, pos, end, out) {
  const defs = {};
  let lastTs = 0;
  while (pos < end) {
    const h = view.getUint8(pos++);
    if (h & 0x80) {
      // compressed timestamp header
      const def = defs[(h >> 5) & 0x03];
      const off = h & 0x1f;
      let ts = (lastTs & ~0x1f) + off;
      if (off < (lastTs & 0x1f)) ts += 0x20;
      lastTs = ts;
      if (!def) return; // corrupt
      const msg = readData(view, pos, def);
      pos += def.len;
      msg.f[253] = ts;
      out.push(msg);
    } else if (h & 0x40) {
      const local = h & 0x0f;
      const hasDev = h & 0x20;
      const le = view.getUint8(pos + 1) === 0;
      const num = view.getUint16(pos + 2, le);
      const n = view.getUint8(pos + 4);
      pos += 5;
      const fields = [];
      let len = 0;
      for (let i = 0; i < n; i++) {
        const f = { num: view.getUint8(pos), size: view.getUint8(pos + 1), type: view.getUint8(pos + 2) };
        fields.push(f);
        len += f.size;
        pos += 3;
      }
      if (hasDev) {
        const nd = view.getUint8(pos++);
        for (let i = 0; i < nd; i++) { len += view.getUint8(pos + 1); pos += 3; }
      }
      defs[local] = { num, le, fields, len };
    } else {
      const def = defs[h & 0x0f];
      if (!def) return; // corrupt
      const msg = readData(view, pos, def);
      pos += def.len;
      if (msg.f[253] != null) lastTs = msg.f[253];
      out.push(msg);
    }
  }
}

function readData(view, pos, def) {
  const f = {};
  for (const fd of def.fields) {
    const bt = BASE[fd.type];
    if (fd.type === 0x07) { // string, null terminated
      let raw = new Uint8Array(view.buffer, view.byteOffset + pos, fd.size);
      const end = raw.indexOf(0);
      if (end >= 0) raw = raw.subarray(0, end);
      if (raw.length) f[fd.num] = new TextDecoder().decode(raw);
    } else if (bt && fd.size === bt.size) {
      const v = bt.read(view, pos, def.le);
      if (v !== bt.invalid && !(Number.isNaN(v))) f[fd.num] = v;
    }
    pos += fd.size;
  }
  return { num: def.num, f };
}

const SEMI = 180 / 2 ** 31;
const ts = (v) => (v == null ? null : (v + FIT_EPOCH) * 1000);
const div = (v, d, o = 0) => (v == null ? null : v / d - o);

export function toRecord(f) {
  return {
    time: ts(f[253]),
    lat: f[0] != null ? f[0] * SEMI : null,
    lon: f[1] != null ? f[1] * SEMI : null,
    alt: div(f[78] ?? f[2], 5, 500),        // m
    hr: f[3] ?? null,
    cad: f[4] ?? null,
    dist: div(f[5], 100),                    // m
    speed: div(f[73] ?? f[6], 1000),         // m/s
    power: f[7] ?? null,
    temp: f[13] ?? null,                     // C
    grade: div(f[9], 100),                   // %
    gpsAcc: f[31] ?? null,                   // m
    battery: div(f[81], 2),                  // % (head unit, sent only now and then)
  };
}

export function toSession(f) {
  return {
    time: ts(f[253]),
    start: ts(f[2]),
    elapsed: div(f[7], 1000),                // s
    timer: div(f[8], 1000),                  // s (moving)
    dist: div(f[9], 100),
    avgSpeed: div(f[124] ?? f[14], 1000),
    maxSpeed: div(f[125] ?? f[15], 1000),
    avgHr: f[16] ?? null,
    maxHr: f[17] ?? null,
    avgCad: f[18] ?? null,
    avgPower: f[20] ?? null,
    maxPower: f[21] ?? null,
    ascent: f[22] ?? null,
    descent: f[23] ?? null,
    calories: f[11] ?? null,
  };
}

export const MSG = { SESSION: 18, LAP: 19, RECORD: 20, EVENT: 21, COURSE_POINT: 32 };

// base64(gzip/zlib FIT) -> messages. Mirrors Wahoo's own fallback of skipping 4 bytes.
export function decodeChunk(b64, inflate) {
  const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  let raw;
  try { raw = inflate(bin); } catch { try { raw = inflate(bin.subarray(4)); } catch { return []; } }
  try { return decodeFit(raw); } catch { return []; }
}
