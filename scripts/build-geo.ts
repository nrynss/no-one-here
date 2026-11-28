// Converts Natural Earth populated places into public/geo.bin. Run once: pnpm geo
// File: u32 row count, then rows (little endian): lat f32, lng f32, then city,
// region, country, each a u8 byte length followed by UTF-8 bytes.
import { readFileSync, writeFileSync } from 'node:fs';

interface Feature {
  properties: { name: string; adm1name: string | null; adm0name: string; latitude: number; longitude: number };
}

const src = new URL('./data/ne_10m_populated_places_simple.geojson', import.meta.url);
const out = new URL('../public/geo.bin', import.meta.url);
const { features } = JSON.parse(readFileSync(src, 'utf8')) as { features: Feature[] };

const enc = new TextEncoder();
const chunks: Uint8Array[] = [];
const head = new DataView(new ArrayBuffer(4));
head.setUint32(0, features.length, true);
chunks.push(new Uint8Array(head.buffer));

// shortcut: strings are cut at 255 bytes (u8 length); real place names are far shorter.
const str = (s: string | null): Uint8Array => {
  const b = enc.encode(s ?? '').slice(0, 255);
  return Uint8Array.from([b.length, ...b]);
};

for (const { properties: p } of features) {
  const ll = new DataView(new ArrayBuffer(8));
  ll.setFloat32(0, p.latitude, true);
  ll.setFloat32(4, p.longitude, true);
  chunks.push(new Uint8Array(ll.buffer), str(p.name), str(p.adm1name), str(p.adm0name));
}

writeFileSync(out, Buffer.concat(chunks));
console.log(`wrote ${features.length} places to public/geo.bin`);
