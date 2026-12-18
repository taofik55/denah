import { describe, expect, it } from 'vitest';
import { emptyPlan, sandboxPlan } from '../src/model/plan';
import { FURNITURE, FURNITURE_TYPE_LIST } from '../src/model/furniture';
import { exportJSON, exportPlan, importJSON, migrate } from '../src/model/serialize';
import { addRoomFromInnerPolygon } from '../src/geometry/edit';
import {
  furnitureBase,
  furnitureCorners,
  furnitureParts,
  makeFurniture,
  snapFurnitureToWalls,
  updateFurniture,
} from '../src/geometry/furniture';

describe('zona lantai', () => {
  it('bahan menentukan material 3D; tipis di lantai', () => {
    const plan = room();
    const z = makeFurniture('zona_lantai', { x: 150, y: 50 }, { params: { bahan: 0 } });
    expect(z.width).toBe(200);
    expect(z.depth).toBe(100);
    expect(furnitureParts(z)).toEqual([expect.objectContaining({ mat: 'rumput', min: [-100, -50, 0], max: [100, 50, 2] })]);
    expect(furnitureParts({ ...z, params: { bahan: 3 } })[0].mat).toBe('deck');
    // strip 1 m menempel tembok selatan (sisi belakang ke tembok)
    const sn = snapFurnitureToWalls(plan, z, { x: 150, y: 60 }, 20, true);
    expect(sn.rotation).toBe(180);
    expect(sn.p.y).toBeCloseTo(50);
  });
});

/** Ruangan dalam 300 × 400 (x 0..300, y 0..400), tembok 10 cm. */
function room() {
  const plan = sandboxPlan({ name: 'Uji', lot: null });
  addRoomFromInnerPolygon(
    plan,
    [
      { x: 0, y: 0 },
      { x: 300, y: 0 },
      { x: 300, y: 400 },
      { x: 0, y: 400 },
    ],
    10,
  );
  return plan;
}

