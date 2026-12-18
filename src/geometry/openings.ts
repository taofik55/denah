// Bukaan (pintu, jendela, …): validasi, pemasangan, dan susunan potongan tembok di sekitarnya.
import type { Opening, OpeningType, Plan, Recess, Wall } from '../model/types';
import { newId } from '../model/ids';
import { OPENING_TYPES } from '../model/plan';
import { V, dot, left, norm, sub } from './vec';
import { getOpening, getWall, openingRangeInRun, openingStartFromA, runBounds, setOpeningStartFromA, wallEndExt, wallEnds, wallRun } from './walls';
import { wallHeightInfo } from './rooms';

const EPS = 0.01;

/** Kembalikan pesan kesalahan (Bahasa Indonesia) atau null bila bukaan valid. */
export function validateOpening(plan: Plan, op: Opening): string | null {
  const w = getWall(plan, op.wallId);
  if (!w) return 'Tembok untuk bukaan ini tidak ditemukan.';
  if (w.kind === 'separator') return 'Bukaan tidak bisa dipasang di garis pemisah ruang.';
  if (!(op.width > 0)) return 'Lebar bukaan harus lebih dari 0.';
  if (!(op.head > op.sill)) return 'Ambang atas harus lebih tinggi dari ambang bawah.';
  if (op.sill < -EPS) return 'Ambang bawah tidak boleh negatif.';
  if (op.transom && canHaveTransom(op.type)) {
    if (!(op.transom.height >= 10)) return 'Tinggi ventilasi atas minimal 10 cm.';
    const leaf = leafHead(op) - op.sill;
    if (leaf < MIN_LEAF - EPS) return `Ventilasi atas terlalu tinggi: daun pintu tinggal ${Math.round(leaf)} cm (min ${MIN_LEAF}).`;
  }
  if (op.type === 'lekukan') {
    const r = recessOf(op);
    if (!(r.depth > 0)) return 'Kedalaman lekukan harus lebih dari 0.';
    if (r.mode === 'masuk' && r.depth > w.thickness - 1 + EPS)
      return `Kedalaman ceruk harus lebih kecil dari tebal tembok (${Math.round(w.thickness)} cm).`;
  }
  // Bentang: tembok segaris yang tersambung hanya lewat pemisah dihitung satu (bukaan boleh melewati sambungannya).
  const run = wallRun(plan, w);
  // Di bentang, jarak dari sudut boleh negatif (bukaan menyeberang ke tembok sebelah).
  if (run.length === 1 && op.offset < -EPS) return 'Jarak dari sudut tidak boleh negatif.';
  const { lo, hi } = runBounds(plan, run);
  const s = openingStartFromA(plan, op);
  const e = s + op.width;
  if (s < lo - EPS || e > hi + EPS) return 'Bukaan melewati ujung tembok.';
  // Tinggi: tembok terendah yang dilewati bukaan.
  let height = Infinity;
  for (const it of run) {
    const r0 = Math.min(it.off, it.off + it.sign * it.length);
    const r1 = Math.max(it.off, it.off + it.sign * it.length);
    if (it.wall.id === w.id || (s < r1 - EPS && r0 < e - EPS)) height = Math.min(height, wallHeightInfo(plan, it.wall).height);
  }
  if (op.head > height + EPS) return `Ambang atas melebihi tinggi tembok (${Math.round(height)} cm).`;
  for (const o of plan.openings) {
    if (o.id === op.id) continue;
    const rg = openingRangeInRun(plan, run, o);
    if (!rg) continue;
    const [s2, e2] = rg;
    // Boleh bertumpuk ke samping bila tingginya tidak beririsan (mis. ventilasi di atas pintu).
    if (s < e2 - EPS && s2 < e - EPS && op.sill < o.head - EPS && o.sill < op.head - EPS)
      return 'Bukaan bertumpuk dengan bukaan lain di tembok ini (lebar dan tingginya beririsan).';
  }
  return null;
}

