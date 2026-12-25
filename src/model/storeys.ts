// Lantai bertingkat. Isi lantai aktif berada di field atas Plan (nodes/walls/rooms/openings/furniture), sehingga
// semua alat yang ada bekerja apa adanya; lantai lain menyimpan isinya di Storey.data. Ganti lantai = tukar isi.
import type { Plan, Storey, StoreyData } from './types';
import { newId } from './ids';
import { tr } from '../i18n/i18n';

const DATA_KEYS = ['nodes', 'walls', 'rooms', 'openings', 'furniture'] as const;

export const activeIndex = (plan: Plan) => Math.max(0, plan.storeys.findIndex((s) => s.id === plan.activeStorey));
export const activeStorey = (plan: Plan): Storey => plan.storeys[activeIndex(plan)];
export const activeElevation = (plan: Plan) => activeStorey(plan)?.elevation ?? 0;

const emptyData = (): StoreyData => ({ nodes: [], walls: [], rooms: [], openings: [], furniture: [] });

/** Tampilan Plan untuk satu lantai (lantai aktif = plan itu sendiri). Berbagi objek: perubahan ikut ke lantai itu. */
export function storeyPlan(plan: Plan, index: number): Plan {
  const s = plan.storeys[index];
  if (!s || s.id === plan.activeStorey || !s.data) return plan;
  return { ...plan, ...s.data };
}

/** Jalankan fn pada lantai index (fungsi geometri bebas mengganti array; hasilnya ditulis balik). */
export function withStorey<T>(plan: Plan, index: number, fn: (p: Plan) => T): T {
  const s = plan.storeys[index];
  if (!s || s.id === plan.activeStorey || !s.data) return fn(plan);
  const sp = storeyPlan(plan, index);
  const out = fn(sp);
  s.data = { nodes: sp.nodes, walls: sp.walls, rooms: sp.rooms, openings: sp.openings, furniture: sp.furniture };
  return out;
}

/** Pindah lantai aktif: simpan isi lantai sekarang ke Storey.data, muat isi lantai tujuan. */
export function switchStorey(plan: Plan, id: string): void {
  if (id === plan.activeStorey) return;
  const target = plan.storeys.find((s) => s.id === id);
  if (!target) return;
  const cur = activeStorey(plan);
  cur.data = { nodes: plan.nodes, walls: plan.walls, rooms: plan.rooms, openings: plan.openings, furniture: plan.furniture };
  const d = target.data ?? emptyData();
  for (const k of DATA_KEYS) (plan as unknown as Record<string, unknown>)[k] = d[k];
  delete target.data;
  plan.activeStorey = id;
}

/** Ketinggian puncak lantai index (lantai + tinggi plafon tertinggi + tebal dak) — acuan lantai di atasnya. */
export function storeyTop(plan: Plan, index: number): number {
  const s = plan.storeys[index];
  const p = storeyPlan(plan, index);
  const ceil = p.rooms.length ? Math.max(...p.rooms.map((r) => r.floorLevel + r.ceilingHeight)) : plan.settings.defaultCeilingHeight;
  return s.elevation + ceil + plan.settings.slabThickness;
}

/**
 * Tambah lantai di atas lantai teratas. copyWalls: salin tembok (dan pemisah/pagar) lantai teratas sebagai awal.
 * Mengembalikan id lantai baru (lantai aktif tidak berubah).
 */
export function addStorey(plan: Plan, opts: { name?: string; elevation?: number; copyWalls?: boolean } = {}): string {
  const top = plan.storeys.length - 1;
  const id = newId('lt');
  const data = emptyData();
  if (opts.copyWalls) copyWallsInto(storeyPlan(plan, top), data);
  plan.storeys.push({
    id,
    name: opts.name ?? tr(`Lantai ${plan.storeys.length + 1}`),
    elevation: opts.elevation ?? Math.round(storeyTop(plan, top)),
    data,
  });
  return id;
}

/** Salin node + tembok (tanpa tinggi khusus) dari src ke dst. */
function copyWallsInto(src: Plan, dst: Pick<StoreyData, 'nodes' | 'walls'>) {
  const map = new Map<string, string>();
  for (const n of src.nodes) {
    const nid = newId('n');
    map.set(n.id, nid);
    dst.nodes.push({ id: nid, x: n.x, y: n.y });
  }
  for (const w of src.walls)
    dst.walls.push({ ...JSON.parse(JSON.stringify(w)), id: newId('w'), nodeA: map.get(w.nodeA)!, nodeB: map.get(w.nodeB)!, height: null });
}

/** Lantai aktif (kosong) diisi salinan tembok lantai tepat di bawahnya. false bila tidak ada lantai bawah. */
export function copyWallsFromBelow(plan: Plan): boolean {
  const i = activeIndex(plan);
  if (i < 1) return false;
  copyWallsInto(storeyPlan(plan, i - 1), plan);
  return true;
}

/** Hapus lantai (minimal satu tersisa). Bila yang aktif dihapus, pindah ke lantai di bawahnya. */
export function deleteStorey(plan: Plan, id: string): string | null {
  if (plan.storeys.length <= 1) return 'Minimal harus ada satu lantai.';
  const i = plan.storeys.findIndex((s) => s.id === id);
  if (i < 0) return 'Lantai tidak ditemukan.';
  if (id === plan.activeStorey) switchStorey(plan, plan.storeys[i > 0 ? i - 1 : 1].id);
  plan.storeys.splice(i, 1);
  return null;
}

/** Semua lantai sebagai tampilan Plan beserta ketinggiannya, urut dari bawah. */
export const allStoreys = (plan: Plan) => plan.storeys.map((s, i) => ({ storey: s, index: i, plan: storeyPlan(plan, i), active: s.id === plan.activeStorey }));
