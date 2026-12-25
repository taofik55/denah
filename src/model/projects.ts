// Daftar proyek di localStorage. Proyek utama (id 'tanjungsari', nama historis) selalu ada; proyek lain = sandbox bebas.
import type { Plan } from './types';
import { migrate } from './serialize';
import { newId } from './ids';

export type ProjectKind = 'tanjungsari' | 'sandbox';

export interface ProjectInfo {
  id: string;
  name: string;
  kind: ProjectKind;
  updated: string;
}

/** Penyimpanan minimal (localStorage atau tiruan untuk tes). */
export interface KV {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
  removeItem(k: string): void;
}

export const TANJUNGSARI_ID = 'tanjungsari';
const REG_KEY = 'denah3d.projects';
const CUR_KEY = 'denah3d.currentProject';
/** Kunci lama versi 1: tetap dipakai untuk proyek Tanjungsari supaya data lama langsung terbaca. */
const LEGACY_KEY = 'denah3d.tanjungsari.plan';

export const planKey = (id: string) => (id === TANJUNGSARI_ID ? LEGACY_KEY : `denah3d.plan.${id}`);

/** Nama bawaan proyek utama (bisa diganti; nama tersimpan di daftar proyek). */
export const MAIN_PROJECT_NAME = 'Rumah saya';
const TANJUNGSARI: ProjectInfo = { id: TANJUNGSARI_ID, name: MAIN_PROJECT_NAME, kind: 'tanjungsari', updated: '' };

export class Projects {
  constructor(private kv: KV) {}

  list(): ProjectInfo[] {
    let raw: unknown = null;
    try {
      raw = JSON.parse(this.kv.getItem(REG_KEY) ?? 'null');
    } catch {
      raw = null;
    }
    const items = (Array.isArray(raw) ? raw : []).filter(
      (p): p is ProjectInfo => !!p && typeof p.id === 'string' && typeof p.name === 'string' && p.id !== TANJUNGSARI_ID,
    );
    const ts = (Array.isArray(raw) ? raw : []).find((p) => p?.id === TANJUNGSARI_ID);
    const name = typeof ts?.name === 'string' && ts.name.trim() ? ts.name : TANJUNGSARI.name;
    return [{ ...TANJUNGSARI, name, updated: typeof ts?.updated === 'string' ? ts.updated : '' }, ...items.map((p) => ({ ...p, kind: 'sandbox' as const }))];
  }

  private write(list: ProjectInfo[]) {
    try {
      this.kv.setItem(REG_KEY, JSON.stringify(list));
    } catch (e) {
      console.warn('Gagal menyimpan daftar proyek', e);
    }
  }

  get(id: string): ProjectInfo | undefined {
    return this.list().find((p) => p.id === id);
  }

  currentId(): string {
    let id: string | null = null;
    try {
      id = this.kv.getItem(CUR_KEY);
    } catch {
      id = null;
    }
    return id && this.get(id) ? id : TANJUNGSARI_ID;
  }

  setCurrent(id: string) {
    try {
      this.kv.setItem(CUR_KEY, id);
    } catch {
      /* abaikan */
    }
  }

  create(name: string, plan: Plan): ProjectInfo {
    const info: ProjectInfo = { id: newId('p'), name: name.trim() || 'Sandbox', kind: 'sandbox', updated: new Date().toISOString() };
    this.write([...this.list(), info]);
    this.savePlan(info.id, plan);
    return info;
  }

  rename(id: string, name: string) {
    this.write(this.list().map((p) => (p.id === id ? { ...p, name: name.trim() || p.name } : p)));
  }

  /** Hapus proyek sandbox beserta datanya. Proyek utama tidak bisa dihapus. */
  remove(id: string): boolean {
    if (id === TANJUNGSARI_ID) return false;
    this.write(this.list().filter((p) => p.id !== id));
    try {
      this.kv.removeItem(planKey(id));
    } catch {
      /* abaikan */
    }
    if (this.currentId() === id) this.setCurrent(TANJUNGSARI_ID);
    return true;
  }

  touch(id: string) {
    const now = new Date().toISOString();
    this.write(this.list().map((p) => (p.id === id ? { ...p, updated: now } : p)));
  }

  loadPlan(id: string): Plan | null {
    const key = planKey(id);
    let raw: string | null = null;
    try {
      raw = this.kv.getItem(key);
      if (!raw) return null;
      return migrate(JSON.parse(raw));
    } catch (e) {
      console.warn('Gagal memuat data tersimpan', e);
      try {
        if (raw) this.kv.setItem(`${key}.rusak.${Date.now()}`, raw); // jangan hilangkan data
      } catch {
        /* abaikan */
      }
      return null;
    }
  }

  savePlan(id: string, plan: Plan): boolean {
    try {
      this.kv.setItem(planKey(id), JSON.stringify(plan));
      return true;
    } catch (e) {
      console.warn('Gagal menyimpan ke localStorage', e);
      return false;
    }
  }
}

/** localStorage yang aman dipanggil (mode privat / diblokir → penyimpanan sementara di memori). */
export function safeStorage(): KV {
  try {
    const t = '__denah3d_test__';
    localStorage.setItem(t, '1');
    localStorage.removeItem(t);
    return localStorage;
  } catch {
    const m = new Map<string, string>();
    return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) };
  }
}
