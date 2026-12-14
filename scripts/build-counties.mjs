// Builds the offline Texas county boundary layer from the us-atlas package (US Census, 1:10m).
// Output: src/data/tx-counties.json  →  [{ fips, name, bbox, polygons: [[[lon,lat],...] rings] }]
// Run: node scripts/build-counties.mjs
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { feature } from 'topojson-client';

const require = createRequire(import.meta.url);
const topo = JSON.parse(readFileSync(require.resolve('us-atlas/counties-10m.json'), 'utf8'));
const fc = feature(topo, topo.objects.counties);

const round = (n) => Math.round(n * 1e4) / 1e4;
const out = [];
for (const f of fc.features) {
  const fips = String(f.id).padStart(5, '0');
  if (!fips.startsWith('48')) continue; // Texas
  const g = f.geometry;
  const polys = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
  let minX = 180, minY = 90, maxX = -180, maxY = -90;
  const polygons = polys.map((rings) =>
    rings.map((ring) =>
      ring.map(([x, y]) => {
        minX = Math.min(minX, x); maxX = Math.max(maxX, x);
        minY = Math.min(minY, y); maxY = Math.max(maxY, y);
        return [round(x), round(y)];
      })
    )
  );
  out.push({ fips, name: f.properties.name, bbox: [round(minX), round(minY), round(maxX), round(maxY)], polygons });
}
out.sort((a, b) => a.name.localeCompare(b.name));
mkdirSync('src/data', { recursive: true });
writeFileSync('src/data/tx-counties.json', JSON.stringify(out));
console.log(`Wrote ${out.length} Texas counties`);
