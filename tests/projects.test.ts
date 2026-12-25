import { describe, expect, it } from 'vitest';
import { KV, Projects, TANJUNGSARI_ID, planKey } from '../src/model/projects';
import { emptyPlan, sandboxPlan } from '../src/model/plan';

function memKV(): KV & { m: Map<string, string> } {
  const m = new Map<string, string>();
  return { m, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) };
}

describe('proyek', () => {
  it('proyek utama selalu ada dan memakai kunci simpanan lama', () => {
    const kv = memKV();
    const pr = new Projects(kv);
    expect(pr.list().map((p) => p.id)).toEqual([TANJUNGSARI_ID]);
    expect(pr.currentId()).toBe(TANJUNGSARI_ID);
    expect(planKey(TANJUNGSARI_ID)).toBe('denah3d.tanjungsari.plan');
    // Data versi 1 di kunci lama langsung terbaca.
    const old = { ...emptyPlan(), schemaVersion: 1 } as any;
    delete old.furniture;
    kv.setItem('denah3d.tanjungsari.plan', JSON.stringify(old));
    const plan = pr.loadPlan(TANJUNGSARI_ID)!;
    expect(plan.schemaVersion).toBe(4);
    expect(plan.lot.polygon).toHaveLength(4);
    expect(pr.remove(TANJUNGSARI_ID)).toBe(false);
  });

  it('buat, ganti nama, pilih, hapus sandbox', () => {
    const kv = memKV();
    const pr = new Projects(kv);
    const a = pr.create('Rumah Bandung', sandboxPlan({ name: 'Rumah Bandung', lot: { width: 800, depth: 1500 } }));
    const b = pr.create('Coba-coba', sandboxPlan({ name: 'Coba-coba', lot: null }));
    expect(pr.list().map((p) => p.name)).toEqual(['Rumah saya', 'Rumah Bandung', 'Coba-coba']);
    // Proyek utama bisa diganti nama (tersimpan di daftar proyek).
    pr.rename(TANJUNGSARI_ID, 'Rumah Bogor');
    expect(new Projects(kv).get(TANJUNGSARI_ID)!.name).toBe('Rumah Bogor');
    expect(pr.loadPlan(a.id)!.lot.polygon).toEqual([
      [0, 0],
      [800, 0],
      [800, 1500],
      [0, 1500],
    ]);
    expect(pr.loadPlan(b.id)!.lot.polygon).toEqual([]);
    pr.setCurrent(b.id);
    expect(pr.currentId()).toBe(b.id);
    pr.rename(b.id, 'Sandbox 2');
    expect(pr.get(b.id)!.name).toBe('Sandbox 2');
    expect(pr.remove(b.id)).toBe(true);
    expect(kv.m.has(planKey(b.id))).toBe(false);
    expect(pr.currentId()).toBe(TANJUNGSARI_ID);
    expect(pr.list()).toHaveLength(2);
  });

  it('data rusak disimpan cadangannya, tidak dibuang', () => {
    const kv = memKV();
    const pr = new Projects(kv);
    kv.setItem(planKey(TANJUNGSARI_ID), '{rusak');
    expect(pr.loadPlan(TANJUNGSARI_ID)).toBeNull();
    expect([...kv.m.keys()].some((k) => k.includes('.rusak.'))).toBe(true);
  });
});
