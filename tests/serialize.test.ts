import { describe, expect, it } from 'vitest';
import { buildSamplePlan } from '../src/model/sample';
import { exportJSON, exportPlan, importJSON, migrate } from '../src/model/serialize';
import { roomNetArea } from '../src/geometry/rooms';
import { validateOpening } from '../src/geometry/openings';
import { addRoomFromInnerPolygon } from '../src/geometry/edit';
import { placeOpeningAt } from '../src/geometry/openings';
import { emptyPlan } from '../src/model/plan';
import { storeyPlan } from '../src/model/storeys';
import { stairVoids } from '../src/geometry/stairs';

describe('rumah contoh', () => {
  const plan = buildSamplePlan();
  const upper = storeyPlan(plan, 1);

  it('dua lantai, semua ruangan bernama', () => {
    expect(plan.storeys).toHaveLength(2);
    expect(plan.rooms).toHaveLength(8);
    expect(upper.rooms).toHaveLength(6);
    expect([...plan.rooms, ...upper.rooms].every((r) => !/^Ruang \d+$/.test(r.name))).toBe(true);
  });

  it('kamar tidur 1 = 287,5 × 337,5 cm (sisi dalam)', () => {
    const r = plan.rooms.find((x) => x.name === 'Kamar tidur 1')!;
    expect(roomNetArea(plan, r)).toBeCloseTo(287.5 * 337.5, 0);
  });

  it('semua bukaan valid di kedua lantai', () => {
    expect(plan.openings.length).toBeGreaterThan(10);
    expect(upper.openings.length).toBeGreaterThan(8);
    for (const p of [plan, upper]) for (const o of p.openings) expect(validateOpening(p, o)).toBeNull();
  });

  it('tangga spiral membuat lubang dak di lantai 2', () => {
    expect(stairVoids(plan).length).toBeGreaterThan(0);
  });
});

