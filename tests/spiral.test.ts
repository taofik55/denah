import { describe, expect, it } from 'vitest';
import { makeFurniture, furnitureParts } from '../src/geometry/furniture';
import { isSpiral, spiralLayout, stairInfo, stairVoid, stairVoidBox, stairWc } from '../src/geometry/stairs';
import { polygonArea, signedArea } from '../src/geometry/polygon';
import { emptyPlan } from '../src/model/plan';
import { exportPlan } from '../src/model/serialize';
import { paramVisible, FURNITURE } from '../src/model/furniture';

const spiral = (params: Record<string, number> = {}, extra = {}) =>
  makeFurniture('tangga', { x: 0, y: 0 }, { width: 180, depth: 180, height: 280, params: { bentuk: 3, ...params }, ...extra });
const ccw = (pts: [number, number][]) => signedArea(pts.map(([x, y]) => ({ x, y }))) > 0;

describe('tangga spiral', () => {
  it('tata letak: injakan juring searah jarum jam dari sisi kiri, total 360°', () => {
    const f = spiral();
    expect(isSpiral(f)).toBe(true);
    const S = spiralLayout(f);
    expect(S.R).toBe(90);
    expect(S.r).toBe(7);
    expect(S.total).toBe(16);
    expect(S.rise).toBeCloseTo(17.5);
    expect(S.treads[0].a0).toBeCloseTo(Math.PI);
    expect(S.treads[S.total - 1].a1).toBeCloseTo(-Math.PI);
    expect(S.treads[S.total - 1].z).toBeCloseTo(280);
    // Antrede di garis jalan, tanpa bordes.
    const info = stairInfo(f);
    expect(info.treads[0]).toBeCloseTo(S.rw * ((2 * Math.PI) / 16));
    expect(info.stepsBeforeLanding).toBeNull();
    expect(stairWc(spiral({ kolong: 2 }))).toBeNull();
  });

  it('potongan 3D: prisma cembung berlawanan jarum jam, cermin tetap benar', () => {
    for (const mirror of [false, true]) {
      const parts = furnitureParts(spiral({}, { mirror }));
      const prisms = parts.filter((p) => p.shape === 'prism');
      expect(prisms.length).toBeGreaterThanOrEqual(16 * 2);
      for (const p of prisms) {
        expect(ccw(p.pts!)).toBe(true);
        for (const [x, y] of p.pts!) expect(Math.hypot(x, y)).toBeLessThanOrEqual(90 + 1e-6);
      }
      // Tiang tengah silinder.
      expect(parts.some((p) => p.shape === 'cyl' && p.max[2] >= 280)).toBe(true);
    }
    // Cermin: injakan pertama pindah dari kiri ke kanan.
    const first = (m: boolean) => furnitureParts(spiral({ pegangan: 0 }, { mirror: m })).find((p) => p.shape === 'prism')!;
    expect((first(false).min[0] + first(false).max[0]) / 2).toBeLessThan(0);
    expect((first(true).min[0] + first(true).max[0]) / 2).toBeGreaterThan(0);
  });

  it('void: otomatis = juring, seluruh = lingkaran, atur sendiri = persegi', () => {
    const auto = stairVoid(spiral(), 12);
    expect(auto).toHaveLength(1);
    const full = stairVoid(spiral({ void: 1 }), 12);
    const aFull = polygonArea(full[0].outline);
    expect(aFull).toBeGreaterThan(Math.PI * 91 * 91 * 0.98);
    const aAuto = polygonArea(auto[0].outline);
    expect(aAuto).toBeLessThan(aFull);
    expect(aAuto).toBeGreaterThan(aFull * 0.4);
    // Potongan cembung menutup seluruh juring.
    const sum = auto[0].pieces.reduce((s, p) => s + polygonArea(p), 0);
    expect(sum).toBeCloseTo(aAuto, 0);
    for (const v of [...auto, ...full]) expect(signedArea(v.outline)).toBeGreaterThan(0);
    // Cermin: tetap berlawanan jarum jam.
    expect(signedArea(stairVoid(spiral({}, { mirror: true }), 12)[0].outline)).toBeGreaterThan(0);
    expect(stairVoid(spiral({ void: 3 }), 12)).toHaveLength(0);
    const box = stairVoidBox(spiral({ void: 2, voidW: 100, voidD: 80 }), 12)!;
    expect(box[1] - box[0]).toBe(100);
    expect(box[3] - box[2]).toBe(80);
  });

  it('panel menyembunyikan parameter L/U/kolong untuk spiral', () => {
    const f = spiral({ kolong: 2 });
    const shown = FURNITURE.tangga.params.filter((q) => paramVisible('tangga', f.params, q)).map((q) => q.key);
    expect(shown).toContain('putaran');
    expect(shown).not.toContain('lebarTangga');
    expect(shown).not.toContain('kolong');
    expect(shown).not.toContain('kloset');
    const l = makeFurniture('tangga', { x: 0, y: 0 }, { params: { kolong: 2 } });
    const shownL = FURNITURE.tangga.params.filter((q) => paramVisible('tangga', l.params, q)).map((q) => q.key);
    expect(shownL).toContain('kloset');
    expect(shownL).not.toContain('putaran');
  });

  it('ekspor membawa titik prisma dalam meter', () => {
    const plan = emptyPlan();
    plan.furniture.push(spiral());
    const out = exportPlan(plan) as { furniture: { derived: { parts: { shape: string; pts?: number[][] }[] } }[] };
    const pr = out.furniture[0].derived.parts.find((p) => p.shape === 'prism')!;
    expect(pr.pts!.length).toBeGreaterThanOrEqual(4);
    for (const [x, y] of pr.pts!) expect(Math.hypot(x, y)).toBeLessThanOrEqual(0.9 + 1e-4);
  });
});