/** Bukaan lain di tembok yang sama yang rentang lebarnya beririsan dengan op (pasti di atas/bawahnya). */
export function stackedWith(plan: Plan, op: Opening): Opening[] {
  const w = getWall(plan, op.wallId);
  if (!w) return [];
  const run = wallRun(plan, w);
  const s = openingStartFromA(plan, op);
  const e = s + op.width;
  return plan.openings.filter((o) => {
    if (o.id === op.id) return false;
    const rg = openingRangeInRun(plan, run, o);
    return !!rg && s < rg[1] - EPS && rg[0] < e - EPS;
  });
}

export const DEFAULT_RECESS: Recess = { depth: 5, mode: 'masuk' };

/** Jenis yang bisa punya ventilasi atas menyatu (bovenlicht). */
export const canHaveTransom = (t: OpeningType) => t === 'pintu' || t === 'pintu_lipat' || t === 'pintu_geser' || t === 'pintu_geser_biasa';
/** Ambang atas daun pintu (di bawah ventilasi atas bila ada). */
export const leafHead = (op: Opening) => (op.transom && canHaveTransom(op.type) ? op.head - op.transom.height : op.head);
export const MIN_LEAF = 60;
export const recessOf = (op: Opening): Recess => op.recess ?? DEFAULT_RECESS;

