// Offline city lookup. The result is returned to the caller and never stored
// here. Only the static table is cached.
export interface Place {
  city: string;
  region: string;
  country: string;
}

interface Row extends Place {
  lat: number;
  lng: number;
}

export function parseGeo(buf: ArrayBuffer): Row[] {
  const view = new DataView(buf);
  const bytes = new Uint8Array(buf);
  const dec = new TextDecoder();
  const count = view.getUint32(0, true);
  const rows: Row[] = [];
  let o = 4;
  const str = (): string => {
    const n = bytes[o++]!;
    const s = dec.decode(bytes.subarray(o, o + n));
    o += n;
    return s;
  };
  for (let i = 0; i < count; i++) {
    const lat = view.getFloat32(o, true);
    const lng = view.getFloat32(o + 4, true);
    o += 8;
    const city = str();
    const region = str();
    const country = str();
    rows.push({ lat, lng, city, region, country });
  }
  return rows;
}

let table: Promise<Row[]> | undefined;

function load(): Promise<Row[]> {
  table ??= fetch('/geo.bin')
    .then((r) => {
      if (!r.ok) throw new Error(`geo.bin: HTTP ${r.status}`);
      return r.arrayBuffer();
    })
    .then(parseGeo)
    .catch((e: unknown) => {
      table = undefined; // allow a retry after a failed load
      throw e;
    });
  return table;
}

const round1 = (n: number): number => Math.round(n * 10) / 10;

export async function lookupCity(lat: number, lng: number): Promise<Place> {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) throw new RangeError('lat/lng must be finite');
  const la = round1(lat);
  const ln = round1(lng);
  const rows = await load();
  const k = Math.cos((la * Math.PI) / 180);
  let best: Row | undefined;
  let bestD = Infinity;
  for (const r of rows) {
    let dl = Math.abs(r.lng - ln);
    if (dl > 180) dl = 360 - dl;
    const d = (r.lat - la) ** 2 + (dl * k) ** 2;
    if (d < bestD) {
      bestD = d;
      best = r;
    }
  }
  if (!best) throw new Error('geo table is empty');
  return { city: best.city, region: best.region, country: best.country };
}
