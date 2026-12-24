import { describe, expect, it, vi } from 'vitest';
import { emptyPlan } from '../src/model/plan';
import { addRoomFromInnerPolygon } from '../src/geometry/edit';
import { syncRooms } from '../src/geometry/rooms';
import { addOpening, makeOpening } from '../src/geometry/openings';
import { makeFurniture } from '../src/geometry/furniture';
import { getWall, openingStartFromA, runBounds, wallRun } from '../src/geometry/walls';
import { boxGaps, measure2d, measure3d } from '../src/geometry/measure';
import { applyGroupMove, clampGroupMove, groupStart } from '../src/geometry/group';
import { Store } from '../src/model/store';
import type { Plan } from '../src/model/types';

/** Kamar 400 × 300 (dalam), tembok 15 cm. Jendela & ventilasi di tembok bawah (y = 0). */
function room() {
  const plan = emptyPlan();
  addRoomFromInnerPolygon(plan, [
    { x: 0, y: 0 },
    { x: 400, y: 0 },
    { x: 400, y: 300 },
    { x: 0, y: 300 },
  ], 15, { name: 'Kamar' });
  syncRooms(plan);
  const bottom = plan.walls.find((w) => {
    const a = plan.nodes.find((n) => n.id === w.nodeA)!;
    const b = plan.nodes.find((n) => n.id === w.nodeB)!;
    return Math.abs(a.y - b.y) < 1 && a.y < 0;
  })!;
  const win = makeOpening('jendela', bottom.id, { offset: 100, width: 100 });
  const ven = makeOpening('ventilasi', bottom.id, { offset: 250, width: 60 });
  expect(addOpening(plan, win)).toBeNull();
  expect(addOpening(plan, ven)).toBeNull();
  const bed = makeFurniture('kasur', { x: 200, y: 150 });
  plan.furniture.push(bed);
  return { plan, win, ven, bed, wall: bottom };
}

describe('garis jarak', () => {
  it('celah mendatar antara dua kotak sejajar', () => {
    const g = boxGaps({ x0: 0, x1: 10, y0: 0, y1: 10 }, { x0: 30, x1: 40, y0: 5, y1: 20 });
    expect(g).toHaveLength(1);
    expect(g[0].len).toBe(20);
    expect(g[0].a).toEqual({ x: 10, y: 7.5 });
    expect(g[0].guides).toEqual([]);
  });

  it('kotak menyerong: dua celah + garis bantu', () => {
    const g = boxGaps({ x0: 0, x1: 10, y0: 0, y1: 10 }, { x0: 30, x1: 40, y0: 50, y1: 60 });
    expect(g.map((x) => x.len)).toEqual([20, 40]);
    expect(g.every((x) => x.guides.length === 1)).toBe(true);
  });

  it('kotak di dalam kotak: jarak ke keempat sisi', () => {
    const g = boxGaps({ x0: 10, x1: 30, y0: 20, y1: 40 }, { x0: 0, x1: 100, y0: 0, y1: 50 });
    expect(g.map((x) => x.len).sort((a, b) => a - b)).toEqual([10, 10, 20, 70]);
  });

  it('denah: jendela ke ventilasi di tembok yang sama = jarak tepi', () => {
    const { plan, win, ven } = room();
    const g = measure2d(plan, { kind: 'opening', id: win.id }, { kind: 'opening', id: ven.id });
    expect(g).toHaveLength(1);
    expect(g[0].len).toBeCloseTo(openingStartFromA(plan, ven) - openingStartFromA(plan, win) - 100);
  });

  it('3D: bukaan bertumpuk di tembok yang sama diukur di bidang tembok', () => {
    const { plan, win, wall } = room();
    const top = makeOpening('ventilasi', wall.id, { offset: 100, width: 100, sill: win.head + 10, head: win.head + 40 });
    expect(addOpening(plan, top)).toBeNull();
    const g = measure3d(plan, { kind: 'opening', id: win.id }, { kind: 'opening', id: top.id });
    expect(g).toHaveLength(1);
    expect(g[0].len).toBeCloseTo(10);
    expect(g[0].a.z).toBeCloseTo(win.head);
    expect(g[0].face).toBeDefined();
  });

  it('3D: perabot di bawah jendela → ada jarak tegak', () => {
    const { plan, win } = room();
    const desk = makeFurniture('meja', { x: 150, y: 40 });
    plan.furniture.push(desk);
    const g = measure3d(plan, { kind: 'opening', id: win.id }, { kind: 'furniture', id: desk.id });
    const vert = g.find((x) => Math.abs(x.a.x - x.b.x) < 1e-6 && Math.abs(x.a.y - x.b.y) < 1e-6)!;
    expect(vert.len).toBeCloseTo(win.sill - desk.height);
  });
});

