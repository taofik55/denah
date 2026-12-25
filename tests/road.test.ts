import { describe, expect, it } from 'vitest';
import { emptyPlan, rectLot, sampleLot } from '../src/model/plan';
import { alongOptions, defaultRoad, gradePct, roadGeom } from '../src/geometry/road';
import { exportPlan, importJSON, exportJSON } from '../src/model/serialize';

describe('jalan menurun', () => {
  it('di sisi barat kavling persegi, turun ke utara', () => {
    const plan = emptyPlan();
    plan.lot = rectLot(1000, 1500);
    plan.road = { side: 'barat', width: 600, gap: 50, slope: 3, downTo: 'utara', level: -20 };
    const g = roadGeom(plan)!;
    // sisi barat: x = 0, normal ke luar = −x
    expect(g.a.x).toBeCloseTo(0);
    expect(g.b.x).toBeCloseTo(0);
    expect(g.n.x).toBeCloseTo(-1);
    // di tengah sisi = level; ujung utara lebih rendah, selatan lebih tinggi
    expect(g.zAt(g.mid)).toBeCloseTo(-20);
    const north = g.a.y > g.b.y ? g.edgeZ[0] : g.edgeZ[1];
    const south = g.a.y > g.b.y ? g.edgeZ[1] : g.edgeZ[0];
    const drop = 750 * Math.tan((3 * Math.PI) / 180);
    expect(north).toBeCloseTo(-20 - drop);
    expect(south).toBeCloseTo(-20 + drop);
    // aspal mulai 50 cm di luar batas, lebar 600
    const xs = g.road.map((p) => p.x);
    expect(Math.max(...xs)).toBeCloseTo(-50);
    expect(Math.min(...xs)).toBeCloseTo(-650);
    expect(g.talud).not.toBeNull();
    expect(gradePct(3)).toBeCloseTo(5.24, 2);
    expect(alongOptions('barat')).toEqual(['utara', 'selatan']);
    expect(alongOptions('utara')).toEqual(['timur', 'barat']);
  });

  it('kavling miring rumah contoh: sisi barat yang miring dipakai, jalan sejajar garis depan', () => {
    const plan = emptyPlan();
    plan.lot = sampleLot();
    plan.road = defaultRoad();
    const g = roadGeom(plan)!;
    // garis depan x = y / 7,5 → arah sepanjang jalan condong sedikit ke timur
    expect(Math.abs(g.t.x / g.t.y)).toBeCloseTo(1 / 7.5, 3);
  });

  it('tanpa kavling memakai kotak sekitar rumah; tanpa rumah = tidak ada jalan', () => {
    const plan = emptyPlan();
    plan.lot = { polygon: [] };
    plan.road = defaultRoad();
    expect(roadGeom(plan)).toBeNull();
    plan.nodes.push({ id: 'a', x: 0, y: 0 }, { id: 'b', x: 400, y: 300 });
    const g = roadGeom(plan)!;
    expect(g.a.x).toBeCloseTo(-100);
  });

  it('ekspor (meter + permukaan turunan) dan impor kembali', () => {
    const plan = emptyPlan();
    plan.lot = rectLot(1000, 1500);
    plan.road = { side: 'selatan', width: 500, gap: 0, slope: 2, downTo: 'timur', level: -30 };
    const ex = exportPlan(plan) as { road: { width: number; level: number; slope: number; derived: { surface: number[][] } } };
    expect(ex.road.width).toBe(5);
    expect(ex.road.level).toBe(-0.3);
    expect(ex.road.slope).toBe(2);
    expect(ex.road.derived.surface).toHaveLength(4);
    const back = importJSON(exportJSON(plan));
    expect(back.road).toEqual(plan.road);
  });
});
