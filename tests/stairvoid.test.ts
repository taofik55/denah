import { describe, expect, it } from 'vitest';
import { emptyPlan } from '../src/model/plan';
import { addRoomFromInnerPolygon } from '../src/geometry/edit';
import { syncRooms } from '../src/geometry/rooms';
import { addStorey, switchStorey } from '../src/model/storeys';
import { makeFurniture } from '../src/geometry/furniture';
import { rectUnionOutlines, stairVoid, stairVoids, voidHoles } from '../src/geometry/stairs';
import { clipConvex, polygonArea } from '../src/geometry/polygon';
import { exportPlan } from '../src/model/serialize';

const sq = (x0: number, y0: number, x1: number, y1: number) => [
  { x: x0, y: y0 },
  { x: x1, y: y0 },
  { x: x1, y: y1 },
  { x: x0, y: y1 },
];

describe('void tangga', () => {
  it('clipConvex: irisan persegi', () => {
    expect(polygonArea(clipConvex(sq(0, 0, 100, 100), sq(50, 50, 150, 150)))).toBeCloseTo(2500);
    expect(clipConvex(sq(0, 0, 100, 100), sq(200, 200, 300, 300))).toEqual([]);
  });

  it('lubang dipotong ke dalam poligon dan diciutkan', () => {
    const poly = sq(0, 0, 400, 400);
    const v = sq(-50, 100, 200, 300);
    const h = voidHoles(poly, [{ outline: v, pieces: [v] }], 0.5);
    expect(h).toHaveLength(1);
    expect(Math.min(...h[0].map((p) => p.x))).toBeGreaterThan(0);
    expect(polygonArea(h[0])).toBeGreaterThan(200 * 200 - 400);
    expect(polygonArea(h[0])).toBeLessThan(200 * 200);
  });

  it('ekspor: dak lantai 1 & lantai ruangan lantai 2 berlubang di atas tangga', () => {
    const plan = emptyPlan();
    plan.lot = { polygon: [] };
    addRoomFromInnerPolygon(plan, sq(0, 0, 600, 400), 10, { name: 'Bawah' });
    plan.furniture.push(makeFurniture('tangga', { x: 150, y: 200 }));
    expect(stairVoids(plan)).toHaveLength(1);
    // Tanpa lantai atas: dak tidak berlubang.
    let m = exportPlan(plan) as { rooms: { derived: Record<string, unknown> }[] };
    expect(m.rooms[0].derived.slabHoles).toBeUndefined();

    switchStorey(plan, addStorey(plan, { copyWalls: true }));
    syncRooms(plan);
    m = exportPlan(plan) as typeof m & { storeys: { rooms?: { derived: Record<string, unknown> }[] }[] };
    const slab = m.rooms[0].derived.slabHoles as number[][][];
    expect(slab).toHaveLength(1);
    const up = (m as unknown as { storeys: { rooms: { derived: Record<string, unknown> }[] }[] }).storeys[1].rooms[0];
    const floor = up.derived.floorHoles as number[][][];
    expect(floor).toHaveLength(1);
    expect(up.derived.slabHoles).toBeUndefined();
    // Void otomatis lebih kecil dari tapak tangga 240 × 340 cm.
    const a = polygonArea(floor[0].map(([x, y]) => ({ x, y })));
    expect(a).toBeGreaterThan(1);
    expect(a).toBeLessThan(2.4 * 3.4 * 0.6);
  });

  const area = (vs: ReturnType<typeof stairVoid>) => vs.reduce((s, v) => s + polygonArea(v.outline), 0);
  const stair = (params: Record<string, number>, extra = {}) => makeFurniture('tangga', { x: 0, y: 0 }, { height: 300, params: { bentuk: 1, ...params }, ...extra });

  it('mode void: otomatis < seluruh tangga (bentuk L, tanpa sudut kosong) < tapak; atur sendiri; tanpa', () => {
    const full = area(stairVoid(stair({ void: 1 }), 12));
    const auto = area(stairVoid(stair({ void: 0 }), 12));
    expect(full).toBeLessThan(240 * 340 - 100 * 100);
    expect(full).toBeCloseTo(90 * 250 + 240 * 90, 0);
    expect(auto).toBeLessThan(full);
    // Ruang kepala lebih kecil → void lebih kecil.
    expect(area(stairVoid(stair({ void: 0, ruangKepala: 120 }), 12))).toBeLessThan(auto);
    const custom = stairVoid(stair({ void: 2, voidW: 100, voidD: 150, voidX: 20, voidY: 10 }), 12);
    expect(custom).toHaveLength(1);
    expect(polygonArea(custom[0].outline)).toBeCloseTo(15000, 0);
    expect(Math.max(...custom[0].outline.map((p) => p.y))).toBeCloseTo(170 - 10);
    expect(stairVoid(stair({ void: 3 }), 12)).toEqual([]);
  });

  it('void bentuk L tetap satu garis luar; cermin membalik x', () => {
    const v = stairVoid(stair({ void: 1 }), 12);
    expect(v).toHaveLength(1);
    expect(v[0].outline).toHaveLength(6);
    const m = stairVoid(stair({ void: 1 }, { mirror: true }), 12);
    expect(Math.max(...m[0].outline.map((p) => p.x))).toBeCloseTo(120);
    expect(Math.min(...v[0].outline.map((p) => p.x))).toBeCloseTo(-120);
    expect(rectUnionOutlines([[0, 10, 0, 10], [10, 20, 0, 10]])[0]).toHaveLength(4);
  });
});
