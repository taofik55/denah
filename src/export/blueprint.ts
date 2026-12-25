// Gambar kerja (blueprint) untuk tukang: denah per lantai berskala, ukuran, kode pintu/jendela, daftar ruangan & kusen,
// gambar 3D opsional, dan kop gambar. Hasilnya halaman-halaman Page (mm) untuk pratinjau SVG dan file PDF.
import type { Furniture, Opening, Plan, Room } from '../model/types';
import { FLOOR_MATERIALS, OPENING_TYPES, ROOM_TYPES, fmtArea, fmtCm } from '../model/plan';
import { storeyPlan } from '../model/storeys';
import { type V, add, left, lerp, norm, scale, sub } from '../geometry/vec';
import { centroid, pointInPolygon, polygonArea } from '../geometry/polygon';
import { edgeWallMap, roomInnerPolygon, roomSides } from '../geometry/rooms';
import { type WallLayout, recessOf, wallLayout } from '../geometry/openings';
import { wallEnds } from '../geometry/walls';
import { furnitureCorners, furnitureToWorld } from '../geometry/furniture';
import { stairVoids } from '../geometry/stairs';
import { roadGeom } from '../geometry/road';
import { buildingOutline, outlineArea } from '../geometry/outline';
import { furnitureSymbol } from '../ui/furniture2d';
import { type ImageData, type P2, Page, type Style, textWidth } from './draw';
import { L, getLang, tr } from '../i18n/i18n';

// ---------------------------------------------------------------- pilihan

export type Paper = 'A4' | 'A3' | 'A2' | 'A1';
export type LenUnit = 'cm' | 'm' | 'mm';

export interface BlueprintShow {
  roomNames: boolean;
  roomAreas: boolean;
  roomSizes: boolean;
  floorInfo: boolean;
  dimsRoom: boolean;
  dimsOverall: boolean;
  dimsWall: boolean;
  openingTags: boolean;
  doorSwing: boolean;
  furniture: boolean;
  furnitureLabels: boolean;
  stairs: boolean;
  voids: boolean;
  lot: boolean;
  lotDims: boolean;
  road: boolean;
  grid: boolean;
  north: boolean;
  scaleBar: boolean;
}

export interface BlueprintOptions {
  paper: Paper;
  orientation: 'auto' | 'portrait' | 'landscape';
  /** Skala 1:n; 0 = otomatis (terbesar yang muat). */
  scale: number;
  unit: LenUnit;
  /** Indeks lantai yang dicetak. */
  storeys: number[];
  /** false = hitam-putih (hemat tinta). */
  color: boolean;
  show: BlueprintShow;
  pages: { rooms: boolean; openings: boolean; view3d: boolean };
  title: string;
  owner: string;
  author: string;
  date: string;
  notes: string;
}

export const PAPERS: Record<Paper, [number, number]> = { A4: [297, 210], A3: [420, 297], A2: [594, 420], A1: [841, 594] };
export const SCALES = [20, 25, 50, 75, 100, 125, 150, 200, 250, 300, 400, 500, 750, 1000];

export function defaultBlueprintOptions(plan: Plan): BlueprintOptions {
  return {
    paper: 'A3',
    orientation: 'auto',
    scale: 0,
    unit: 'cm',
    storeys: plan.storeys.map((_, i) => i),
    color: false,
    show: {
      roomNames: true,
      roomAreas: true,
      roomSizes: true,
      floorInfo: false,
      dimsRoom: true,
      dimsOverall: true,
      dimsWall: true,
      openingTags: true,
      doorSwing: true,
      furniture: false,
      furnitureLabels: false,
      stairs: true,
      voids: true,
      lot: true,
      lotDims: true,
      road: false,
      grid: false,
      north: true,
      scaleBar: true,
    },
    pages: { rooms: true, openings: true, view3d: false },
    title: plan.meta.name || 'Rumah',
    owner: '',
    author: '',
    date: new Date().toLocaleDateString(getLang() === 'en' ? 'en-GB' : 'id-ID', { day: 'numeric', month: 'long', year: 'numeric' }),
    notes: '',
  };
}

export interface Blueprint {
  pages: Page[];
  scale: number;
  landscape: boolean;
  warnings: string[];
}

// ---------------------------------------------------------------- format

export function fmtLen(cm: number, u: LenUnit): string {
  if (u === 'm') return (Math.round(cm) / 100).toFixed(2).replace('.', ',');
  if (u === 'mm') return String(Math.round(cm * 10));
  return fmtCm(cm);
}

const fmtLevel = (cm: number, u: LenUnit) => (Math.abs(cm) < 0.05 ? '±0' : `${cm > 0 ? '+' : '-'}${fmtLen(Math.abs(cm), u)}`);

const unitWord = (u: LenUnit) => (u === 'm' ? 'meter (m)' : u === 'mm' ? 'milimeter (mm)' : 'sentimeter (cm)');

// ---------------------------------------------------------------- warna & garis

interface Ink {
  wall: string;
  fence: string;
  line: string;
  thin: string;
  dim: string;
  room: (r: Room) => string;
}

const ROOM_TINT: Record<string, string> = {
  kamar: '#f1e8d6',
  ruang_bersama: '#f1e8d6',
  dapur_servis: '#e3ece9',
  km_wc: '#dde9f1',
  tangga: '#ece3d6',
  luar: '#e8e6e1',
  sumur_cahaya: '#e2eedb',
};

function inkOf(color: boolean): Ink {
  return {
    wall: color ? '#3b3b3b' : '#1a1a1a',
    fence: color ? '#9a8f80' : '#b0b0b0',
    line: '#000000',
    thin: '#444444',
    dim: color ? '#1d4e89' : '#000000',
    room: (r) => (color ? (r.floor?.color ?? ROOM_TINT[r.type] ?? '#f1e8d6') : r.type === 'luar' ? '#f3f3f3' : '#ffffff'),
  };
}

// ---------------------------------------------------------------- kode pintu/jendela

const PREFIX: Partial<Record<Opening['type'], string>> = {
  pintu: 'P',
  pintu_lipat: 'PL',
  pintu_geser: 'PG',
  pintu_geser_biasa: 'PG',
  jendela: 'J',
  ventilasi: 'BV',
  roster: 'R',
  glass_block: 'GB',
  bukaan: 'B',
  exhaust: 'EF',
};
const PREFIX_ORDER = ['P', 'PL', 'PG', 'J', 'BV', 'R', 'GB', 'B', 'EF'];

export interface OpeningCode {
  code: string;
  sample: Opening;
  count: number;
  /** Lokasi: "Lt 1 · Kamar 1 / Dapur". */
  where: string[];
}

/** Kode kusen: bukaan dengan jenis & ukuran sama mendapat kode yang sama (P1, J1, …), urut lintas lantai. */
export function openingCodes(plan: Plan, storeys: number[]): { byId: Map<string, string>; list: OpeningCode[] } {
  const groups = new Map<string, { prefix: string; ops: { op: Opening; where: string }[] }>();
  for (const si of storeys) {
    const sp = storeyPlan(plan, si);
    const sname = plan.storeys[si]?.name ?? `Lantai ${si + 1}`;
    for (const op of sp.openings) {
      const prefix = PREFIX[op.type];
      if (!prefix) continue;
      const key = [prefix, op.type, Math.round(op.width), Math.round(op.head - op.sill), Math.round(op.sill), op.leaves, op.transom ? `${op.transom.kind}${op.transom.height}` : ''].join('|');
      const g = groups.get(key) ?? { prefix, ops: [] };
      const rooms = sp.rooms.filter((r) => roomHasWall(sp, r, op.wallId)).map((r) => r.name);
      g.ops.push({ op, where: `${sname}${rooms.length ? ` · ${rooms.join(' / ')}` : ''}` });
      groups.set(key, g);
    }
  }
  const sorted = [...groups.values()].sort(
    (a, b) =>
      PREFIX_ORDER.indexOf(a.prefix) - PREFIX_ORDER.indexOf(b.prefix) ||
      b.ops[0].op.width - a.ops[0].op.width ||
      b.ops[0].op.head - b.ops[0].op.sill - (a.ops[0].op.head - a.ops[0].op.sill),
  );
  const seq = new Map<string, number>();
  const byId = new Map<string, string>();
  const list: OpeningCode[] = [];
  for (const g of sorted) {
    const n = (seq.get(g.prefix) ?? 0) + 1;
    seq.set(g.prefix, n);
    const code = `${g.prefix}${n}`;
    g.ops.forEach((x) => byId.set(x.op.id, code));
    list.push({ code, sample: g.ops[0].op, count: g.ops.length, where: [...new Set(g.ops.map((x) => x.where))] });
  }
  return { byId, list };
}

