// Tanah (kavling) tersimpan: bentuk kavling + jalan di depannya, disimpan terpisah dari proyek di localStorage
// supaya bisa dipakai lagi sebagai titik awal sandbox baru ("berimajinasi membangun rumah di tanah ini").
import type { Plan, Pt, Road } from './types';
import type { KV } from './projects';
import { newId } from './ids';

export interface SavedLand {
  id: string;
  name: string;
  /** Titik kavling (cm), koordinat denah. */
  polygon: Pt[];
  road: Road | null;
  saved: string;
}

/** Bentuk tanah yang bisa dipakai proyek baru: dari tanah tersimpan atau dari proyek lain. */
export interface LandSource {
  polygon: Pt[];
  road: Road | null;
}

const KEY = 'denah3d.lands';

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

/** Ambil tanah dari denah; null bila tanpa kavling. */
export function landFromPlan(plan: Plan): LandSource | null {
  if (plan.lot.polygon.length < 3) return null;
  return { polygon: clone(plan.lot.polygon), road: plan.road ? clone(plan.road) : null };
}

/** Pasang tanah ke denah: kavling jadi titik tetap (tidak mengikuti bangunan) dan jalan ikut disalin. */
export function applyLand(plan: Plan, land: LandSource): void {
  plan.lot = { polygon: clone(land.polygon), follow: null };
  plan.road = land.road ? clone(land.road) : null;
}

/** Luas kavling (cm²). */
export function landArea(polygon: Pt[]): number {
  let s = 0;
  for (let i = 0; i < polygon.length; i++) {
    const [x0, y0] = polygon[i];
    const [x1, y1] = polygon[(i + 1) % polygon.length];
    s += x0 * y1 - x1 * y0;
  }
  return Math.abs(s) / 2;
}

/** Ukuran kotak pembungkus kavling (cm): [lebar x, dalam y]. */
export function landSize(polygon: Pt[]): [number, number] {
  const xs = polygon.map((p) => p[0]);
  const ys = polygon.map((p) => p[1]);
  return [Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)];
}

const validPt = (p: unknown): p is Pt => Array.isArray(p) && p.length === 2 && p.every((v) => typeof v === 'number' && Number.isFinite(v));

export class Lands {
  constructor(private kv: KV) {}

  list(): SavedLand[] {
    let raw: unknown = null;
    try {
      raw = JSON.parse(this.kv.getItem(KEY) ?? 'null');
    } catch {
      raw = null;
    }
    return (Array.isArray(raw) ? raw : []).filter(
      (l): l is SavedLand =>
        !!l && typeof l.id === 'string' && typeof l.name === 'string' && Array.isArray(l.polygon) && l.polygon.length >= 3 && l.polygon.every(validPt),
    );
  }

  get(id: string): SavedLand | undefined {
    return this.list().find((l) => l.id === id);
  }

  private write(list: SavedLand[]): boolean {
    try {
      this.kv.setItem(KEY, JSON.stringify(list));
      return true;
    } catch (e) {
      console.warn('Gagal menyimpan tanah', e);
      return false;
    }
  }

  /** Simpan tanah dari denah. Nama yang sama ditimpa. null bila denah tanpa kavling atau gagal disimpan. */
  save(name: string, plan: Plan): SavedLand | null {
    const src = landFromPlan(plan);
    if (!src) return null;
    const n = name.trim() || 'Tanah';
    const list = this.list();
    const old = list.find((l) => l.name === n);
    const land: SavedLand = { id: old?.id ?? newId('land'), name: n, ...src, saved: new Date().toISOString() };
    const next = old ? list.map((l) => (l.id === old.id ? land : l)) : [...list, land];
    return this.write(next) ? land : null;
  }

  rename(id: string, name: string) {
    if (name.trim()) this.write(this.list().map((l) => (l.id === id ? { ...l, name: name.trim() } : l)));
  }

  remove(id: string) {
    this.write(this.list().filter((l) => l.id !== id));
  }
}