describe('pilih banyak & geser bersama', () => {
  it('Shift+klik menambah/melepas; jenis lain mengganti pilihan', () => {
    const { plan, win, ven } = room();
    const st = new Store(plan, () => true);
    st.select({ kind: 'opening', id: win.id });
    expect(st.toggle({ kind: 'opening', id: ven.id })).toBe(true);
    expect(st.picked).toHaveLength(2);
    expect(st.isSelected({ kind: 'opening', id: ven.id })).toBe(true);
    st.toggle({ kind: 'opening', id: win.id });
    expect(st.selection).toEqual({ kind: 'opening', id: ven.id });
    expect(st.extra).toEqual([]);
    expect(st.toggle({ kind: 'room', id: plan.rooms[0].id })).toBe(false);
    expect(st.picked).toEqual([{ kind: 'room', id: plan.rooms[0].id }]);
  });

  it('hapus objek terpilih → dibuang dari pilihan', () => {
    const { plan, win, ven } = room();
    vi.stubGlobal('window', globalThis);
    const st = new Store(plan, () => true);
    st.select({ kind: 'opening', id: win.id });
    st.toggle({ kind: 'opening', id: ven.id });
    st.commit((p) => void (p.openings = p.openings.filter((o) => o.id !== win.id)));
    expect(st.picked).toEqual([{ kind: 'opening', id: ven.id }]);
  });

  it('jendela + ventilasi + kasur bergeser bersama, tertahan di ujung tembok', () => {
    const { plan, win, ven, bed } = room();
    const sels = [
      { kind: 'opening' as const, id: win.id },
      { kind: 'opening' as const, id: ven.id },
      { kind: 'furniture' as const, id: bed.id },
    ];
    const g = groupStart(plan, sels);
    const s0 = openingStartFromA(plan, win);
    const v0 = openingStartFromA(plan, ven);
    const p2 = JSON.parse(JSON.stringify(plan)) as Plan;
    expect(applyGroupMove(p2, g, { d: { x: 30, y: 0 }, dz: 20 })).toBeNull();
    const w2 = p2.openings.find((o) => o.id === win.id)!;
    const s2 = openingStartFromA(p2, w2);
    expect(Math.abs(s2 - s0)).toBe(30);
    expect(w2.sill).toBe(win.sill + 20);
    expect(Math.abs(openingStartFromA(p2, p2.openings.find((o) => o.id === ven.id)!) - v0)).toBe(30);
    expect(p2.furniture[0].x).toBe(bed.x + 30);
    // Terlalu jauh: berhenti tepat sebelum ventilasi melewati ujung bentang tembok.
    const { lo, hi } = runBounds(plan, wallRun(plan, getWall(plan, ven.wallId)!));
    const forward = Math.sign(openingStartFromA(p2, p2.openings.find((o) => o.id === ven.id)!) - v0);
    const m = clampGroupMove(plan, g, { d: { x: 0, y: 0 }, dz: 0 }, { d: { x: 500, y: 0 }, dz: 0 });
    const p3 = JSON.parse(JSON.stringify(plan)) as Plan;
    expect(applyGroupMove(p3, g, m)).toBeNull();
    const vs = openingStartFromA(p3, p3.openings.find((o) => o.id === ven.id)!);
    expect(forward > 0 ? hi - (vs + ven.width) : vs - lo).toBeLessThan(2);
    expect(forward > 0 ? hi - (vs + ven.width) : vs - lo).toBeGreaterThanOrEqual(0);
  });
});
