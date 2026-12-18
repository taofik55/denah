// Bukaan (pintu, jendela, …): validasi, pemasangan, dan susunan potongan tembok di sekitarnya.
import type { Opening, OpeningType, Plan, Wall } from '../model/types';
import { newId } from '../model/ids';
import { OPENING_TYPES } from '../model/plan';
import { V, dot, left, norm, sub } from './vec';
import { getOpening, getWall, openingStartFromA, setOpeningStartFromA, wallEndExt, wallEnds } from './walls';
import { wallHeightInfo } from './rooms';

const EPS = 0.01;

/** Kembalikan pesan kesalahan (Bahasa Indonesia) atau null bila bukaan valid. */
export function validateOpening(plan: Plan, op: Opening): string | null {
  const w = getWall(plan, op.wallId);
  if (!w) return 'Tembok untuk bukaan ini tidak ditemukan.';
  if (w.kind !== 'wall') return 'Bukaan tidak bisa dipasang di garis pemisah ruang.';
  if (!(op.width > 0)) return 'Lebar bukaan harus lebih dari 0.';
  if (op.offset < -EPS) return 'Jarak dari sudut tidak boleh negatif.';
  if (!(op.head > op.sill)) return 'Ambang atas harus lebih tinggi dari ambang bawah.';
  if (op.sill < -EPS) return 'Ambang bawah tidak boleh negatif.';
  const [a, b] = wallEnds(plan, w);
  const L = Math.hypot(b.x - a.x, b.y - a.y);
  const lo = wallEndExt(plan, w, 'A');
  const hi = L - wallEndExt(plan, w, 'B');
  const s = openingStartFromA(plan, op);
  const e = s + op.width;
  if (s < lo - EPS || e > hi + EPS) return 'Bukaan melewati ujung tembok.';
  const { height } = wallHeightInfo(plan, w);
  if (op.head > height + EPS) return `Ambang atas melebihi tinggi tembok (${Math.round(height)} cm).`;
  for (const o of plan.openings) {
    if (o.id === op.id || o.wallId !== op.wallId) continue;
    const s2 = openingStartFromA(plan, o);
    const e2 = s2 + o.width;
    // Boleh bertumpuk ke samping bila tingginya tidak beririsan (mis. ventilasi di atas pintu).
    if (s < e2 - EPS && s2 < e - EPS && op.sill < o.head - EPS && o.sill < op.head - EPS)
      return 'Bukaan bertumpuk dengan bukaan lain di tembok ini (lebar dan tingginya beririsan).';
  }
  return null;
}

/** Bukaan lain di tembok yang sama yang rentang lebarnya beririsan dengan op (pasti di atas/bawahnya). */
export function stackedWith(plan: Plan, op: Opening): Opening[] {
  const s = openingStartFromA(plan, op);
  const e = s + op.width;
  return plan.openings.filter((o) => {
    if (o.id === op.id || o.wallId !== op.wallId) return false;
    const s2 = openingStartFromA(plan, o);
    return s < s2 + o.width - EPS && s2 < e - EPS;
  });
}

export function makeOpening(type: OpeningType, wallId: string, patch: Partial<Opening> = {}): Opening {
  const d = OPENING_TYPES[type];
  return {
    id: newId('o'),
    wallId,
    type,
    offsetFrom: 'A',
    offset: 0,
    width: d.width,
    sill: d.sill,
    head: d.head,
    leaves: d.leaves,
    swing: { side: 'left', hinge: 'A' },
    notes: '',
    ...patch,
  };
}

/** Tambahkan bukaan. Bila tidak valid, tidak ditambahkan dan pesan kesalahan dikembalikan. */
export function addOpening(plan: Plan, op: Opening): string | null {
  plan.openings.push(op);
  const err = validateOpening(plan, op);
  if (err) plan.openings = plan.openings.filter((o) => o !== op);
  return err;
}

export function updateOpening(plan: Plan, id: string, patch: Partial<Opening>): string | null {
  const op = getOpening(plan, id);
  if (!op) return 'Bukaan tidak ditemukan.';
  const before = JSON.stringify(op);
  Object.assign(op, patch);
  const err = validateOpening(plan, op);
  if (err) Object.assign(op, JSON.parse(before));
  return err;
}

/**
 * Pasang bukaan di tembok pada titik p (tengah bukaan di proyeksi p), dibatasi supaya tidak
 * melewati ujung. Lebar otomatis dikecilkan bila tembok terlalu pendek.
 */