describe('ekspor → impor', () => {
  it('menghasilkan denah yang identik (data contoh)', () => {
    const plan = buildSamplePlan();
    const back = importJSON(exportJSON(plan));
    expect(back).toEqual(plan);
  });

  it('identik untuk ruangan hasil ukur + bukaan', () => {
    const plan = emptyPlan();
    addRoomFromInnerPolygon(
      plan,
      [
        { x: 160, y: 10 },
        { x: 430, y: 10 },
        { x: 430, y: 295 },
        { x: 160, y: 295 },
      ],
      10,
      { name: 'Room 2', measured: true, measuredDiagonals: [392.6, 392.5] },
    );
    const w = plan.walls[0];
    placeOpeningAt(plan, w.id, { x: 300, y: 0 }, 'jendela');
    const back = importJSON(exportJSON(plan));
    expect(back).toEqual(plan);
  });

  it('ekspor dalam meter dengan field turunan', () => {
    const plan = buildSamplePlan();
    const e = exportPlan(plan) as any;
    expect(e.unit).toBe('m');
    const r2 = e.rooms.find((r: any) => r.name === 'Kamar tidur 1');
    expect(r2.area).toBeCloseTo(2.875 * 3.375, 2);
    expect(r2.polygon[0][0]).toBeGreaterThan(6);
    expect(r2.polygon[0][0]).toBeLessThan(9);
    expect(e.walls[0].derived.pieces.length).toBeGreaterThan(0);
  });

  it('migrasi data versi lama (tanpa schemaVersion)', () => {
    const old = {
      unit: 'cm',
      nodes: [
        { id: 'a', x: 0, y: 0 },
        { id: 'b', x: 300, y: 0 },
        { id: 'c', x: 300, y: 200 },
        { id: 'd', x: 0, y: 200 },
      ],
      walls: [
        { id: 'w1', nodeA: 'a', nodeB: 'b', thickness: 10 },
        { id: 'w2', nodeA: 'b', nodeB: 'c', thickness: 10 },
        { id: 'w3', nodeA: 'c', nodeB: 'd', thickness: 10 },
        { id: 'w4', nodeA: 'd', nodeB: 'a', thickness: 10 },
      ],
      openings: [{ id: 'o1', wallId: 'w1', type: 'pintu', offset: 20, width: 80, sill: 0, head: 210, leaves: 1, swing: 'in' }],
    };
    const plan = migrate(old);
    expect(plan.schemaVersion).toBe(4);
    expect(plan.furniture).toEqual([]);
    expect(plan.walls.every((w) => w.kind === 'wall')).toBe(true);
    expect(plan.openings[0].swing).toEqual({ side: 'left', hinge: 'A' });
    expect(plan.rooms).toHaveLength(1);
    expect(plan.rooms[0].roof).toBe('dak');
  });

  it('migrasi v2 → v3: atap ruangan ikut jenisnya; atap & pintu geser ikut ekspor/impor', () => {
    const v2 = {
      schemaVersion: 2,
      unit: 'cm',
      nodes: [
        { id: 'a', x: 0, y: 0 },
        { id: 'b', x: 300, y: 0 },
        { id: 'c', x: 300, y: 300 },
        { id: 'd', x: 0, y: 300 },
      ],
      walls: [
        { id: 'w1', nodeA: 'a', nodeB: 'b', thickness: 10, kind: 'wall' },
        { id: 'w2', nodeA: 'b', nodeB: 'c', thickness: 10, kind: 'wall' },
        { id: 'w3', nodeA: 'c', nodeB: 'd', thickness: 10, kind: 'wall' },
        { id: 'w4', nodeA: 'd', nodeB: 'a', thickness: 10, kind: 'wall' },
      ],
      rooms: [{ id: 'r1', name: 'Taman', type: 'sumur_cahaya', nodeIds: ['a', 'b', 'c', 'd'] }],
      openings: [{ id: 'o1', wallId: 'w1', type: 'pintu_geser', offset: 20, width: 180, sill: 0, head: 220, leaves: 2 }],
      furniture: [],
    };
    const plan = migrate(v2);
    expect(plan.rooms[0].roof).toBe('terbuka');
    Object.assign(plan.walls[0], { kind: 'fence', fence: { style: 'kayu', plinth: 40 } });
    const exw = exportPlan(plan) as { walls: { kind: string; fence?: unknown }[] };
    expect(exw.walls[0]).toMatchObject({ kind: 'fence', fence: { style: 'kayu', plinth: 0.4 } });
    expect(importJSON(exportJSON(plan)).walls[0]).toMatchObject({ kind: 'fence', fence: { style: 'kayu', plinth: 40 } });
    Object.assign(plan.walls[0], { kind: 'wall', fence: undefined });
    plan.rooms[0].roof = 'kanopi';
    const back = importJSON(exportJSON(plan));
    expect(back.rooms[0].roof).toBe('kanopi');
    expect(back.openings[0].type).toBe('pintu_geser');
    back.openings[0] = { ...back.openings[0], type: 'lekukan', width: 11, sill: 0, head: 40, recess: { depth: 7, mode: 'menonjol' } };
    const ex = exportPlan(back) as { openings: { recess?: { depth: number } }[] };
    expect(ex.openings[0].recess).toEqual({ depth: 0.07, mode: 'menonjol' });
    expect(importJSON(exportJSON(back)).openings[0].recess).toEqual({ depth: 7, mode: 'menonjol' });
    back.openings[0] = { ...back.openings[0], type: 'pintu', width: 80, sill: 0, head: 240, recess: undefined, transom: { height: 30, kind: 'kaca' } };
    const ex2 = exportPlan(back) as { openings: { transom?: unknown }[] };
    expect(ex2.openings[0].transom).toEqual({ height: 0.3, kind: 'kaca' });
    expect(importJSON(exportJSON(back)).openings[0].transom).toEqual({ height: 30, kind: 'kaca' });
    expect(migrate({ ...v2, openings: [{ ...v2.openings[0], type: 'aneh' }] }).openings[0].type).toBe('pintu');
  });

  it('lantai, cat dinding dalam, dan cat luar ikut ekspor/impor (ubin dalam meter)', () => {
    const plan = emptyPlan();
    plan.lot = { polygon: [] };
    addRoomFromInnerPolygon(plan, [{ x: 0, y: 0 }, { x: 300, y: 0 }, { x: 300, y: 300 }, { x: 0, y: 300 }], 10);
    plan.rooms[0].floor = { material: 'granit', color: '#ccbbaa', tile: 60 };
    plan.rooms[0].wallColor = '#88aacc';
    plan.settings.exteriorColor = '#dd8844';
    const ex = exportPlan(plan) as { rooms: { floor: { tile: number } }[]; settings: { exteriorColor: string } };
    expect(ex.rooms[0].floor.tile).toBe(0.6);
    expect(ex.settings.exteriorColor).toBe('#dd8844');
    const back = importJSON(exportJSON(plan));
    expect(back.rooms[0].floor).toEqual({ material: 'granit', color: '#ccbbaa', tile: 60 });
    expect(back.rooms[0].wallColor).toBe('#88aacc');
    expect(back.settings.exteriorColor).toBe('#dd8844');
    // data rusak dibuang
    const bad = migrate({ ...JSON.parse(exportJSON(plan)), settings: { exteriorColor: 'merah' } });
    expect(bad.settings.exteriorColor).toBeUndefined();
  });

  it('menolak versi skema yang lebih baru', () => {
    expect(() => migrate({ schemaVersion: 99 })).toThrow(/versi 99/);
  });
});
