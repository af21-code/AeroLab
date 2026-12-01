// Export obstacle masks for the validation scripts.
// Usage: node tools/export_masks.mjs <outDir> [scale]
// Writes one raw uint8 file per configuration of the road-to-GT3 build sequence
// plus an index.json with the grid placement.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildMask, BUILD_ORDER, PRESETS, ROAD_CAR } from '../src/geometry.js';

const out = process.argv[2] ?? 'validation/output/masks';
const scale = Number(process.argv[3] ?? 1);
const place = {
  width: Math.round(800 * scale), height: Math.round(300 * scale),
  x0: Math.round(150 * scale), length: Math.round(280 * scale), groundRows: 2,
};
mkdirSync(out, { recursive: true });

const steps = [{ name: 'road', config: { ...ROAD_CAR } }];
let cfg = { ...ROAD_CAR };
for (const key of BUILD_ORDER) {
  cfg = { ...cfg, [key]: true };
  steps.push({ name: `+${key}`, config: { ...cfg } });
}
steps.push({ name: 'sport', config: { ...PRESETS.sport } });

for (const [i, s] of steps.entries()) {
  writeFileSync(join(out, `${i}.bin`), buildMask(s.config, place));
}
writeFileSync(join(out, 'index.json'), JSON.stringify({ place, steps: steps.map((s) => s.name) }, null, 2));
console.log(`wrote ${steps.length} masks to ${out}`);