function roomHasWall(plan: Plan, r: Room, wallId: string): boolean {
  const w = plan.walls.find((x) => x.id === wallId);
  if (!w) return false;
  const ids = r.nodeIds;
  for (let i = 0; i < ids.length; i++) {
    const a = ids[i];
    const b = ids[(i + 1) % ids.length];
    if ((w.nodeA === a && w.nodeB === b) || (w.nodeA === b && w.nodeB === a)) return true;
  }
  return false;
}

// ---------------------------------------------------------------- simbol perabot (SVG → primitif)

interface Prim {
  tag: string;
  cls: string;
  a: Record<string, string>;
  flip: boolean;
}

/** Urai simbol perabot (subset SVG dari furnitureSymbol). */
export function parseSymbol(svg: string): Prim[] {
  const out: Prim[] = [];
  const stack: boolean[] = [];
  let flip = false;
  const re = /<(\/?)([a-z]+)([^>]*?)(\/?)>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(svg))) {
    const [, close, tag, attrs, self] = m;
    if (tag === 'g') {
      if (close) flip = stack.pop() ?? false;
      else {
        stack.push(flip);
        if (/scale\(\s*-1\s*,\s*1\s*\)/.test(attrs)) flip = !flip;
        if (self) flip = stack.pop() ?? false;
      }
      continue;
    }
    if (close) continue;
    const a: Record<string, string> = {};
    for (const am of attrs.matchAll(/([a-z-]+)="([^"]*)"/g)) a[am[1]] = am[2];
    out.push({ tag, cls: a.class ?? '', a, flip });
  }
  return out;
}

const FZ = ['#7fb865', '#d8d1c1', '#bdb8ae', '#b98a5e', '#eceae4', '#c69d97', '#b0a99b'];

function symbolStyle(cls: string, color: boolean, furnColor?: string): Style | null {
  const has = (c: string) => cls.split(/\s+/).includes(c);
  const thin = 0.13;
  if (has('fu-zone')) {
    const m = /fz-(\d)/.exec(cls);
    return { fill: color && m ? FZ[Number(m[1])] : '#f4f4f4', stroke: '#888888', width: thin, dash: [1.2, 0.8] };
  }
  if (has('fz-mark') || has('fz-line')) return { stroke: '#9a9a9a', width: 0.08 };
  if (has('fz-dot')) return { fill: '#a8a8a8' };
  if (has('fu-body')) return { fill: color && furnColor ? furnColor : '#ffffff', stroke: '#333333', width: 0.18 };
  if (has('fu-dark')) return { fill: color ? '#9b8f80' : '#c4c4c4', stroke: '#333333', width: thin };
  if (has('fu-soft')) return { fill: '#ffffff', stroke: '#555555', width: thin };
  if (has('fu-water')) return { fill: color ? '#d9ecf6' : '#f0f0f0', stroke: '#555555', width: thin };
  if (has('fu-line')) return { stroke: '#555555', width: thin };
  if (has('fu-dash')) return { stroke: '#555555', width: thin, dash: [1, 0.7] };
  if (has('fu-glass')) return { stroke: color ? '#4a86a8' : '#555555', width: 0.3 };
  if (has('fu-front')) return { fill: '#8a8a8a' };
  if (has('fu-leaf')) return { fill: color ? '#a9cf98' : '#dddddd', stroke: '#555555', width: thin };
  if (has('fu-wc')) return { fill: color ? '#e8f3f9' : null, stroke: '#444444', width: thin, dash: [1.2, 0.7] };
  if (has('fu-wc-door')) return { stroke: '#000000', width: 0.45 };
  if (has('fu-walk')) return { stroke: '#000000', width: 0.2 };
  if (has('fu-walk-dot') || has('fu-walk-head')) return { fill: '#000000' };
  return { stroke: '#555555', width: thin };
}

// ---------------------------------------------------------------- halaman

const FRAME = { l: 15, t: 10, r: 10, b: 10 };
const TB = 27; // tinggi kop gambar

interface Sheet {
  page: Page;
  /** Area gambar (mm). */
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

function newSheet(w: number, h: number, title: string): Sheet {
  const page = new Page(w, h, title);
  return { page, x0: FRAME.l + 4, y0: FRAME.t + 4, x1: w - FRAME.r - 4, y1: h - FRAME.b - TB - 4 };
}

/** Potong teks agar muat lebar (perkecil huruf sampai min, lalu elipsis). */
function fitText(s: string, maxW: number, size: number, min: number, bold = false): { text: string; size: number } {
  let sz = size;
  while (sz > min && textWidth(s, sz, bold) > maxW) sz -= 0.1;
  if (textWidth(s, sz, bold) <= maxW) return { text: s, size: sz };
  let t = s;
  while (t.length > 1 && textWidth(t + '…', sz, bold) > maxW) t = t.slice(0, -1);
  return { text: t + '…', size: sz };
}

/** Bungkus teks per kata ke beberapa baris selebar maxW. */
function wrap(s: string, maxW: number, size: number): string[] {
  const lines: string[] = [];
  for (const para of s.split(/\n/)) {
    let cur = '';
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const t = cur ? `${cur} ${word}` : word;
      if (textWidth(t, size) > maxW && cur) {
        lines.push(cur);
        cur = word;
      } else cur = t;
    }
    lines.push(cur);
  }
  return lines;
}

