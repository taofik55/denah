import { describe, expect, it } from 'vitest';
import { Lands, applyLand, landArea, landFromPlan, landSize } from '../src/model/lands';
import type { KV } from '../src/model/projects';
import { emptyPlan, rectLot, sandboxPlan } from '../src/model/plan';
import { defaultRoad } from '../src/geometry/road';

const memKV = (): KV => {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) };
};

describe('tanah tersimpan', () => {
  const planWithLot = () => {
    const p = sandboxPlan({ name: 'A', lot: { width: 1000, depth: 1500 } });
    p.lot.polygon[2] = [1000, 1600]; // tidak persegi
    p.road = defaultRoad();
    return p;
  };

  it('simpan, timpa nama sama, hapus', () => {
    const lands = new Lands(memKV());
    expect(lands.save('Kosong', sandboxPlan({ name: 'x', lot: null }))).toBeNull();
    const a = lands.save('Tanah Bogor', planWithLot())!;
    expect(a.polygon).toHaveLength(4);
    expect(a.road).not.toBeNull();
    expect(lands.list()).toHaveLength(1);
    const p2 = planWithLot();
    p2.lot = rectLot(800, 800);
    const b = lands.save('Tanah Bogor', p2)!;
    expect(b.id).toBe(a.id);
    expect(lands.list()).toHaveLength(1);
    expect(landArea(lands.get(a.id)!.polygon)).toBeCloseTo(800 * 800);
    lands.rename(a.id, 'Bogor');
    expect(lands.get(a.id)!.name).toBe('Bogor');
    lands.remove(a.id);
    expect(lands.list()).toHaveLength(0);
  });

  it('data rusak diabaikan', () => {
    const kv = memKV();
    kv.setItem('denah3d.lands', JSON.stringify([{ id: 'x', name: 'rusak', polygon: [[0, 0]] }, null, { id: 'y', name: 'ok', polygon: [[0, 0], [1, 0], [1, 1]], road: null }]));
    expect(new Lands(kv).list().map((l) => l.name)).toEqual(['ok']);
    kv.setItem('denah3d.lands', '{oops');
    expect(new Lands(kv).list()).toEqual([]);
  });

  it('proyek baru mengikuti tanah: kavling tetap + jalan disalin, tidak berbagi referensi', () => {
    const src = planWithLot();
    src.lot.follow = { margin: 100 };
    const land = landFromPlan(src)!;
    const p = sandboxPlan({ name: 'B', lot: { width: 10, depth: 10 }, land });
    expect(p.lot.polygon).toEqual(src.lot.polygon);
    expect(p.lot.follow).toBeNull();
    expect(p.road).toEqual(src.road);
    p.lot.polygon[0][0] = -999;
    p.road!.width = 1;
    expect(src.lot.polygon[0][0]).toBe(0);
    expect(src.road!.width).not.toBe(1);
    expect(landSize(land.polygon)).toEqual([1000, 1600]);
    const e = emptyPlan();
    applyLand(e, { polygon: [[0, 0], [5, 0], [5, 5]], road: null });
    expect(e.road).toBeNull();
    expect(landFromPlan(sandboxPlan({ name: 'c', lot: null }))).toBeNull();
  });
});