export function placeOpeningAt(
  plan: Plan,
  wallId: string,
  p: V,
  type: OpeningType,
  size: { width?: number; height?: number } = {},
): { op?: Opening; error?: string } {
  const w = getWall(plan, wallId);
  if (!w) return { error: 'Tembok tidak ditemukan.' };
  const [a, b] = wallEnds(plan, w);
  const d = norm(sub(b, a));
  const L = Math.hypot(b.x - a.x, b.y - a.y);
  const lo = wallEndExt(plan, w, 'A');
  const hi = L - wallEndExt(plan, w, 'B');
  const op = makeOpening(type, wallId);
  if (size.width && size.width > 0) op.width = size.width;
  if (size.height && size.height > 0) op.head = op.sill + size.height;
  op.width = Math.min(op.width, Math.max(10, Math.floor(hi - lo)));
  const { height } = wallHeightInfo(plan, w);
  if (op.head > height) {
    op.head = Math.floor(height);
    if (op.sill >= op.head) op.sill = Math.max(0, op.head - 30);
  }
  // Sisi buka default: ke sisi tempat pengguna mengetuk.
  const side = dot(sub(p, a), left(d)) >= 0 ? 'left' : 'right';
  op.swing = { side, hinge: 'A' };
  const center = dot(sub(p, a), d);
  const s = Math.max(lo, Math.min(hi - op.width, center - op.width / 2));
  setOpeningStartFromA(plan, op, s);
  const error = addOpening(plan, op);
  return error ? { error } : { op };
}

export interface WallPiece {
  u0: number;
  u1: number;
  z0: number;
  z1: number;
}

export interface WallLayout {
  wall: Wall;
  a: V;
  b: V;
  dir: V;
  n: V;
  length: number;
  extA: number;
  extB: number;
  base: number;
  height: number;
  ops: { op: Opening; s: number; e: number }[];
  /** Rentang (sepanjang as, dari A) yang tertutup tembok penuh — untuk gambar 2D. */
  solids: [number, number][];
  /** Potongan balok tembok (u sepanjang as dari A, z dari dasar tembok) — untuk 3D/Blender. */
  pieces: WallPiece[];
}

export function wallLayout(plan: Plan, w: Wall): WallLayout {
  const [a, b] = wallEnds(plan, w);
  const dir = norm(sub(b, a));
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  const extA = wallEndExt(plan, w, 'A');
  const extB = wallEndExt(plan, w, 'B');
  const { base, height } = wallHeightInfo(plan, w);
  const ops = plan.openings
    .filter((o) => o.wallId === w.id)
    .map((op) => {
      const s = openingStartFromA(plan, op);
      return { op, s, e: s + op.width };
    })
    .sort((x, y) => x.s - y.s);
  const start = -extA;
  const end = length + extB;
  // Lubang (u, z). Bukaan boleh bertumpuk ke samping (mis. ventilasi di atas pintu), jadi tembok
  // dipotong per segmen u di antara tepi-tepi bukaan, lalu tiap segmen dikurangi semua lubang yang menutupinya.
  const holes = ops
    .map((o) => {
      const s = Math.max(start, Math.min(end, o.s));
      const e = Math.max(s, Math.min(end, o.e));
      const z0 = Math.max(0, Math.min(height, o.op.sill));
      const z1 = Math.max(z0, Math.min(height, o.op.head));
      return { s, e, z0, z1 };
    })
    .filter((h) => h.e - h.s > 1e-6 && h.z1 - h.z0 > 1e-6);
  const cuts = [...new Set([start, end, ...holes.flatMap((h) => [h.s, h.e])])].sort((x, y) => x - y);
  const spans: { u0: number; u1: number; clear: boolean; segs: [number, number][] }[] = [];
  for (let i = 0; i + 1 < cuts.length; i++) {
    const u0 = cuts[i];
    const u1 = cuts[i + 1];
    if (u1 - u0 < 1e-6) continue;
    const cover = holes.filter((h) => h.s < u1 - 1e-6 && h.e > u0 + 1e-6).sort((x, y) => x.z0 - y.z0);
    const segs: [number, number][] = [];
    let z = 0;
    for (const h of cover) {
      if (h.z0 > z + 1e-6) segs.push([z, h.z0]);
      z = Math.max(z, h.z1);
    }
    if (height > z + 1e-6) segs.push([z, height]);
    const prev = spans[spans.length - 1];
    const clear = cover.length === 0;
    if (prev && Math.abs(prev.u1 - u0) < 1e-6 && prev.clear === clear && JSON.stringify(prev.segs) === JSON.stringify(segs)) prev.u1 = u1;
    else spans.push({ u0, u1, clear, segs });
  }
  const solids: [number, number][] = spans.filter((sp) => sp.clear).map((sp) => [sp.u0, sp.u1]);
  const pieces: WallPiece[] = spans.flatMap((sp) => sp.segs.map(([z0, z1]) => ({ u0: sp.u0, u1: sp.u1, z0, z1 })));
  return { wall: w, a, b, dir, n: left(dir), length, extA, extB, base, height, ops, solids, pieces };
}