/** Bingkai + kop gambar. */
function titleBlock(sh: Sheet, o: BlueprintOptions, sheetTitle: string, scaleTxt: string, n: number, total: number) {
  const p = sh.page;
  const L = FRAME.l;
  const T = FRAME.t;
  const R = p.w - FRAME.r;
  const B = p.h - FRAME.b;
  p.rect(L, T, R - L, B - T, { stroke: '#000000', width: 0.5 });
  const y = B - TB;
  p.line({ x: L, y }, { x: R, y }, { stroke: '#000000', width: 0.35 });
  const W = R - L;
  const fr = [0.27, 0.3, 0.19, 0.12, 0.12];
  const xs = [L];
  fr.forEach((f) => xs.push(xs[xs.length - 1] + f * W));
  for (let i = 1; i < xs.length - 1; i++) p.line({ x: xs[i], y }, { x: xs[i], y: B }, { stroke: '#000000', width: 0.25 });
  const cap = (i: number, t: string) => p.text(xs[i] + 2, y + 3.6, t, { size: 1.9, color: '#555555' });
  const cw = (i: number) => xs[i + 1] - xs[i] - 4;
  // 0: proyek
  cap(0, 'PROYEK');
  const t = fitText(o.title || 'Rumah', cw(0), 4.2, 2.4, true);
  p.text(xs[0] + 2, y + 10, t.text, { size: t.size, bold: true });
  const lines = [o.owner && `Pemilik: ${o.owner}`, o.author && `Digambar: ${o.author}`].filter(Boolean) as string[];
  lines.forEach((ln, i) => {
    const f = fitText(ln, cw(0), 2.3, 1.6);
    p.text(xs[0] + 2, y + 15.5 + i * 3.4, f.text, { size: f.size });
  });
  // 1: catatan
  cap(1, 'CATATAN');
  const auto = tr(`Satuan ukuran: ${unitWord(o.unit)}, kecuali disebut lain. Ukuran dalam ruangan = jarak bersih antar muka tembok; rantai ukuran luar = jarak as tembok & total muka luar. Cek ulang di lapangan sebelum pelaksanaan.`);
  const nl = wrap(o.notes ? `${o.notes}\n${auto}` : auto, cw(1), 1.75);
  nl.slice(0, 7).forEach((ln, i) => p.text(xs[1] + 2, y + 7 + i * 2.55, i === 6 && nl.length > 7 ? ln + ' …' : ln, { size: 1.75 }));
  // 2: judul gambar
  cap(2, 'GAMBAR');
  const st = fitText(sheetTitle, cw(2), 3.6, 2, true);
  p.text(xs[2] + 2, y + 12, st.text, { size: st.size, bold: true });
  // 3: skala
  cap(3, 'SKALA');
  p.text(xs[3] + 2, y + 12, scaleTxt, { size: 3.4, bold: true });
  p.text(xs[3] + 2, y + 18, `Satuan: ${o.unit}`, { size: 2.2 });
  p.text(xs[3] + 2, y + 23, `Kertas: ${o.paper}`, { size: 2.2 });
  // 4: tanggal & lembar
  cap(4, 'TANGGAL / LEMBAR');
  const d = fitText(o.date, cw(4), 2.4, 1.6);
  p.text(xs[4] + 2, y + 10, d.text, { size: d.size });
  p.text(xs[4] + 2, y + 20, `${n} / ${total}`, { size: 4, bold: true });
}

// ---------------------------------------------------------------- denah

interface View {
  k: number; // mm per cm
  ox: number;
  oy: number;
}

const T = (v: View, p: V): P2 => ({ x: v.ox + p.x * v.k, y: v.oy - p.y * v.k });

/** Kotak pembungkus isi denah yang dicetak (cm). */
function extents(plan: Plan, o: BlueprintOptions): { x0: number; y0: number; x1: number; y1: number } | null {
  const pts: V[] = [];
  for (const si of o.storeys) {
    const sp = storeyPlan(plan, si);
    for (const w of sp.walls) {
      try {
        const [a, b] = wallEnds(sp, w);
        const t = w.thickness / 2 + 1;
        pts.push({ x: a.x - t, y: a.y - t }, { x: a.x + t, y: a.y + t }, { x: b.x - t, y: b.y - t }, { x: b.x + t, y: b.y + t });
      } catch {
        /* tembok rusak dilewati */
      }
    }
    for (const f of sp.furniture) if ((f.type === 'tangga' ? o.show.stairs : o.show.furniture) || f.type === 'zona_lantai') pts.push(...furnitureCorners(f));
  }
  if (o.show.lot) pts.push(...plan.lot.polygon.map(([x, y]) => ({ x, y })));
  if (o.show.road && plan.road) {
    const rg = roadGeom(plan);
    if (rg) pts.push(...rg.road.map((p) => ({ x: p.x, y: p.y })));
  }
  if (!pts.length) return null;
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
}

/** Ruang kertas di tepi gambar (mm): rantai ukuran kiri & bawah, judul di atas. */
function pads(o: BlueprintOptions) {
  const dim = o.show.dimsOverall ? 22 : 8;
  const lot = o.show.lot && o.show.lotDims ? (o.show.dimsOverall ? 28 : 11) : 0;
  return { l: Math.max(dim, lot), b: Math.max(dim, lot), t: Math.max(14, lot), r: Math.max(8, lot) };
}

function dimLine(p: Page, a: P2, b: P2, off: number, label: string, ink: Ink, size = 2.1, ext = true) {
  const d = { x: b.x - a.x, y: b.y - a.y };
  const len = Math.hypot(d.x, d.y);
  if (len < 0.5) return;
  const u = { x: d.x / len, y: d.y / len };
  const nrm = { x: u.y, y: -u.x }; // kiri arah garis (di kertas)
  const o = { x: nrm.x * off, y: nrm.y * off };
  const A = { x: a.x + o.x, y: a.y + o.y };
  const Bp = { x: b.x + o.x, y: b.y + o.y };
  const st: Style = { stroke: ink.dim, width: 0.13 };
  p.line(A, Bp, st);
  if (ext) {
    const sgn = Math.sign(off) || 1;
    const g = { x: nrm.x * sgn, y: nrm.y * sgn };
    p.line({ x: a.x + g.x * 1, y: a.y + g.y * 1 }, { x: A.x + g.x * 1.2, y: A.y + g.y * 1.2 }, st);
    p.line({ x: b.x + g.x * 1, y: b.y + g.y * 1 }, { x: Bp.x + g.x * 1.2, y: Bp.y + g.y * 1.2 }, st);
  }
  // Tanda miring 45° di kedua ujung.
  const tk = { x: (u.x + nrm.x) * 0.75, y: (u.y + nrm.y) * 0.75 };
  for (const q of [A, Bp]) p.line({ x: q.x - tk.x, y: q.y - tk.y }, { x: q.x + tk.x, y: q.y + tk.y }, { stroke: ink.dim, width: 0.3 });
  // Teks di atas garis, selalu terbaca (sudut −90..90).
  let ang = (Math.atan2(u.y, u.x) * 180) / Math.PI;
  if (ang > 90.5) ang -= 180;
  if (ang <= -89.5) ang += 180;
  const r = (ang * Math.PI) / 180;
  const up = { x: Math.sin(r), y: -Math.cos(r) }; // "atas" teks di kertas
  let sz = size;
  while (sz > 1.5 && textWidth(label, sz) > len - 1) sz -= 0.1;
  const fits = textWidth(label, sz) <= len - 0.5;
  const lift = fits ? 0.8 : 0.8 + sz * 1.1;
  const m = { x: (A.x + Bp.x) / 2 + up.x * lift, y: (A.y + Bp.y) / 2 + up.y * lift };
  p.text(m.x, m.y, label, { size: sz, anchor: 'middle', angle: ang, color: ink.dim });
}

