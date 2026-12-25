// Tulis data uji skrip Blender (tools/fixtures/*.json) dari denah generik.
// Jalankan: npm run fixtures
import { writeFileSync } from 'node:fs';
import { exportJSON } from '../src/model/serialize';
import { emptyPlan } from '../src/model/plan';
import { addRoomFromInnerPolygon } from '../src/geometry/edit';
import { placeOpeningAt } from '../src/geometry/openings';
import { closureError, walkPoints, distributeClosure } from '../src/geometry/walk';
import { lerp } from '../src/geometry/vec';
import { addWall, createNode, findNodeNear, wallEnds, weld } from '../src/geometry/walls';
import { syncRooms } from '../src/geometry/rooms';
import { makeFurniture } from '../src/geometry/furniture';
import type { V } from '../src/geometry/vec';

const out = (name: string) => new URL(`../tools/fixtures/${name}`, import.meta.url);

// 1) Satu kamar dari mode ukur keliling + 1 pintu + 3 jendela + kasur & lemari.
const p1 = emptyPlan();
p1.meta.name = 'Kamar uji';
p1.lot = { polygon: [] };
const pts = walkPoints({ x: 160, y: 10 }, 90, [
  { length: 285, turn: 90 },
  { length: 270, turn: 90 },
  { length: 285, turn: 90 },
  { length: 270, turn: 90 },
]);
if (closureError(pts) > 0.01) throw new Error('penutupan gagal');
addRoomFromInnerPolygon(p1, distributeClosure(pts), 10, { name: 'Kamar', measured: true, measuredDiagonals: [392.6, 392.6] });
const kinds = ['pintu', 'jendela', 'jendela', 'jendela'] as const;
p1.walls.forEach((w, i) => {
  const [a, b] = wallEnds(p1, w);
  const r = placeOpeningAt(p1, w.id, lerp(a, b, 0.5), kinds[i]);
  if (r.error) throw new Error(r.error);
});
// Kasur menempel tembok utara, lemari menempel tembok selatan (sisi dalam x 160..430, y 10..295).
p1.furniture.push(
  makeFurniture('kasur', { x: 350, y: 195 }, { name: 'Kasur queen' }),
  makeFurniture('lemari', { x: 390, y: 40 }, { name: 'Lemari', width: 80, depth: 60, rotation: 180 }),
);
writeFileSync(out('kamar_uji.json'), exportJSON(p1) + '\n', 'utf-8');
console.log(`kamar_uji.json: ${p1.rooms.length} ruangan, ${p1.openings.length} bukaan, ${p1.furniture.length} perabot`);

// 2) Rumah generik 9 × 7 m: 4 ruangan dari tembok as (grid), pintu, jendela, perabot.
const p2 = emptyPlan();
p2.meta.name = 'Rumah uji';
const seg = (a: V, b: V) => {
  const na = findNodeNear(p2, a, 1) ?? createNode(p2, a);
  const nb = findNodeNear(p2, b, 1) ?? createNode(p2, b);
  addWall(p2, na.id, nb.id, { kind: 'wall', thickness: 10 });
};
const xs = [0, 450, 900];
const ys = [0, 350, 700];
for (const y of ys) for (let i = 0; i < xs.length - 1; i++) seg({ x: xs[i], y }, { x: xs[i + 1], y });
for (const x of xs) for (let i = 0; i < ys.length - 1; i++) seg({ x, y: ys[i] }, { x, y: ys[i + 1] });
weld(p2, 1);
syncRooms(p2);
const names = ['Ruang tamu', 'Dapur', 'Kamar 1', 'Kamar 2'];
p2.rooms.forEach((r, i) => (r.name = names[i] ?? r.name));
for (const [at, type] of [
  [{ x: 225, y: 0 }, 'pintu'],
  [{ x: 675, y: 0 }, 'jendela'],
  [{ x: 0, y: 525 }, 'jendela'],
  [{ x: 450, y: 175 }, 'pintu'],
  [{ x: 225, y: 350 }, 'pintu'],
] as const) {
  const w = p2.walls.find((q) => {
    const [a, b] = wallEnds(p2, q);
    const d = Math.abs((b.x - a.x) * (at.y - a.y) - (b.y - a.y) * (at.x - a.x)) / Math.hypot(b.x - a.x, b.y - a.y);
    const t = ((at.x - a.x) * (b.x - a.x) + (at.y - a.y) * (b.y - a.y)) / ((b.x - a.x) ** 2 + (b.y - a.y) ** 2);
    return d < 1 && t > 0 && t < 1;
  })!;
  const r = placeOpeningAt(p2, w.id, at, type);
  if (r.error) throw new Error(r.error);
}
p2.furniture.push(makeFurniture('sofa', { x: 200, y: 120 }), makeFurniture('kasur', { x: 225, y: 560 }), makeFurniture('kulkas', { x: 850, y: 300 }));
writeFileSync(out('rumah_uji.json'), exportJSON(p2) + '\n', 'utf-8');
console.log(`rumah_uji.json: ${p2.rooms.length} ruangan, ${p2.openings.length} bukaan, ${p2.furniture.length} perabot`);