export function makeOpening(type: OpeningType, wallId: string, patch: Partial<Opening> = {}): Opening {
  const d = OPENING_TYPES[type];
  return {
    ...(type === 'lekukan' ? { recess: { ...DEFAULT_RECESS } } : {}),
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
  if (err) {
    // Kembalikan persis (termasuk menghapus field baru seperti transom/recess).
    for (const k of Object.keys(op)) delete (op as unknown as Record<string, unknown>)[k];
    Object.assign(op, JSON.parse(before));
  }
  return err;
}

/** Bukaan + yang bertumpuk dengannya (mis. jendela + ventilasi di atasnya), dengan posisi relatif ke bukaan pertama. */
export interface OpeningGroupItem {
  op: Opening;
  /** Selisih tepi awal terhadap bukaan pertama (cm, searah A→B tembok asal). */
  rel: number;
}

/** Jarak tegak maksimum (cm) antar bukaan bertumpuk supaya dianggap satu kesatuan (mis. ventilasi tepat di atas jendela). */
const GROUP_GAP = 5;

/**
 * Kelompok salinan: bukaan op + bukaan bertumpuk yang bersentuhan tingginya (berantai), mis. jendela + ventilasi
 * di atasnya. Lekukan tidak pernah ikut (dan bila op sendiri lekukan, hanya dirinya).
 */
export function openingGroup(plan: Plan, op: Opening): OpeningGroupItem[] {
  const group: Opening[] = [op];
  if (op.type !== 'lekukan') {
    for (let i = 0; i < group.length; i++) {
      for (const o of stackedWith(plan, group[i])) {
        if (o.type === 'lekukan' || group.includes(o)) continue;
        const touch = Math.abs(o.sill - group[i].head) <= GROUP_GAP || Math.abs(o.head - group[i].sill) <= GROUP_GAP;
        if (touch) group.push(o);
      }
    }
  }
  const w = getWall(plan, op.wallId)!;
  const run = wallRun(plan, w);
  const s0 = openingStartFromA(plan, op);
  return group.map((o) => ({ op: JSON.parse(JSON.stringify(o)) as Opening, rel: (openingRangeInRun(plan, run, o)?.[0] ?? s0) - s0 }));
}

/**
 * Tempel kelompok bukaan di tembok wallId, berpusat di proyeksi p (bukaan pertama), dibatasi supaya tidak
 * melewati ujung tembok. Semua atau tidak sama sekali.
 */
export function pasteOpenings(plan: Plan, wallId: string, p: V, group: OpeningGroupItem[]): { ids?: string[]; error?: string } {
  const w = getWall(plan, wallId);
  if (!w || !group.length) return { error: 'Tembok tidak ditemukan.' };
  if (w.kind === 'separator') return { error: 'Bukaan tidak bisa dipasang di garis pemisah ruang.' };
  const [a, b] = wallEnds(plan, w);
  const dir = norm(sub(b, a));
  const u = dot(sub(p, a), dir);
  const { lo, hi } = runBounds(plan, wallRun(plan, w));
  const relMin = Math.min(...group.map((g) => g.rel));
  const relMax = Math.max(...group.map((g) => g.rel + g.op.width));
  if (relMax - relMin > hi - lo + EPS) return { error: `Tembok terlalu pendek: perlu ${Math.round(relMax - relMin)} cm, tersedia ${Math.round(hi - lo)} cm.` };
  let s0 = Math.round(u - group[0].op.width / 2);
  s0 = Math.min(Math.max(s0, lo - relMin), hi - relMax);
  const ids: string[] = [];
  for (const g of group) {
    const o: Opening = { ...(JSON.parse(JSON.stringify(g.op)) as Opening), id: newId('o'), wallId, offsetFrom: 'A', offset: 0 };
    plan.openings.push(o);
    setOpeningStartFromA(plan, o, s0 + g.rel);
    ids.push(o.id);
  }
  for (const id of ids) {
    const err = validateOpening(plan, getOpening(plan, id)!);
    if (err) {
      plan.openings = plan.openings.filter((o) => !ids.includes(o.id));
      return { error: err };
    }
  }
  return { ids };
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
  const { lo, hi } = runBounds(plan, wallRun(plan, w));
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
  // Lekukan menonjol tidak melubangi; ceruk masuk dilubangi penuh lalu sisa tebalnya diisi lagi
  // saat menggambar (3D/Blender), dan tidak memutus tembok di gambar 2D.
  // Bukaan dari tembok lain sebentang (melewati sambungan pemisah) ikut melubangi tembok ini.
  const run = wallRun(plan, w);
  const foreign = run.length > 1
    ? plan.openings
        .filter((o) => o.wallId !== w.id)
        .map((op) => {
          const rg = openingRangeInRun(plan, run, op);
          return rg ? { op, s: rg[0], e: rg[1] } : null;
        })
        .filter((x): x is { op: Opening; s: number; e: number } => !!x && x.e > start + 1e-6 && x.s < end - 1e-6)
    : [];
  const holes = [...ops, ...foreign]
    .filter((o) => !(o.op.type === 'lekukan' && recessOf(o.op).mode === 'menonjol'))
    .map((o) => {
      const s = Math.max(start, Math.min(end, o.s));
      const e = Math.max(s, Math.min(end, o.e));
      const z0 = Math.max(0, Math.min(height, o.op.sill));
      const z1 = Math.max(z0, Math.min(height, o.op.head));
      return { s, e, z0, z1, partial: o.op.type === 'lekukan' };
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
    const clear = cover.every((h) => h.partial);
    if (prev && Math.abs(prev.u1 - u0) < 1e-6 && prev.clear === clear && JSON.stringify(prev.segs) === JSON.stringify(segs)) prev.u1 = u1;
    else spans.push({ u0, u1, clear, segs });
  }
  const solids: [number, number][] = [];
  for (const sp of spans) {
    if (!sp.clear) continue;
    const last = solids[solids.length - 1];
    if (last && Math.abs(last[1] - sp.u0) < 1e-6) last[1] = sp.u1;
    else solids.push([sp.u0, sp.u1]);
  }
  const pieces: WallPiece[] = spans.flatMap((sp) => sp.segs.map(([z0, z1]) => ({ u0: sp.u0, u1: sp.u1, z0, z1 })));
  return { wall: w, a, b, dir, n: left(dir), length, extA, extB, base, height, ops, solids, pieces };
}