function planPage(plan: Plan, si: number, o: BlueprintOptions, sh: Sheet, v: View, codes: Map<string, string>) {
  const p = sh.page;
  const ink = inkOf(o.color);
  const sp = storeyPlan(plan, si);
  const S = o.show;
  p.clip(sh.x0, sh.y0, sh.x1 - sh.x0, sh.y1 - sh.y0);

  // Grid 1 m.
  if (S.grid) {
    const step = 100;
    const xa = Math.floor((sh.x0 - v.ox) / v.k / step) * step;
    const xb = (sh.x1 - v.ox) / v.k;
    for (let x = xa; x <= xb; x += step) {
      const X = v.ox + x * v.k;
      p.line({ x: X, y: sh.y0 }, { x: X, y: sh.y1 }, { stroke: '#e3e3e3', width: 0.08 });
    }
    const ya = Math.floor((v.oy - sh.y1) / v.k / step) * step;
    const yb = (v.oy - sh.y0) / v.k;
    for (let y = ya; y <= yb; y += step) {
      const Y = v.oy - y * v.k;
      p.line({ x: sh.x0, y: Y }, { x: sh.x1, y: Y }, { stroke: '#e3e3e3', width: 0.08 });
    }
  }

  // Jalan.
  if (S.road && plan.road) {
    const rg = roadGeom(plan);
    if (rg) {
      const P = (ps: { x: number; y: number }[]) => ps.map((q) => T(v, q));
      if (rg.shoulder) p.poly(P(rg.shoulder), { fill: '#eeeeee', stroke: '#999999', width: 0.1 });
      p.poly(P(rg.road), { fill: o.color ? '#c9c9c9' : '#dcdcdc', stroke: '#777777', width: 0.15 });
      p.line(T(v, rg.center[0]), T(v, rg.center[1]), { stroke: '#ffffff', width: 0.35, dash: [3, 2] });
      const c = add(rg.mid, scale(rg.n, plan.road.gap + plan.road.width / 2));
      const pc = T(v, c);
      const dir = T(v, add(c, rg.t));
      let ang = (Math.atan2(dir.y - pc.y, dir.x - pc.x) * 180) / Math.PI;
      if (ang > 90.5) ang -= 180;
      if (ang <= -89.5) ang += 180;
      p.text(pc.x, pc.y, `JALAN · lebar ${fmtLen(plan.road.width, o.unit)}`, { size: 2.4, anchor: 'middle', baseline: 'middle', angle: ang, bold: true, color: '#555555' });
    }
  }

  // Kavling.
  const lot = plan.lot.polygon.map(([x, y]) => ({ x, y }));
  if (S.lot && lot.length >= 3) {
    const lp = lot.map((q) => T(v, q));
    p.poly(lp, { stroke: '#555555', width: 0.3, dash: [5, 1.2, 0.6, 1.2] });
    if (S.lotDims) {
      const ccw = polygonArea(lot) > 0 && signed(lot) > 0;
      for (let i = 0; i < lot.length; i++) {
        const a = lot[i];
        const b = lot[(i + 1) % lot.length];
        const len = Math.hypot(b.x - a.x, b.y - a.y);
        if (len * v.k < 6) continue;
        // Luar kavling = kanan arah sisi bila berlawanan jarum jam.
        const A = T(v, a);
        const Bq = T(v, b);
        const off = S.dimsOverall ? 22 : 5;
        dimLine(p, A, Bq, ccw ? -off : off, fmtLen(len, o.unit), { ...ink, dim: '#555555' }, 2, true);
      }
    }
  }

  // Ruangan.
  const map = edgeWallMap(sp);
  const inner = new Map(sp.rooms.map((r) => [r.id, roomInnerPolygon(sp, r, map)]));
  for (const r of sp.rooms) {
    const poly = inner.get(r.id)!;
    if (poly.length >= 3) p.poly(poly.map((q) => T(v, q)), { fill: ink.room(r) });
  }

  // Void tangga dari lantai bawah (lantai ini berlubang).
  if (S.voids && si > 0) {
    for (const vd of stairVoids(storeyPlan(plan, si - 1))) {
      const pp = vd.outline.map((q) => T(v, q));
      p.poly(pp, { fill: '#ffffff', stroke: '#000000', width: 0.2, dash: [1.5, 1] });
      const xs = pp.map((q) => q.x);
      const ys = pp.map((q) => q.y);
      const c = { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
      p.line({ x: Math.min(...xs), y: Math.min(...ys) }, { x: Math.max(...xs), y: Math.max(...ys) }, { stroke: '#777777', width: 0.1 });
      p.line({ x: Math.min(...xs), y: Math.max(...ys) }, { x: Math.max(...xs), y: Math.min(...ys) }, { stroke: '#777777', width: 0.1 });
      p.text(c.x, c.y, 'VOID', { size: 2.4, anchor: 'middle', baseline: 'middle', bold: true });
    }
  }

  // Perabot & tangga (zona lantai paling bawah, di bawah tembok).
  const furn = [...sp.furniture]
    .filter((f) => (f.type === 'tangga' ? S.stairs : S.furniture))
    .sort((a, b) => Number(b.type === 'zona_lantai') - Number(a.type === 'zona_lantai'));
  for (const f of furn) drawFurniture(p, f, v, o.color);

  // Tembok.
  const layouts: WallLayout[] = [];
  for (const w of sp.walls) {
    let a: V, b: V;
    try {
      [a, b] = wallEnds(sp, w);
    } catch {
      continue;
    }
    if (w.kind === 'separator') {
      p.line(T(v, a), T(v, b), { stroke: '#777777', width: 0.2, dash: [1.5, 1] });
      continue;
    }
    const L = wallLayout(sp, w);
    layouts.push(L);
    const h = w.thickness / 2;
    for (const [u0, u1] of L.solids) {
      const q = [
        add(add(L.a, scale(L.dir, u0)), scale(L.n, -h)),
        add(add(L.a, scale(L.dir, u1)), scale(L.n, -h)),
        add(add(L.a, scale(L.dir, u1)), scale(L.n, h)),
        add(add(L.a, scale(L.dir, u0)), scale(L.n, h)),
      ].map((x) => T(v, x));
      p.poly(q, w.kind === 'fence' ? { fill: ink.fence, stroke: '#555555', width: 0.1 } : { fill: ink.wall });
    }
  }

  // Bukaan.
  for (const L of layouts) {
    const high = (x: WallLayout['ops'][number]) =>
      x.op.type !== 'lekukan' && L.ops.some((y) => y !== x && y.op.type !== 'lekukan' && y.s < x.e - 0.01 && x.s < y.e - 0.01 && y.op.sill < x.op.sill);
    for (const x of [...L.ops].sort((a, b) => Number(high(a)) - Number(high(b)))) drawOpening(p, v, L, x, high(x), S.doorSwing, ink);
  }

  // Label perabot.
  if (S.furnitureLabels) {
    for (const f of furn) {
      if (f.type === 'zona_lantai') continue;
      const c = T(v, f);
      const ft = fitText(f.name, Math.min(f.width, f.depth) * v.k * 1.4, 1.8, 1.3);
      if (textWidth(ft.text, ft.size) > 3) p.text(c.x, c.y, ft.text, { size: ft.size, anchor: 'middle', baseline: 'middle', color: '#333333' });
    }
  }

  // Label ruangan.
  for (const r of sp.rooms) {
    const poly = inner.get(r.id)!;
    if (poly.length < 3) continue;
    const pp = poly.map((q) => T(v, q));
    const xs = pp.map((q) => q.x);
    const ys = pp.map((q) => q.y);
    // Sisakan tepi untuk garis ukur dalam ruangan.
    const inset = S.dimsRoom ? 7 : 1;
    const bw = Math.max(...xs) - Math.min(...xs) - 2 * inset;
    const bh = Math.max(...ys) - Math.min(...ys) - (S.dimsRoom ? 9 : 0);
    if (bw < 6 || bh < 4) continue;
    const c = T(v, centroid(poly));
    const lines: { t: string; size: number; bold?: boolean }[] = [];
    if (S.roomNames) lines.push({ t: r.name.toUpperCase(), size: 2.8, bold: true });
    if (S.roomSizes) {
      const mx = poly.map((q) => q.x);
      const my = poly.map((q) => q.y);
      lines.push({ t: `${fmtLen(Math.max(...mx) - Math.min(...mx), o.unit)} × ${fmtLen(Math.max(...my) - Math.min(...my), o.unit)}`, size: 2.1 });
    }
    if (S.roomAreas) lines.push({ t: `${fmtArea(polygonArea(poly))} m²`, size: 2.1 });
    if (S.floorInfo) {
      const mat = r.floor ? (FLOOR_MATERIALS.find((m) => m.value === r.floor!.material)?.label ?? '') : '';
      lines.push({ t: `Lt. ${fmtLevel(r.floorLevel, o.unit)}${mat ? ` · ${mat}` : ''}`, size: 1.8 });
      if (r.roof !== 'dak') lines.push({ t: r.roof === 'kanopi' ? 'kanopi bening' : 'atap terbuka', size: 1.7 });
    }
    const fitted = lines.map((ln) => ({ ...fitText(ln.t, bw, ln.size, 1.4, ln.bold), bold: ln.bold }));
    const total = fitted.reduce((s, ln) => s + ln.size * 1.3, 0);
    if (total > bh) fitted.splice(Math.max(1, Math.floor((bh / total) * fitted.length)));
    let y = c.y - fitted.reduce((s, ln) => s + ln.size * 1.3, 0) / 2;
    for (const ln of fitted) {
      y += ln.size * 1.3;
      p.text(c.x, y - ln.size * 0.3, ln.text, { size: ln.size, anchor: 'middle', bold: ln.bold });
    }
  }

  // Ukuran dalam ruangan (sisi bersih).
  const inRoom = new Set<string>();
  for (const r of sp.rooms) {
    for (const sd of roomSides(sp, r)) {
      if (!sd.wallIds.length) continue;
      sd.wallIds.forEach((id) => inRoom.add(id));
      if (!S.dimsRoom || sd.length * v.k < 7) continue;
      // Garis ukur di sisi dalam ruangan (offset positif dimLine = kiri arah garis, sama dengan kiri di denah).
      const poly = inner.get(r.id)!;
      const probe = add(lerp(sd.innerA, sd.innerB, 0.5), scale(left(norm(sub(sd.innerB, sd.innerA))), 3 / v.k));
      const off = pointInPolygon(probe, poly) ? 3 : -3;
      dimLine(p, T(v, sd.innerA), T(v, sd.innerB), off, fmtLen(sd.length, o.unit), ink, 2, false);
    }
  }
  // Tembok lepas (tidak membatasi ruangan, mis. pagar).
  if (S.dimsWall) {
    for (const L of layouts) {
      if (inRoom.has(L.wall.id) || L.length * v.k < 7) continue;
      const off = (L.wall.thickness / 2) * v.k + 2.5;
      dimLine(p, T(v, L.a), T(v, L.b), off, fmtLen(L.length, o.unit), ink, 2, false);
    }
  }

  // Rantai ukuran luar: as tembok & total muka luar (bawah dan kiri).
  if (S.dimsOverall) overallDims(p, v, layouts, o, ink);

  // Kode pintu/jendela.
  if (S.openingTags) {
    for (const L of layouts) {
      for (const x of L.ops) {
        const code = codes.get(x.op.id);
        if (!code) continue;
        const sg = x.op.swing.side === 'left' ? 1 : -1;
        const h = L.wall.thickness / 2;
        const u = (x.s + x.e) / 2;
        const at = add(add(L.a, scale(L.dir, u)), scale(L.n, -sg * (h + 4.5 / v.k)));
        const c = T(v, at);
        const tw = textWidth(code, 1.9, true) + 1.6;
        p.rect(c.x - tw / 2, c.y - 1.5, tw, 3, { fill: '#ffffff', stroke: '#000000', width: 0.15 });
        p.text(c.x, c.y, code, { size: 1.9, anchor: 'middle', baseline: 'middle', bold: true });
      }
    }
  }
  p.unclip();
}

const signed = (p: V[]) => {
  let s = 0;
  for (let i = 0; i < p.length; i++) {
    const a = p[i];
    const b = p[(i + 1) % p.length];
    s += a.x * b.y - b.x * a.y;
  }
  return s / 2;
};

function overallDims(p: Page, v: View, layouts: WallLayout[], o: BlueprintOptions, ink: Ink) {
  const ws = layouts.filter((L) => L.wall.kind !== 'fence');
  if (!ws.length) return;
  const xs: number[] = [];
  const ys: number[] = [];
  let x0 = Infinity,
    x1 = -Infinity,
    y0 = Infinity,
    y1 = -Infinity;
  for (const L of ws) {
    const h = L.wall.thickness / 2;
    for (const q of [L.a, L.b]) {
      xs.push(q.x);
      ys.push(q.y);
      x0 = Math.min(x0, q.x - h);
      x1 = Math.max(x1, q.x + h);
      y0 = Math.min(y0, q.y - h);
      y1 = Math.max(y1, q.y + h);
    }
  }
  const uniq = (a: number[]) => {
    const s = [...a].sort((p1, p2) => p1 - p2);
    return s.filter((x, i) => i === 0 || x - s[i - 1] > 1);
  };
  const ux = uniq(xs);
  const uy = uniq(ys);
  // Bawah: garis ukur sejajar x, di bawah muka luar terbawah.
  const yb = T(v, { x: 0, y: y0 }).y;
  const xl = T(v, { x: x0, y: 0 }).x;
  const chainX = (vals: number[], offset: number) => {
    for (let i = 0; i + 1 < vals.length; i++) {
      const a = { x: T(v, { x: vals[i], y: 0 }).x, y: yb };
      const b = { x: T(v, { x: vals[i + 1], y: 0 }).x, y: yb };
      dimLine(p, b, a, offset, fmtLen(vals[i + 1] - vals[i], o.unit), ink, 2.1);
    }
  };
  const chainY = (vals: number[], offset: number) => {
    for (let i = 0; i + 1 < vals.length; i++) {
      const a = { x: xl, y: T(v, { x: 0, y: vals[i] }).y };
      const b = { x: xl, y: T(v, { x: 0, y: vals[i + 1] }).y };
      dimLine(p, a, b, offset, fmtLen(vals[i + 1] - vals[i], o.unit), ink, 2.1);
    }
  };
  // dimLine: offset positif = kiri arah garis di kertas. Bawah: arah kanan→kiri, kiri = bawah. Kiri: arah bawah→atas, kiri = kiri.
  if (ux.length > 2) chainX(ux, 7);
  chainX([x0, x1], ux.length > 2 ? 14 : 7);
  if (uy.length > 2) chainY(uy, 7);
  chainY([y0, y1], uy.length > 2 ? 14 : 7);
}

function drawOpening(p: Page, v: View, L: WallLayout, o: WallLayout['ops'][number], stackedHigh: boolean, swing: boolean, ink: Ink) {
  const { op } = o;
  const h = L.wall.thickness / 2;
  const at = (u: number, w: number) => T(v, add(add(L.a, scale(L.dir, u)), scale(L.n, w)));
  const ln = (a: P2, b: P2, width = 0.18, dash?: number[]) => p.line(a, b, { stroke: ink.line, width, dash });
  const rect = [at(o.s, -h), at(o.e, -h), at(o.e, h), at(o.s, h)];
  const w = o.e - o.s;
  if (stackedHigh) {
    const g = 0.6 / v.k;
    p.poly([at(o.s, -h - g), at(o.e, -h - g), at(o.e, h + g), at(o.s, h + g)], { stroke: ink.line, width: 0.13, dash: [1, 0.7] });
    return;
  }
  const sg = op.swing.side === 'left' ? 1 : -1;
  const face = sg * h;
  if (op.type === 'lekukan') {
    const r = recessOf(op);
    const v0 = r.mode === 'masuk' ? face - sg * r.depth : face;
    const v1 = r.mode === 'masuk' ? face : face + sg * r.depth;
    p.poly([at(o.s, v0), at(o.e, v0), at(o.e, v1), at(o.s, v1)], r.mode === 'masuk' ? { fill: '#ffffff', stroke: ink.thin, width: 0.13 } : { fill: ink.wall });
    return;
  }
  const white = { fill: '#ffffff', stroke: ink.line, width: 0.18 };
  switch (op.type) {
    case 'jendela': {
      p.poly(rect, white);
      ln(at(o.s, -h / 3), at(o.e, -h / 3), 0.13);
      ln(at(o.s, h / 3), at(o.e, h / 3), 0.13);
      const k = Math.max(1, op.leaves);
      for (let i = 1; i < k; i++) ln(at(o.s + (w * i) / k, -h / 3), at(o.s + (w * i) / k, h / 3), 0.13);
      break;
    }
    case 'exhaust':
      p.poly(rect, white);
      ln(at(o.s, -h), at(o.e, h), 0.13);
      ln(at(o.s, h), at(o.e, -h), 0.13);
      break;
    case 'roster': {
      p.poly(rect, { fill: '#e6e6e6', stroke: ink.line, width: 0.18 });
      const m = Math.max(1, Math.round(w / 20));
      for (let i = 1; i < m; i++) ln(at(o.s + (w * i) / m, -h), at(o.s + (w * i) / m, h), 0.1);
      break;
    }
    case 'ventilasi': {
      p.poly(rect, white);
      const m = Math.max(2, Math.round(w / 8));
      for (let i = 0; i < m; i++) {
        const u = o.s + ((i + 0.5) * w) / m;
        ln(at(u - w / m / 2, -h), at(u + w / m / 2, h), 0.1);
      }
      break;
    }
    case 'glass_block': {
      p.poly(rect, white);
      const m = Math.max(1, Math.round(w / 20));
      for (let i = 1; i < m; i++) ln(at(o.s + (w * i) / m, -h), at(o.s + (w * i) / m, h), 0.1);
      ln(at(o.s, 0), at(o.e, 0), 0.1);
      break;
    }
    case 'bukaan':
      ln(at(o.s, -h), at(o.s, h), 0.13);
      ln(at(o.e, -h), at(o.e, h), 0.13);
      break;
    case 'pintu_geser':
    case 'pintu_geser_biasa': {
      ln(at(o.s, -h), at(o.s, h), 0.25);
      ln(at(o.e, -h), at(o.e, h), 0.25);
      const solid = op.type === 'pintu_geser_biasa';
      const st: Style = { fill: solid ? '#bdbdbd' : '#ffffff', stroke: ink.line, width: 0.15 };
      const kk = Math.max(1, Math.min(4, Math.round(op.leaves)));
      if (solid && kk === 1) {
        p.poly([at(o.s - 3, face + sg * 1), at(o.e + 3, face + sg * 1), at(o.e + 3, face + sg * 4), at(o.s - 3, face + sg * 4)], st);
        if (swing) {
          const toA = op.swing.hinge === 'A';
          ln(at(toA ? o.s - w : o.s - 3, face + sg * 5.5), at(toA ? o.e + 3 : o.e + w, face + sg * 5.5), 0.1, [1, 0.7]);
        }
        break;
      }
      const k = Math.max(2, kk);
      const ov = Math.min(5, w / k / 4);
      const pw = (w + (k - 1) * ov) / k;
      const t1 = Math.max(1, h * 0.35);
      const mid = sg * h * 0.25;
      for (let i = 0; i < k; i++) {
        const u0 = o.s + i * (pw - ov);
        const vv = mid + (i % 2 ? t1 : -t1) * 0.6;
        p.poly([at(u0, vv - 1.2), at(u0 + pw, vv - 1.2), at(u0 + pw, vv + 1.2), at(u0, vv + 1.2)], st);
      }
      break;
    }
    case 'pintu':
    case 'pintu_lipat': {
      ln(at(o.s, -h), at(o.s, h), 0.25);
      ln(at(o.e, -h), at(o.e, h), 0.25);
      const arc = (hu: number, ou: number, r: number) => {
        const dirU = Math.sign(ou - hu);
        if (swing) {
          const ps: P2[] = [];
          for (let i = 0; i <= 16; i++) {
            const th = (i / 16) * (Math.PI / 2);
            ps.push(at(hu + dirU * r * Math.cos(th), face + sg * r * Math.sin(th)));
          }
          p.path(ps, false, { stroke: ink.thin, width: 0.1 });
          p.line(at(hu, face), at(hu, face + sg * r), { stroke: ink.line, width: 0.3 });
        } else ln(at(hu, face), at(hu + dirU * r, face), 0.25);
      };
      if (op.type === 'pintu') {
        if (op.leaves >= 2) {
          arc(o.s, o.e, w / 2);
          arc(o.e, o.s, w / 2);
        } else if (op.swing.hinge === 'A') arc(o.s, o.e, w);
        else arc(o.e, o.s, w);
      } else {
        const k = Math.max(2, op.leaves);
        const depth = swing ? Math.min(25, w / k) : 0;
        const ps: P2[] = [];
        for (let i = 0; i <= k; i++) ps.push(at(o.s + (w * i) / k, face + (i % 2 ? sg * depth : 0)));
        p.path(ps, false, { stroke: ink.line, width: 0.25 });
      }
      break;
    }
  }
  if (op.transom) ln(at(o.s, 0), at(o.e, 0), 0.1, [1, 0.7]);
}

function drawFurniture(p: Page, f: Furniture, v: View, color: boolean) {
  const W = (lx: number, ly: number, flip: boolean) => T(v, furnitureToWorld(f, flip ? -lx : lx, ly));
  const num = (s: string | undefined) => Number(s ?? 0) || 0;
  for (const pr of parseSymbol(furnitureSymbol(f))) {
    const st = symbolStyle(pr.cls, color, f.color);
    if (!st) continue;
    const a = pr.a;
    switch (pr.tag) {
      case 'rect': {
        const x = num(a.x);
        const y = num(a.y);
        const w = num(a.width);
        const h = num(a.height);
        p.poly([W(x, y, pr.flip), W(x + w, y, pr.flip), W(x + w, y + h, pr.flip), W(x, y + h, pr.flip)], st);
        break;
      }
      case 'line':
        p.line(W(num(a.x1), num(a.y1), pr.flip), W(num(a.x2), num(a.y2), pr.flip), { ...st, fill: null });
        break;
      case 'ellipse':
      case 'circle': {
        const cx = num(a.cx);
        const cy = num(a.cy);
        const rx = a.rx != null ? num(a.rx) : num(a.r);
        const ry = a.ry != null ? num(a.ry) : num(a.r);
        // Elips diputar mengikuti perabot: digambar sebagai poligon halus.
        const ps: P2[] = [];
        for (let i = 0; i < 24; i++) {
          const t = (i / 24) * Math.PI * 2;
          ps.push(W(cx + rx * Math.cos(t), cy + ry * Math.sin(t), pr.flip));
        }
        p.poly(ps, st);
        break;
      }
      case 'polygon':
      case 'polyline': {
        const nums = (a.points ?? '').trim().split(/[\s,]+/).map(Number);
        const ps: P2[] = [];
        for (let i = 0; i + 1 < nums.length; i += 2) ps.push(W(nums[i], nums[i + 1], pr.flip));
        if (pr.tag === 'polygon') p.poly(ps, st);
        else p.path(ps, false, { ...st, fill: null });
        break;
      }
    }
  }
}

function northArrow(p: Page, x: number, y: number) {
  const r = 5;
  p.ellipse(x, y, r, r, { stroke: '#000000', width: 0.25 });
  p.poly(
    [
      { x, y: y - r - 1.5 },
      { x: x + 2, y: y + 2.5 },
      { x, y: y + 1 },
      { x: x - 2, y: y + 2.5 },
    ],
    { fill: '#000000' },
  );
  p.text(x, y - r - 2.6, L('U', 'N'), { size: 2.8, anchor: 'middle', bold: true });
}

function scaleBar(p: Page, x: number, y: number, k: number, maxW: number) {
  // Panjang skala 1/2/5/10 m yang muat.
  const steps = [100, 200, 500, 1000, 2000, 5000];
  let total = steps[0];
  for (const s of steps) if (s * k <= maxW) total = s;
  const n = total >= 1000 ? 5 : total >= 500 ? 5 : 4;
  const seg = (total / n) * k;
  for (let i = 0; i < n; i++) p.rect(x + i * seg, y, seg, 1.5, { fill: i % 2 ? '#ffffff' : '#000000', stroke: '#000000', width: 0.15 });
  p.text(x, y + 4.5, '0', { size: 2, anchor: 'middle' });
  p.text(x + n * seg, y + 4.5, `${total / 100} m`, { size: 2, anchor: 'middle' });
}

// ---------------------------------------------------------------- tabel

interface Col {
  t: string;
  w: number; // bagian dari lebar tabel
  align?: 'start' | 'middle' | 'end';
}

class Flow {
  sheets: Sheet[] = [];
  y = 0;
  constructor(
    private mk: () => Sheet,
    private titleOf: () => string,
  ) {
    this.next();
  }
  get sh() {
    return this.sheets[this.sheets.length - 1];
  }
  next() {
    const s = this.mk();
    s.page.title = this.titleOf();
    this.sheets.push(s);
    this.y = s.y0 + 2;
  }
  need(h: number) {
    if (this.y + h > this.sh.y1) this.next();
  }
  heading(t: string) {
    this.need(16);
    this.sh.page.text(this.sh.x0, this.y + 5, t, { size: 4, bold: true });
    this.y += 9;
  }
  table(cols: Col[], rows: string[][], rowH = 6, cell?: (sh: Sheet, row: number, col: number, x: number, y: number, w: number, h: number) => boolean) {
    const W = this.sh.x1 - this.sh.x0;
    const tot = cols.reduce((s, c) => s + c.w, 0);
    const xs: number[] = [];
    let acc = this.sh.x0;
    for (const c of cols) {
      xs.push(acc);
      acc += (c.w / tot) * W;
    }
    xs.push(acc);
    const header = () => {
      const p = this.sh.page;
      p.rect(this.sh.x0, this.y, W, 6, { fill: '#e8e8e8', stroke: '#000000', width: 0.2 });
      cols.forEach((c, i) => {
        const f = fitText(c.t, xs[i + 1] - xs[i] - 2, 2.2, 1.5, true);
        p.text(xs[i] + 1, this.y + 4.1, f.text, { size: f.size, bold: true });
      });
      this.y += 6;
    };
    this.need(6 + rowH);
    header();
    rows.forEach((r, ri) => {
      if (this.y + rowH > this.sh.y1) {
        this.next();
        header();
      }
      const p = this.sh.page;
      p.rect(this.sh.x0, this.y, W, rowH, { stroke: '#000000', width: 0.15 });
      cols.forEach((c, i) => {
        if (i) p.line({ x: xs[i], y: this.y }, { x: xs[i], y: this.y + rowH }, { stroke: '#000000', width: 0.1 });
        if (cell && cell(this.sh, ri, i, xs[i], this.y, xs[i + 1] - xs[i], rowH)) return;
        const cw = xs[i + 1] - xs[i] - 2;
        const f = fitText(r[i] ?? '', cw, 2.2, 1.5, ri < 0);
        const x = c.align === 'end' ? xs[i + 1] - 1 : c.align === 'middle' ? (xs[i] + xs[i + 1]) / 2 : xs[i] + 1;
        p.text(x, this.y + rowH / 2, f.text, { size: f.size, anchor: c.align ?? 'start', baseline: 'middle' });
      });
      this.y += rowH;
    });
    this.y += 6;
  }
  para(lines: string[], size = 2.3) {
    for (const ln of lines) {
      this.need(size * 1.6);
      this.sh.page.text(this.sh.x0, this.y + size, ln, { size });
      this.y += size * 1.55;
    }
    this.y += 3;
  }
}

/** Sketsa tampak kusen kecil di sel tabel (berskala sendiri). */
function openingSketch(p: Page, op: Opening, x: number, y: number, w: number, h: number) {
  const H = Math.max(1, op.head - op.sill);
  const k = Math.min((w - 3) / op.width, (h - 3) / Math.max(H, 1));
  const bw = op.width * k;
  const bh = H * k;
  const x0 = x + (w - bw) / 2;
  const y0 = y + (h - bh) / 2;
  p.rect(x0, y0, bw, bh, { fill: '#ffffff', stroke: '#000000', width: 0.2 });
  const tr = op.transom ? Math.min(H - 1, op.transom.height) * k : 0;
  if (tr) p.line({ x: x0, y: y0 + tr }, { x: x0 + bw, y: y0 + tr }, { stroke: '#000000', width: 0.12 });
  const leaves = Math.max(op.type === 'ventilasi' || op.type === 'roster' || op.type === 'glass_block' || op.type === 'exhaust' ? 0 : 1, op.leaves);
  for (let i = 1; i < leaves; i++) p.line({ x: x0 + (bw * i) / leaves, y: y0 + tr }, { x: x0 + (bw * i) / leaves, y: y0 + bh }, { stroke: '#000000', width: 0.12 });
  if (op.type === 'ventilasi' || op.type === 'roster')
    for (let yy = y0 + 0.8; yy < y0 + bh; yy += 0.9) p.line({ x: x0, y: yy }, { x: x0 + bw, y: yy }, { stroke: '#777777', width: 0.06 });
  if (op.type === 'exhaust') p.ellipse(x0 + bw / 2, y0 + bh / 2, Math.min(bw, bh) * 0.35, Math.min(bw, bh) * 0.35, { stroke: '#000000', width: 0.1 });
}

// ---------------------------------------------------------------- utama

/** Pilih orientasi & skala; hasil k (mm per cm), skala 1:n, dan peringatan. */
function layoutFor(o: BlueprintOptions, ext: { x0: number; y0: number; x1: number; y1: number } | null) {
  const pd = pads(o);
  const bw = ext ? Math.max(100, ext.x1 - ext.x0) : 1000;
  const bh = ext ? Math.max(100, ext.y1 - ext.y0) : 1000;
  const [PW, PH] = PAPERS[o.paper];
  const fitScale = (land: boolean) => {
    const [w, h] = land ? [PW, PH] : [PH, PW];
    const sh = newSheet(w, h, '');
    const aw = sh.x1 - sh.x0 - pd.l - pd.r;
    const ah = sh.y1 - sh.y0 - pd.t - pd.b;
    return 10 / Math.min(aw / bw, ah / bh); // skala minimum agar muat
  };
  const need = { land: fitScale(true), port: fitScale(false) };
  let land = o.orientation === 'landscape' ? true : o.orientation === 'portrait' ? false : need.land <= need.port;
  const warnings: string[] = [];
  let sc = o.scale;
  if (o.orientation === 'auto' && sc > 0) land = need.land <= sc ? true : need.port <= sc ? false : land;
  const needed = land ? need.land : need.port;
  if (sc <= 0) sc = SCALES.find((s) => s >= needed - 1e-9) ?? Math.ceil(needed / 100) * 100;
  else if (needed > sc + 1e-9)
    warnings.push(`Denah tidak muat di kertas ${o.paper} skala 1:${sc} (butuh ±1:${Math.ceil(needed)}). Pilih kertas lebih besar atau skala Otomatis; bagian yang keluar bingkai terpotong.`);
  return { land, scale: sc, k: 10 / sc, pd, w: land ? PW : PH, h: land ? PH : PW, warnings };
}

export function buildBlueprint(plan: Plan, o: BlueprintOptions, image?: ImageData | null): Blueprint {
  const ext = extents(plan, o);
  const lay = layoutFor(o, ext);
  const allWarn = [...lay.warnings];
  if (!ext) allWarn.push('Denah masih kosong.');
  const storeys = o.storeys.filter((i) => i >= 0 && i < plan.storeys.length).sort((a, b) => a - b);
  if (!storeys.length) allWarn.push('Pilih minimal satu lantai.');
  const codes = openingCodes(plan, storeys);
  const sheets: { sh: Sheet; title: string; scaleTxt: string }[] = [];
  const mk = () => newSheet(lay.w, lay.h, '');

  // Denah per lantai, posisi & skala sama supaya bisa ditumpuk.
  for (const si of storeys) {
    const sh = mk();
    const pd = lay.pd;
    const aw = sh.x1 - sh.x0 - pd.l - pd.r;
    const ah = sh.y1 - sh.y0 - pd.t - pd.b;
    const e = ext ?? { x0: 0, y0: 0, x1: 1000, y1: 1000 };
    const cx = (e.x0 + e.x1) / 2;
    const cy = (e.y0 + e.y1) / 2;
    const v: View = { k: lay.k, ox: sh.x0 + pd.l + aw / 2 - cx * lay.k, oy: sh.y0 + pd.t + ah / 2 + cy * lay.k };
    planPage(plan, si, o, sh, v, codes.byId);
    const st = plan.storeys[si];
    const sp = storeyPlan(plan, si);
    const floorArea = sp.rooms.reduce((s, r) => s + polygonArea(roomInnerPolygon(sp, r)), 0);
    const title = tr(`Denah ${st?.name ?? `Lantai ${si + 1}`}`).toUpperCase();
    sh.page.text(sh.x0, sh.y0 + 4.5, title, { size: 4.2, bold: true });
    const lotA = plan.lot.polygon.length >= 3 ? polygonArea(plan.lot.polygon.map(([x, y]) => ({ x, y }))) : 0;
    sh.page.text(
      sh.x0,
      sh.y0 + 9.5,
      `Level lantai ${fmtLevel(st?.elevation ?? 0, o.unit)} · Luas ruangan ${fmtArea(floorArea)} m²${lotA && si === storeys[0] ? ` · Luas kavling ${fmtArea(lotA)} m²` : ''}`,
      { size: 2.4, color: '#333333' },
    );
    if (o.show.north) northArrow(sh.page, sh.x1 - 8, sh.y0 + 10);
    if (o.show.scaleBar) scaleBar(sh.page, sh.x0 + 2, sh.y1 - 7, lay.k, Math.min(70, (sh.x1 - sh.x0) / 3));
    sheets.push({ sh, title: `Denah ${st?.name ?? ''}`.trim(), scaleTxt: `1 : ${lay.scale}` });
  }

  // Daftar ruangan & kusen.
  if (o.pages.rooms || o.pages.openings) {
    const flow = new Flow(mk, () => 'Daftar');
    if (o.pages.rooms) {
      flow.heading('DAFTAR RUANGAN');
      const rows: string[][] = [];
      const totals: string[] = [];
      let grand = 0;
      for (const si of storeys) {
        const sp = storeyPlan(plan, si);
        const sname = plan.storeys[si]?.name ?? `Lantai ${si + 1}`;
        let sum = 0;
        for (const r of sp.rooms) {
          const poly = roomInnerPolygon(sp, r);
          if (poly.length < 3) continue;
          const a = polygonArea(poly);
          sum += a;
          const xs = poly.map((q) => q.x);
          const ys = poly.map((q) => q.y);
          const mat = r.floor ? (FLOOR_MATERIALS.find((m) => m.value === r.floor!.material)?.label ?? '') : '';
          rows.push([
            String(rows.length + 1),
            sname,
            r.name,
            ROOM_TYPES.find((t) => t.value === r.type)?.label ?? r.type,
            `${fmtLen(Math.max(...xs) - Math.min(...xs), o.unit)} × ${fmtLen(Math.max(...ys) - Math.min(...ys), o.unit)}`,
            fmtArea(a),
            fmtLen(r.ceilingHeight, o.unit),
            fmtLevel(r.floorLevel, o.unit),
            mat || '-',
          ]);
        }
        grand += sum;
        totals.push(`${sname}: ${fmtArea(sum)} m²`);
      }
      flow.table(
        [
          { t: 'No', w: 0.5, align: 'middle' },
          { t: 'Lantai', w: 1.2 },
          { t: 'Ruangan', w: 2 },
          { t: 'Jenis', w: 1.5 },
          { t: `Ukuran dalam (${o.unit})`, w: 1.8 },
          { t: 'Luas (m²)', w: 1, align: 'end' },
          { t: `Tinggi plafon`, w: 1.1, align: 'end' },
          { t: 'Level lantai', w: 1, align: 'end' },
          { t: 'Penutup lantai', w: 1.5 },
        ],
        rows,
      );
      const lotA = plan.lot.polygon.length >= 3 ? polygonArea(plan.lot.polygon.map(([x, y]) => ({ x, y }))) : 0;
      const foot = outlineArea(buildingOutline(plan));
      const lines = [`Luas ruangan (bersih dalam) — ${totals.join(' · ')} · Total ${fmtArea(grand)} m²`];
      if (foot) lines.push(`Luas tapak bangunan (muka luar tembok lantai 1): ${fmtArea(foot)} m²`);
      if (lotA) {
        lines.push(`Luas kavling: ${fmtArea(lotA)} m²${foot ? ` · KDB ±${Math.round((foot / lotA) * 100)}%` : ''}${grand ? ` · KLB ±${(grand / lotA).toFixed(2).replace('.', ',')}` : ''}`);
      }
      flow.para(lines);
    }
    if (o.pages.openings && codes.list.length) {
      flow.heading('DAFTAR KUSEN PINTU, JENDELA & VENTILASI');
      const list = codes.list;
      flow.table(
        [
          { t: 'Kode', w: 0.7, align: 'middle' },
          { t: 'Tampak', w: 1.1 },
          { t: 'Jenis', w: 1.8 },
          { t: `Lebar`, w: 0.8, align: 'end' },
          { t: `Tinggi`, w: 0.8, align: 'end' },
          { t: `Ambang bawah`, w: 1, align: 'end' },
          { t: 'Daun', w: 0.6, align: 'middle' },
          { t: 'Jml', w: 0.5, align: 'middle' },
          { t: 'Lokasi', w: 3.2 },
        ],
        list.map((c) => {
          const op = c.sample;
          const extra = op.transom ? ` + ventilasi atas ${op.transom.kind} ${fmtLen(op.transom.height, o.unit)}` : '';
          return [
            c.code,
            '',
            `${OPENING_TYPES[op.type].label}${extra}`,
            fmtLen(op.width, o.unit),
            fmtLen(op.head - op.sill, o.unit),
            fmtLen(op.sill, o.unit),
            op.leaves ? String(op.leaves) : '-',
            String(c.count),
            c.where.join('; '),
          ];
        }),
        13,
        (sh, ri, ci, x, y, w, h) => {
          if (ci !== 1) return false;
          openingSketch(sh.page, list[ri].sample, x, y, w, h);
          return true;
        },
      );
      flow.para([`Ukuran kusen dalam ${o.unit}: lebar & tinggi = lubang bukaan jadi; ambang bawah diukur dari muka lantai jadi.`]);
    }
    for (const sh of flow.sheets) sheets.push({ sh, title: 'Daftar ruangan & kusen', scaleTxt: '-' });
  }

  // Gambar 3D.
  if (o.pages.view3d && image) {
    const sh = mk();
    const aw = sh.x1 - sh.x0;
    const ah = sh.y1 - sh.y0 - 12;
    const r = Math.min(aw / image.pw, ah / image.ph);
    const w = image.pw * r;
    const h = image.ph * r;
    sh.page.text(sh.x0, sh.y0 + 4.5, 'GAMBAR 3D', { size: 4.2, bold: true });
    sh.page.text(sh.x0, sh.y0 + 9.5, 'Ilustrasi (tidak berskala) — tampilan 3D saat ekspor.', { size: 2.4, color: '#333333' });
    sh.page.image(sh.x0 + (aw - w) / 2, sh.y0 + 12 + (ah - h) / 2, w, h, image);
    sheets.push({ sh, title: 'Gambar 3D', scaleTxt: 'Tanpa skala' });
  } else if (o.pages.view3d) allWarn.push('Gambar 3D tidak tersedia: buka tampilan 3D atau Berdampingan dulu, lalu ekspor lagi.');

  sheets.forEach((s, i) => {
    s.sh.page.title = s.title;
    titleBlock(s.sh, o, s.title, s.scaleTxt, i + 1, sheets.length);
  });
  return { pages: sheets.map((s) => s.sh.page), scale: lay.scale, landscape: lay.land, warnings: allWarn };
}
