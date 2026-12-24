// Geser beberapa objek terpilih sekaligus (Shift+klik): bukaan bergeser sepanjang temboknya masing-masing
// mengikuti proyeksi pergeseran, perabot ikut bergeser bebas. Semua atau tidak sama sekali.
import type { Plan, Selection } from '../model/types';
import { V, dot, norm, sub } from './vec';
import { getOpening, getWall, openingStartFromA, setOpeningStartFromA, wallEnds } from './walls';
import { validateOpening } from './openings';
import { getFurniture } from './furniture';

/** Bukaan yang bisa digeser naik-turun (pintu & bukaan lantai tetap di lantai). */
export const movesVertically = (type: string) =>
  type === 'jendela' || type === 'ventilasi' || type === 'roster' || type === 'glass_block' || type === 'lekukan' || type === 'exhaust';

export interface GroupStart {
  ops: { id: string; s: number; sill: number; head: number; dir: V; vertical: boolean }[];
  furn: { id: string; x: number; y: number }[];
}

export interface GroupDelta {
  /** Pergeseran di denah (cm). */
  d: V;
  /** Pergeseran tinggi (cm), hanya untuk bukaan yang bisa naik-turun. */
  dz: number;
}

/** Posisi awal objek yang bisa digeser (bukaan & perabot) di antara pilihan. */
export function groupStart(plan: Plan, sels: Selection[]): GroupStart {
  const g: GroupStart = { ops: [], furn: [] };
  for (const s of sels) {
    if (s?.kind === 'opening') {
      const op = getOpening(plan, s.id);
      const w = op && getWall(plan, op.wallId);
      if (!op || !w) continue;
      const [a, b] = wallEnds(plan, w);
      g.ops.push({ id: op.id, s: openingStartFromA(plan, op), sill: op.sill, head: op.head, dir: norm(sub(b, a)), vertical: movesVertically(op.type) });
    } else if (s?.kind === 'furniture') {
      const f = getFurniture(plan, s.id);
      if (f) g.furn.push({ id: f.id, x: f.x, y: f.y });
    }
  }
  return g;
}

/** Terapkan pergeseran dari posisi awal. Kembalikan pesan kesalahan bila hasilnya tidak valid (plan sudah berubah). */
export function applyGroupMove(plan: Plan, g: GroupStart, { d, dz }: GroupDelta): string | null {
  const z = Math.round(dz);
  for (const o of g.ops) {
    const op = getOpening(plan, o.id);
    if (!op) continue;
    setOpeningStartFromA(plan, op, o.s + Math.round(dot(d, o.dir)));
    if (o.vertical) {
      op.sill = o.sill + z;
      op.head = o.head + z;
    }
  }
  for (const f of g.furn) {
    const q = getFurniture(plan, f.id);
    if (!q) continue;
    q.x = f.x + Math.round(d.x);
    q.y = f.y + Math.round(d.y);
  }
  // Periksa sesudah semua bergeser, supaya bukaan yang berdampingan tidak saling menghalangi di tengah jalan.
  for (const o of g.ops) {
    const op = getOpening(plan, o.id);
    const err = op && validateOpening(plan, op);
    if (err) return err;
  }
  return null;
}

const lerpDelta = (a: GroupDelta, b: GroupDelta, t: number): GroupDelta => ({
  d: { x: a.d.x + (b.d.x - a.d.x) * t, y: a.d.y + (b.d.y - a.d.y) * t },
  dz: a.dz + (b.dz - a.dz) * t,
});

/**
 * Pergeseran valid terdekat ke `target`, berangkat dari pergeseran valid terakhir `last`: dicoba
 * utuh, lalu tanpa ubah tinggi, lalu dicari titik terjauh yang masih valid di antara keduanya.
 */
export function clampGroupMove(plan: Plan, g: GroupStart, last: GroupDelta, target: GroupDelta): GroupDelta {
  const ok = (m: GroupDelta) => applyGroupMove(JSON.parse(JSON.stringify(plan)) as Plan, g, m) == null;
  if (ok(target)) return target;
  const flat = { d: target.d, dz: last.dz };
  if (target.dz !== last.dz && ok(flat)) return flat;
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 10; i++) {
    const mid = (lo + hi) / 2;
    if (ok(lerpDelta(last, target, mid))) lo = mid;
    else hi = mid;
  }
  return lerpDelta(last, target, lo);
}
