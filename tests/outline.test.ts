import { describe, expect, it } from 'vitest';
import { emptyPlan } from '../src/model/plan';
import { addRoomFromInnerPolygon } from '../src/geometry/edit';
import { buildingOutline, fitLotToBuilding, outerBoundaryNodes } from '../src/geometry/outline';
import { polygonArea } from '../src/geometry/polygon';
import { buildSamplePlan } from '../src/model/sample';

const sq = (x0: number, y0: number, x1: number, y1: number) => [
  { x: x0, y: y0 },
  { x: x1, y: y0 },
  { x: x1, y: y1 },
  { x: x0, y: y1 },
];

describe('garis luar bangunan → kavling', () => {
  it('satu ruangan: muka luar tembok', () => {
    const plan = emptyPlan();
    addRoomFromInnerPolygon(plan, sq(0, 0, 400, 300), 10);
    const o = buildingOutline(plan)!;
    expect(o).toHaveLength(4);
    expect(polygonArea(o)).toBeCloseTo(420 * 320);
    expect(polygonArea(buildingOutline(plan, 100)!)).toBeCloseTo(620 * 520);
  });

  it('dua ruangan berbagi tembok + titik segaris (T) dibuang', () => {
    const plan = emptyPlan();
    addRoomFromInnerPolygon(plan, sq(0, 0, 400, 300), 10);
    addRoomFromInnerPolygon(plan, sq(410, 0, 700, 200), 10);
    expect(plan.rooms).toHaveLength(2);
    const ids = outerBoundaryNodes(plan)!;
    expect(ids.length).toBeGreaterThan(4);
    const o = buildingOutline(plan)!;
    // L: muka luar 0−10 .. 710, tinggi 320 kiri / 220 kanan
    expect(polygonArea(o)).toBeCloseTo(420 * 320 + 300 * 220, 0);
    expect(o).toHaveLength(6);
  });

  it('kavling = garis luar + margin', () => {
    const plan = emptyPlan();
    addRoomFromInnerPolygon(plan, sq(0, 0, 400, 300), 10);
    addRoomFromInnerPolygon(plan, sq(410, 0, 700, 300), 10);
    expect(fitLotToBuilding(plan, 50)).toBe(true);
    const lot = plan.lot.polygon.map(([x, y]) => ({ x, y }));
    expect(polygonArea(lot)).toBeCloseTo((710 + 10 + 100) * (320 + 100), 0);
  });

  it('denah lama Tanjungsari punya garis luar', () => {
    const plan = buildSamplePlan();
    const o = buildingOutline(plan);
    expect(o).not.toBeNull();
    // garis depan miring ketemu sisi yang hampir segaris: tidak boleh ada titik yang terlempar jauh
    expect(polygonArea(o!) / 1e4).toBeGreaterThan(90);
    expect(polygonArea(o!) / 1e4).toBeLessThan(100);
    for (const p of o!) {
      expect(p.x).toBeGreaterThan(-50);
      expect(p.x).toBeLessThan(1350);
      expect(p.y).toBeGreaterThan(-50);
      expect(p.y).toBeLessThan(820);
    }
  });
});
