// Tulis docs/contoh_denah.json dari "denah lama (perkiraan)" + contoh ruangan hasil ukur.
// Jalankan: npm run sample
import { writeFileSync } from 'node:fs';
import { buildSamplePlan } from '../src/model/sample';
import { exportJSON } from '../src/model/serialize';
import { emptyPlan } from '../src/model/plan';
import { addRoomFromInnerPolygon } from '../src/geometry/edit';
import { placeOpeningAt } from '../src/geometry/openings';
import { closureError, walkPoints, distributeClosure } from '../src/geometry/walk';
import { lerp } from '../src/geometry/vec';
import { wallEnds } from '../src/geometry/walls';
import { makeFurniture } from '../src/geometry/furniture';

const plan = buildSamplePlan();
writeFileSync(new URL('../docs/contoh_denah.json', import.meta.url), exportJSON(plan) + '\n', 'utf-8');
console.log(`docs/contoh_denah.json: ${plan.rooms.length} ruangan, ${plan.walls.length} tembok, ${plan.openings.length} bukaan`);

// Contoh kedua: Room 2 dari mode ukur keliling + 1 pintu + 3 jendela (untuk uji skrip Blender).

const p2 = emptyPlan();
const pts = walkPoints({ x: 160, y: 10 }, 90, [
  { length: 285, turn: 90 },
  { length: 270, turn: 90 },
  { length: 285, turn: 90 },
  { length: 270, turn: 90 },
]);
if (closureError(pts) > 0.01) throw new Error('penutupan gagal');
addRoomFromInnerPolygon(p2, distributeClosure(pts), 10, { name: 'Room 2 (kamar depan)', measured: true, measuredDiagonals: [392.6, 392.6] });
const kinds = ['pintu', 'jendela', 'jendela', 'jendela'] as const;
p2.walls.forEach((w, i) => {
  const [a, b] = wallEnds(p2, w);
  const r = placeOpeningAt(p2, w.id, lerp(a, b, 0.5), kinds[i]);
  if (r.error) throw new Error(r.error);
});
// Perabot: kasur queen menempel tembok utara, lemari menempel tembok selatan (sisi dalam x 160..430, y 10..295).
p2.furniture.push(
  makeFurniture('kasur', { x: 350, y: 195 }, { name: 'Kasur queen' }),
  makeFurniture('lemari', { x: 390, y: 40 }, { name: 'Lemari', width: 80, depth: 60, rotation: 180 }),
);
writeFileSync(new URL('../docs/contoh_room2.json', import.meta.url), exportJSON(p2) + '\n', 'utf-8');
console.log(`docs/contoh_room2.json: ${p2.rooms.length} ruangan, ${p2.openings.length} bukaan, ${p2.furniture.length} perabot`);