describe('katalog & potongan perabot', () => {
  it.each(FURNITURE_TYPE_LIST)('%s: potongan berada di dalam tapak dan valid', (type) => {
    for (const mirror of [false, true]) {
      const f = makeFurniture(type, { x: 0, y: 0 }, { mirror });
      const parts = furnitureParts(f);
      expect(parts.length).toBeGreaterThan(0);
      for (const p of parts) {
        for (let i = 0; i < 3; i++) {
          expect(Number.isFinite(p.min[i]) && Number.isFinite(p.max[i])).toBe(true);
          expect(p.max[i]).toBeGreaterThan(p.min[i]);
        }
        // Boleh menonjol sedikit (pegangan, keran, TV) tapi tidak jauh dari tapak.
        expect(p.min[0]).toBeGreaterThanOrEqual(-f.width / 2 - 0.01);
        expect(p.max[0]).toBeLessThanOrEqual(f.width / 2 + 0.01);
        expect(p.min[1]).toBeGreaterThanOrEqual(-f.depth / 2 - 3.01);
        expect(p.max[1]).toBeLessThanOrEqual(f.depth / 2 + 0.01);
        expect(p.min[2]).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it('ukuran bisa diubah bebas dan potongan ikut', () => {
    const f = makeFurniture('lemari', { x: 0, y: 0 });
    const plan = emptyPlan();
    plan.furniture.push(f);
    expect(updateFurniture(plan, f.id, { width: 237, depth: 55, height: 240, params: { pintu: 5 } })).toBeNull();
    const parts = furnitureParts(f);
    expect(Math.min(...parts.map((p) => p.min[0]))).toBeCloseTo(-118.5, 5);
    expect(Math.max(...parts.map((p) => p.max[2]))).toBeCloseTo(240, 5);
    expect(updateFurniture(plan, f.id, { width: 0 })).toMatch(/minimal/);
    expect(updateFurniture(plan, f.id, { params: { pintu: 99 } })).toBeNull();
    expect(f.params.pintu).toBe(FURNITURE.lemari.params[0].max);
  });

  it('sofa L dicerminkan pindah sisi', () => {
    const a = furnitureParts(makeFurniture('sofa_l', { x: 0, y: 0 }));
    const b = furnitureParts(makeFurniture('sofa_l', { x: 0, y: 0 }, { mirror: true }));
    // Bagian paling depan (sisi L) ada di kiri, lalu di kanan setelah dicerminkan.
    const front = (ps: typeof a) => ps.filter((p) => p.min[1] < -50);
    expect(Math.max(...front(a).map((p) => p.max[0]))).toBeLessThan(0);
    expect(Math.min(...front(b).map((p) => p.min[0]))).toBeGreaterThan(0);
  });

  it('sudut tapak mengikuti rotasi', () => {
    const f = makeFurniture('kasur', { x: 100, y: 100 }, { width: 160, depth: 200, rotation: 90 });
    const c = furnitureCorners(f);
    const xs = c.map((p) => p.x);
    const ys = c.map((p) => p.y);
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(200, 6);
    expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(160, 6);
  });
});

describe('snap perabot ke tembok', () => {
  it('menempelkan sisi belakang ke muka tembok utara', () => {
    const plan = room();
    const f = makeFurniture('lemari', { x: 0, y: 0 }); // 120 × 60
    const s = snapFurnitureToWalls(plan, f, { x: 150, y: 360 }, 15);
    expect(s.wallIds).toHaveLength(1);
    expect(s.rotation).toBe(0);
    expect(s.p.y).toBeCloseTo(400 - 30, 6);
    expect(s.p.x).toBeCloseTo(150, 6);
  });

  it('memutar perabot miring supaya belakangnya ke tembok timur, lalu menempel di sudut', () => {
    const plan = room();
    const f = makeFurniture('kulkas', { x: 0, y: 0 }, { rotation: 20 }); // 60 × 65
    const s = snapFurnitureToWalls(plan, f, { x: 265, y: 360 }, 15);
    expect(s.rotation).toBe(270);
    expect(s.p.x).toBeCloseTo(300 - 32.5, 6);
    expect(s.p.y).toBeCloseTo(400 - 30, 6); // sudut timur laut
    expect(s.wallIds).toHaveLength(2);
  });

  it('perabot yang menembus tembok didorong keluar ke sisi titik tengahnya', () => {
    const plan = room();
    const f = makeFurniture('lemari', { x: 0, y: 0 }); // 120 × 60, rotasi 0: lebar sejajar x
    // Titik tengah 20 cm dari tembok barat: separuh lemari menembus tembok.
    const s = snapFurnitureToWalls(plan, f, { x: 20, y: 200 }, 0);
    expect(s.wallIds).toHaveLength(1);
    expect(s.rotation).toBe(0); // sudah sejajar → tidak diputar
    expect(s.p.x).toBeCloseTo(60, 6);
  });

  it('perabot baru (orient) diputar membelakangi tembok terdekat', () => {
    const plan = room();
    const f = makeFurniture('mesin_cuci', { x: 0, y: 0 }); // rotasi 0 = belakang ke utara
    const s = snapFurnitureToWalls(plan, f, { x: 150, y: 15 }, 15, true); // dekat tembok selatan
    expect(s.rotation).toBe(180);
    expect(s.p.y).toBeCloseTo(30, 6);
  });

  it('tidak menempel bila jauh dari tembok', () => {
    const plan = room();
    const f = makeFurniture('meja', { x: 0, y: 0 });
    const s = snapFurnitureToWalls(plan, f, { x: 150, y: 200 }, 15);
    expect(s.wallIds).toHaveLength(0);
    expect(s.p).toEqual({ x: 150, y: 200 });
  });
});

describe('perabot di ekspor / impor', () => {
  it('identik setelah ekspor → impor (sandbox tanpa kavling)', () => {
    const plan = room();
    plan.rooms[0].floorLevel = 15;
    plan.furniture.push(
      makeFurniture('sofa_l', { x: 120, y: 300 }, { mirror: true, rotation: 90, params: { dalamDuduk: 90, lengan: 12, tinggiDuduk: 44 } }),
      makeFurniture('lemari', { x: 50, y: 50 }, { elevation: 140, height: 70, depth: 35, notes: 'gantung' }),
      makeFurniture('closet_jongkok', { x: 200, y: 30 }),
    );
    expect(plan.lot.polygon).toEqual([]);
    const back = importJSON(exportJSON(plan));
    expect(back).toEqual(plan);
  });

  it('ekspor dalam meter + potongan turunan dengan dasar sesuai level lantai', () => {
    const plan = room();
    plan.rooms[0].floorLevel = 15;
    const f = makeFurniture('kasur', { x: 150, y: 200 }, { params: { sandaran: 110, bantal: 2 } });
    plan.furniture.push(f);
    expect(furnitureBase(plan, f)).toBe(15);
    const e = exportPlan(plan) as any;
    const q = e.furniture[0];
    expect(q.width).toBeCloseTo(1.6, 6);
    expect(q.params.sandaran).toBeCloseTo(1.1, 6); // parameter cm → m
    expect(q.params.bantal).toBe(2); // jumlah tidak dikonversi
    expect(q.derived.base).toBeCloseTo(0.15, 6);
    expect(q.derived.parts.length).toBeGreaterThan(3);
    expect(Math.max(...q.derived.parts.map((p: any) => p.max[2]))).toBeCloseTo(1.1, 6);
  });

  it('impor meter tidak memotong parameter cm', () => {
    const plan = migrate({
      schemaVersion: 2,
      unit: 'm',
      nodes: [],
      walls: [],
      rooms: [],
      openings: [],
      furniture: [{ id: 'f1', type: 'sofa_l', x: 1, y: 2, rotation: 0, width: 2.6, depth: 1.7, height: 0.8, elevation: 0, params: { dalamDuduk: 0.85 } }],
    });
    expect(plan.furniture[0].params.dalamDuduk).toBeCloseTo(85, 6);
    expect(plan.furniture[0].width).toBeCloseTo(260, 6);
  });

  it('migrasi v1 → v2 dan jenis tidak dikenal jadi kotak', () => {
    const v1 = migrate({ schemaVersion: 1, unit: 'cm', nodes: [], walls: [], rooms: [], openings: [] });
    expect(v1.schemaVersion).toBe(3);
    expect(v1.furniture).toEqual([]);
    const odd = migrate({ schemaVersion: 2, unit: 'cm', furniture: [{ id: 'x', type: 'piano', width: 150 }] });
    expect(odd.furniture[0].type).toBe('kotak');
    expect(odd.furniture[0].width).toBe(150);
  });
});
