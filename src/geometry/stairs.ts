// Tangga (jenis perabot 'tangga'): tata letak lurus / L (bordes di sudut) / U / spiral, dipakai 2D, 3D, ekspor & Blender.
// Bingkai lokal perabot: x = lebar (−W/2..W/2), y = dalam (−D/2 depan .. D/2 belakang), z dari lantai.
// Naik dimulai dari sisi depan (−y). Bentuk L & spiral berbelok ke kanan (tombol cermin = belok kiri).
import type { Furniture, Plan } from '../model/types';
import { paramValue } from '../model/furniture';
import { type FurnMat, furnitureParts, furnitureToWorld } from './furniture';
import { type V } from './vec';
import { clipConvex, offsetPolygon, pointInPolygon, polygonArea, segmentIntersection, signedArea } from './polygon';

/** Void (lubang dak) satu tangga: garis luar (berlawanan jarum jam) + potongan persegi penyusunnya. Koordinat denah. */
export interface StairVoid {
  outline: V[];
  pieces: V[][];
}

/** Ruang kepala bawaan (cm) untuk void otomatis. */
export const VOID_HEADROOM = 200;

type Rect = [number, number, number, number]; // x0, x1, y0, y1 (lokal)

/** Persegi-persegi void tangga dalam bingkai lokal (sebelum cermin). slab = tebal dak (cm). */
export function stairVoidRects(f: StairSource, slab: number): Rect[] {
  const P = (k: string) => paramValue('tangga', f.params, k);
  const mode = Math.round(P('void'));
  if (mode === 3) return [];
  const d2 = f.depth / 2;
  if (mode === 2) {
    const W = P('voidW') > 0 ? P('voidW') : f.width;
    const D = P('voidD') > 0 ? P('voidD') : f.depth;
    const cx = P('voidX');
    const y1 = d2 - P('voidY');
    return [[cx - W / 2, cx + W / 2, y1 - D, y1]];
  }
  const L = stairLayout(f);
  // Otomatis: hanya bagian yang injakannya lebih tinggi dari (tinggi naik − dak − ruang kepala).
  const zt = mode === 1 ? -Infinity : f.height - slab - Math.max(0, P('ruangKepala'));
  const out: Rect[] = [];
  const steps = stairSteps(L);
  for (const fl of L.flights) {
    const s = steps.filter((x) => x.flight === fl && x.z > zt);
    if (!s.length) continue;
    out.push([Math.min(...s.map((x) => x.x0)), Math.max(...s.map((x) => x.x1)), Math.min(...s.map((x) => x.y0)), Math.max(...s.map((x) => x.y1))]);
  }
  const ld = L.landing;
  if (ld && ld.z > zt) out.push([ld.x0, ld.x1, ld.y0, ld.y1]);
  // Tangga terlalu pendek untuk ruang kepala: tetap beri lubang di anak tangga teratas.
  if (!out.length && steps.length) {
    const t = steps[steps.length - 1];
    out.push([t.x0, t.x1, t.y0, t.y1]);
  }
  return out;
}

/** Garis luar gabungan persegi sejajar sumbu (berlawanan jarum jam). Bisa lebih dari satu bila terpisah. */
export function rectUnionOutlines(rects: Rect[]): V[][] {
  const xs = [...new Set(rects.flatMap((r) => [r[0], r[1]]))].sort((a, b) => a - b);
  const ys = [...new Set(rects.flatMap((r) => [r[2], r[3]]))].sort((a, b) => a - b);
  const cov = (i: number, j: number) => {
    if (i < 0 || j < 0 || i >= xs.length - 1 || j >= ys.length - 1) return false;
    const cx = (xs[i] + xs[i + 1]) / 2;
    const cy = (ys[j] + ys[j + 1]) / 2;
    return rects.some((r) => cx > r[0] && cx < r[1] && cy > r[2] && cy < r[3]);
  };
  const key = (p: V) => `${p.x},${p.y}`;
  const next = new Map<string, V>();
  for (let i = 0; i < xs.length - 1; i++)
    for (let j = 0; j < ys.length - 1; j++) {
      if (!cov(i, j)) continue;
      const a = { x: xs[i], y: ys[j] };
      const b = { x: xs[i + 1], y: ys[j] };
      const c = { x: xs[i + 1], y: ys[j + 1] };
      const d = { x: xs[i], y: ys[j + 1] };
      if (!cov(i, j - 1)) next.set(key(a), b);
      if (!cov(i + 1, j)) next.set(key(b), c);
      if (!cov(i, j + 1)) next.set(key(c), d);
      if (!cov(i - 1, j)) next.set(key(d), a);
    }
  const loops: V[][] = [];
  while (next.size) {
    const [k0, first] = next.entries().next().value as [string, V];
    const [sx, sy] = k0.split(',').map(Number);
    const loop: V[] = [{ x: sx, y: sy }];
    next.delete(k0);
    let p = first;
    let guard = 0;
    while (key(p) !== k0 && guard++ < 10000) {
      loop.push(p);
      const q = next.get(key(p));
      if (!q) break;
      next.delete(key(p));
      p = q;
    }
    // Buang titik segaris.
    const simple = loop.filter((pt, i) => {
      const a = loop[(i - 1 + loop.length) % loop.length];
      const b = loop[(i + 1) % loop.length];
      return Math.abs((pt.x - a.x) * (b.y - pt.y) - (pt.y - a.y) * (b.x - pt.x)) > 1e-9;
    });
    if (simple.length >= 3 && signedArea(simple) > 0) loops.push(simple);
  }
  return loops;
}

const rectPoly = ([x0, x1, y0, y1]: Rect): V[] => [
  { x: x0, y: y0 },
  { x: x1, y: y0 },
  { x: x1, y: y1 },
  { x: x0, y: y1 },
];

/** Void spiral (mode Otomatis / Seluruh tangga): juring lingkaran di atas injakan yang perlu ruang kepala. */
function spiralVoidLocal(f: StairSource, slab: number): StairVoid[] {
  const P = (k: string) => paramValue('tangga', f.params, k);
  const mode = Math.round(P('void'));
  const S = spiralLayout(f);
  const R = S.R + 1;
  const zt = mode === 1 ? -Infinity : f.height - slab - Math.max(0, P('ruangKepala'));
  let ts = S.treads.filter((t) => t.z > zt);
  if (!ts.length) ts = S.treads.slice(-1);
  const lo = Math.min(...ts.map((t) => Math.min(t.a0, t.a1)));
  const hi = Math.max(...ts.map((t) => Math.max(t.a0, t.a1)));
  const arc = (a: number, b: number) => {
    const n = Math.max(1, Math.ceil(((b - a) * 180) / Math.PI / 7.5));
    return Array.from({ length: n + 1 }, (_, i) => ({ x: R * Math.cos(a + ((b - a) * i) / n), y: R * Math.sin(a + ((b - a) * i) / n) }));
  };
  // Potongan cembung: juring ≤ 90° masing-masing.
  const full = hi - lo >= 2 * Math.PI - 1e-6;
  const a0 = full ? 0 : lo;
  const span = full ? 2 * Math.PI : hi - lo;
  const k = Math.max(1, Math.ceil(span / (Math.PI / 2) - 1e-9));
  const pieces = Array.from({ length: k }, (_, i) => [{ x: 0, y: 0 }, ...arc(a0 + (span * i) / k, a0 + (span * (i + 1)) / k)]);
  const outline = full ? arc(0, 2 * Math.PI).slice(0, -1) : [{ x: 0, y: 0 }, ...arc(lo, hi)];
  return [{ outline, pieces }];
}

/** Void satu tangga dalam bingkai lokal (sebelum cermin), garis luar berlawanan jarum jam. */
export function stairVoidLocal(f: StairSource, slab: number): StairVoid[] {
  const mode = Math.round(paramValue('tangga', f.params, 'void'));
  if (isSpiral(f) && (mode === 0 || mode === 1)) return spiralVoidLocal(f, slab);
  const rects = stairVoidRects(f, slab);
  if (!rects.length) return [];
  const pieces = rects.map(rectPoly);
  const outlines = rectUnionOutlines(rects);
  return outlines.length === 1 ? [{ outline: outlines[0], pieces }] : pieces.map((p) => ({ outline: p, pieces: [p] }));
}

/** Kotak pembungkus void lokal [x0, x1, y0, y1], null bila tanpa void. */
export function stairVoidBox(f: StairSource, slab: number): Rect | null {
  const pts = stairVoidLocal(f, slab).flatMap((v) => v.outline);
  if (!pts.length) return null;
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  return [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
}

/** Void satu tangga dalam koordinat denah (kosong bila mode Tanpa). */
export function stairVoid(f: Furniture, slab: number): StairVoid[] {
  // Cermin membalik arah putaran, jadi urutan titik ikut dibalik. Rotasi tidak.
  const mir = (pts: V[]) => (f.mirror ? pts.map((p) => ({ x: -p.x, y: p.y })).reverse() : pts);
  const toW = (pts: V[]) => mir(pts).map((p) => furnitureToWorld(f, p.x, p.y));
  return stairVoidLocal(f, slab).map((v) => ({ outline: toW(v.outline), pieces: v.pieces.map(toW) }));
}

/** Void semua tangga di satu lantai — lubang di dak lantai itu dan di lantai di atasnya. */
export function stairVoids(plan: Plan): StairVoid[] {
  return plan.furniture.filter((f) => f.type === 'tangga').flatMap((f) => stairVoid(f, plan.settings.slabThickness));
}

const insidePoly = (pts: V[], poly: V[]) =>
  pts.every((p) => pointInPolygon(p, poly)) &&
  !pts.some((a, i) => {
    const b = pts[(i + 1) % pts.length];
    return poly.some((c, j) => segmentIntersection(a, b, c, poly[(j + 1) % poly.length]));
  });

/**
 * Lubang void di dalam satu poligon lantai/dak, diciutkan sedikit (inset cm) agar tidak menyentuh tepi poligon.
 * Void yang keluar dari poligon dipotong per persegi penyusunnya.
 */
export function voidHoles(poly: V[], voids: StairVoid[], inset = 0.5): V[][] {
  const out: V[][] = [];
  const shrink = (h: V[]) => {
    const c = signedArea(h) < 0 ? [...h].reverse() : h;
    return offsetPolygon(c, c.map(() => inset));
  };
  for (const v of voids) {
    const o = shrink(v.outline);
    if (insidePoly(o, poly)) {
      out.push(o);
      continue;
    }
    for (const piece of v.pieces) {
      const h = clipConvex(poly, piece);
      if (h.length < 3 || polygonArea(h) < 25) continue;
      out.push(shrink(h));
    }
  }
  return out;
}

/** Masuknya injakan kantilever ke dalam dinding (cm). */
const EMBED = 5;

/** Tinggi anak tangga ideal (cm) untuk menghitung jumlah anak tangga. */
const IDEAL_RISE = 17.5;

export interface StairFlight {
  /** Tapak lurus satu bagian tangga. */
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  /** Sumbu naik dan arahnya. */
  axis: 'x' | 'y';
  dir: 1 | -1;
  /** Jumlah anak tangga di bagian ini. */
  n: number;
  /** Ketinggian sebelum anak tangga pertama. */
  z0: number;
  /** Dalam tiap anak tangga (antrede). */
  tread: number;
  /** Koordinat sisi terbuka (tegak lurus sumbu) untuk pegangan, dan sisi menempel tembok. */
  open: number[];
  wall: number[];
}

export interface StairLanding {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  z: number;
  /** Tepi untuk pegangan: [x0, y0, x1, y1] lurus sejajar sumbu. */
  openEdges: [number, number, number, number][];
  wallEdges: [number, number, number, number][];
}

export interface StairLayout {
  shape: 0 | 1 | 2;
  /** Jumlah anak tangga total (termasuk bordes sebagai satu anak tangga). */
  total: number;
  /** Tinggi tiap anak tangga (optrede). */
  rise: number;
  flights: StairFlight[];
  landing: StairLanding | null;
  /** Garis jalan (untuk panah naik di denah). */
  path: [number, number][];
}

export interface StairStep {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  /** Tinggi muka injakan. */
  z: number;
  flight: StairFlight;
}

type StairSource = Pick<Furniture, 'type' | 'width' | 'depth' | 'height' | 'params'>;

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

export function stairLayout(f: StairSource): StairLayout {
  const W = f.width;
  const D = f.depth;
  const H = f.height;
  const P = (k: string) => paramValue('tangga', f.params, k);
  const w2 = W / 2;
  const d2 = D / 2;
  const shape = clamp(Math.round(P('bentuk')), 0, 2) as 0 | 1 | 2;
  const total = Math.max(shape === 0 ? 2 : 3, Math.round(H / IDEAL_RISE));
  const rise = H / total;

  if (shape === 0) {
    const fl: StairFlight = { x0: -w2, x1: w2, y0: -d2, y1: d2, axis: 'y', dir: 1, n: total, z0: 0, tread: D / total, open: [w2], wall: [-w2] };
    return { shape, total, rise, flights: [fl], landing: null, path: [[0, -d2], [0, d2]] };
  }

  if (shape === 1) {
    const b = clamp(P('lebarTangga'), 30, Math.min(W, D) - 10);
    const L1 = D - b;
    const L2 = W - b;
    const auto = Math.round(((total - 1) * L1) / Math.max(1, L1 + L2));
    const k1 = clamp(P('bordes') > 0 ? Math.round(P('bordes')) : auto, 1, total - 2);
    const k2 = total - 1 - k1;
    const xi = -w2 + b; // sisi dalam bagian pertama
    const yi = d2 - b; // sisi dalam bagian kedua
    const f1: StairFlight = { x0: -w2, x1: xi, y0: -d2, y1: yi, axis: 'y', dir: 1, n: k1, z0: 0, tread: L1 / k1, open: [xi], wall: [-w2] };
    const zl = (k1 + 1) * rise;
    const f2: StairFlight = { x0: xi, x1: w2, y0: yi, y1: d2, axis: 'x', dir: 1, n: k2, z0: zl, tread: L2 / k2, open: [yi], wall: [d2] };
    const landing: StairLanding = {
      x0: -w2,
      x1: xi,
      y0: yi,
      y1: d2,
      z: zl,
      openEdges: [],
      wallEdges: [
        [-w2, yi, -w2, d2],
        [-w2, d2, xi, d2],
      ],
    };
    return {
      shape,
      total,
      rise,
      flights: [f1, f2],
      landing,
      path: [
        [-w2 + b / 2, -d2],
        [-w2 + b / 2, d2 - b / 2],
        [w2, d2 - b / 2],
      ],
    };
  }

  // U: dua bagian sejajar, bordes selebar tapak di belakang.
  const b = clamp(P('lebarTangga'), 30, W / 2);
  const L1 = D - b;
  const k1 = clamp(P('bordes') > 0 ? Math.round(P('bordes')) : Math.floor((total - 1) / 2), 1, total - 2);
  const k2 = total - 1 - k1;
  const yi = d2 - b;
  const zl = (k1 + 1) * rise;
  const f1: StairFlight = { x0: -w2, x1: -w2 + b, y0: -d2, y1: yi, axis: 'y', dir: 1, n: k1, z0: 0, tread: L1 / k1, open: [-w2 + b], wall: [-w2] };
  const f2: StairFlight = { x0: w2 - b, x1: w2, y0: -d2, y1: yi, axis: 'y', dir: -1, n: k2, z0: zl, tread: L1 / k2, open: [w2 - b], wall: [w2] };
  const gap = W - 2 * b;
  const landing: StairLanding = {
    x0: -w2,
    x1: w2,
    y0: yi,
    y1: d2,
    z: zl,
    openEdges: gap > 1 ? [[-w2 + b, yi, w2 - b, yi]] : [],
    wallEdges: [
      [-w2, yi, -w2, d2],
      [-w2, d2, w2, d2],
      [w2, yi, w2, d2],
    ],
  };
  return {
    shape,
    total,
    rise,
    flights: [f1, f2],
    landing,
    path: [
      [-w2 + b / 2, -d2],
      [-w2 + b / 2, d2 - b / 2],
      [w2 - b / 2, d2 - b / 2],
      [w2 - b / 2, -d2],
    ],
  };
}

/** Anak tangga (tanpa bordes) urut dari bawah. */
export function stairSteps(L: StairLayout): StairStep[] {
  const out: StairStep[] = [];
  for (const fl of L.flights) {
    for (let i = 0; i < fl.n; i++) {
      const z = fl.z0 + (i + 1) * L.rise;
      if (fl.axis === 'y') {
        const a = fl.dir === 1 ? fl.y0 + i * fl.tread : fl.y1 - (i + 1) * fl.tread;
        out.push({ x0: fl.x0, x1: fl.x1, y0: a, y1: a + fl.tread, z, flight: fl });
      } else {
        const a = fl.dir === 1 ? fl.x0 + i * fl.tread : fl.x1 - (i + 1) * fl.tread;
        out.push({ x0: a, x1: a + fl.tread, y0: fl.y0, y1: fl.y1, z, flight: fl });
      }
    }
  }
  return out;
}

export interface StairInfo {
  total: number;
  rise: number;
  treads: number[];
  /** 2 × optrede + antrede (nyaman ±60–65 cm), memakai antrede terkecil. */
  comfort: number;
  stepsBeforeLanding: number | null;
}

export function stairInfo(f: StairSource): StairInfo {
  if (isSpiral(f)) {
    const S = spiralLayout(f);
    const tread = S.rw * S.step;
    return { total: S.total, rise: S.rise, treads: [tread], comfort: 2 * S.rise + tread, stepsBeforeLanding: null };
  }
  const L = stairLayout(f);
  const treads = L.flights.map((x) => x.tread);
  return {
    total: L.total,
    rise: L.rise,
    treads,
    comfort: 2 * L.rise + Math.min(...treads),
    stepsBeforeLanding: L.landing ? L.flights[0].n : null,
  };
}

type Box = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, mat: FurnMat) => void;

/** Tebal pelat bawah anak tangga yang berkolong (cm). */
const SLAB = 15;

/** Anak tangga yang kolongnya dibuka (massif + kolong): bagian kedua (L/U) atau separuh atas (lurus). */
function hollowStep(L: StairLayout, s: StairStep, H: number): boolean {
  if (L.flights.length > 1) return s.flight === L.flights[L.flights.length - 1];
  return s.z > H / 2;
}

/** Ketinggian sisi bawah tangga (cm) tepat di atas titik (x, y); H bila tidak tertutup tangga. */
function soffitAt(f: StairSource, L: StairLayout, x: number, y: number): number {
  const P = (k: string) => paramValue('tangga', f.params, k);
  const body = Math.round(P('massif'));
  const kolong = Math.round(P('kolong'));
  const ld = L.landing;
  if (ld && x >= ld.x0 - 1e-6 && x <= ld.x1 + 1e-6 && y >= ld.y0 - 1e-6 && y <= ld.y1 + 1e-6) {
    if (body === 1 && kolong === 0) return 0;
    return ld.z - (body === 0 ? 12 : 16);
  }
  for (const s of stairSteps(L)) {
    if (x < s.x0 - 1e-6 || x > s.x1 + 1e-6 || y < s.y0 - 1e-6 || y > s.y1 + 1e-6) continue;
    if (body === 1) return kolong > 0 && hollowStep(L, s, f.height) ? Math.max(0, s.z - L.rise - SLAB) : 0;
    return s.z - (body === 2 ? 14 : 4);
  }
  return f.height;
}

interface WcEdge {
  /** Sumbu sepanjang tepi dan koordinat tetapnya. */
  along: 'x' | 'y';
  c: number;
  from: number;
  to: number;
  /** Arah masuk ke dalam WC (+1/−1 pada sumbu tegak lurus tepi). */
  inward: 1 | -1;
  door?: boolean;
}

export interface StairWc {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  edges: WcEdge[];
  /** Pintu di tepi edges[i].door: rentang sepanjang tepi. */
  door: { edge: WcEdge; from: number; to: number; head: number };
  /** Tinggi bebas di bawah tangga: di pintu dan titik terendah di dalam WC. */
  headDoor: number;
  headMin: number;
  closet: { x: number; y: number; rot: 0 | 90; type: 'closet_duduk' | 'closet_jongkok' };
}

/** WC di kolong tangga (parameter kolong = 2): ruang di bawah bagian yang tinggi, dinding pembatas, pintu, kloset. */
export function stairWc(f: StairSource): StairWc | null {
  const P = (k: string) => paramValue('tangga', f.params, k);
  if (Math.round(P('kolong')) !== 2 || isSpiral(f)) return null;
  const L = stairLayout(f);
  const w2 = f.width / 2;
  const d2 = f.depth / 2;
  const closetType: 'closet_duduk' | 'closet_jongkok' = P('kloset') === 1 ? 'closet_jongkok' : 'closet_duduk';
  let x0: number, x1: number, y0: number, y1: number;
  let edges: WcEdge[];
  if (L.shape === 2) {
    // U: di bawah bagian kedua (kolom kanan), pintu di depan (bagian paling tinggi).
    const f2 = L.flights[1];
    [x0, x1, y0, y1] = [f2.x0, f2.x1, f2.y0, f2.y1];
    edges = [
      { along: 'y', c: x0, from: y0, to: y1, inward: 1 },
      { along: 'x', c: y0, from: x0, to: x1, inward: 1, door: true },
      { along: 'x', c: y1, from: x0, to: x1, inward: -1 },
    ];
  } else if (L.shape === 1) {
    // L: di bawah bagian kedua (baris belakang), pintu di sisi terbuka dekat ujung tinggi.
    const f2 = L.flights[1];
    [x0, x1, y0, y1] = [f2.x0, f2.x1, f2.y0, f2.y1];
    edges = [
      { along: 'x', c: y0, from: x0, to: x1, inward: 1, door: true },
      { along: 'y', c: x0, from: y0, to: y1, inward: 1 },
      { along: 'y', c: x1, from: y0, to: y1, inward: -1 },
    ];
  } else {
    // Lurus: separuh atas, pintu di sisi terbuka (+x) dekat ujung tinggi.
    const first = stairSteps(L).find((s) => s.z > f.height / 2);
    if (!first) return null;
    [x0, x1, y0, y1] = [-w2, w2, first.y0, d2];
    edges = [
      { along: 'y', c: x1, from: y0, to: y1, inward: -1, door: true },
      { along: 'x', c: y0, from: x0, to: x1, inward: 1 },
      { along: 'x', c: y1, from: x0, to: x1, inward: -1 },
    ];
  }
  const de = edges.find((e) => e.door)!;
  const len = de.to - de.from;
  const dw = Math.min(70, len - 20);
  if (dw < 40 || x1 - x0 < 60 || y1 - y0 < 60) return null;
  // Pintu di tengah tepi (U) atau dekat ujung yang tinggi (L, lurus).
  const nearHigh = L.shape !== 2;
  const dFrom = nearHigh ? de.to - 15 - dw : de.from + (len - dw) / 2;
  const at = (e: WcEdge, t: number, inset: number) => (e.along === 'x' ? { x: t, y: e.c + e.inward * inset } : { x: e.c + e.inward * inset, y: t });
  const dm = at(de, dFrom + dw / 2, 10);
  const headDoor = soffitAt(f, L, dm.x, dm.y);
  // Titik terendah: pusat tiap anak tangga/bordes yang menaungi WC.
  let headMin = headDoor;
  const N = 12;
  for (let i = 0; i <= N; i++)
    for (let j = 0; j <= N; j++) {
      const x = x0 + 8 + ((x1 - x0 - 16) * i) / N;
      const y = y0 + 8 + ((y1 - y0 - 16) * j) / N;
      headMin = Math.min(headMin, soffitAt(f, L, x, y));
    }
  const cd = FURNITURE_DIMS[closetType];
  const closet =
    L.shape === 0
      ? { x: x0 + 7 + cd.d / 2 + 2, y: y0 + 7 + cd.w / 2 + 12, rot: 90 as const, type: closetType }
      : L.shape === 1
        ? { x: x0 + 7 + cd.w / 2 + 12, y: y1 - cd.d / 2 - 2, rot: 0 as const, type: closetType }
        : { x: (x0 + x1) / 2, y: y1 - 7 - cd.d / 2 - 2, rot: 0 as const, type: closetType };
  return {
    x0,
    x1,
    y0,
    y1,
    edges,
    door: { edge: de, from: dFrom, to: dFrom + dw, head: Math.max(0, Math.min(200, headDoor - 5)) },
    headDoor,
    headMin,
    closet,
  };
}

const FURNITURE_DIMS = {
  closet_duduk: { w: 38, d: 65, h: 75 },
  closet_jongkok: { w: 42, d: 52, h: 18 },
} as const;

/** Potongan WC kolong: dinding pembatas setinggi sisi bawah tangga, ambang & daun pintu, lantai keramik, kloset. */
function wcParts(f: StairSource, L: StairLayout, wc: StairWc, B: Box): void {
  const T = 7;
  B(wc.x0, wc.x1, wc.y0, wc.y1, 0, 1, 'keramik');
  for (const e of wc.edges) {
    // Titik pecah: batas anak tangga/bordes sepanjang tepi, plus tepi pintu.
    const cuts = new Set([e.from, e.to]);
    for (const s of stairSteps(L)) for (const v of e.along === 'x' ? [s.x0, s.x1] : [s.y0, s.y1]) if (v > e.from && v < e.to) cuts.add(v);
    if (L.landing) for (const v of e.along === 'x' ? [L.landing.x0, L.landing.x1] : [L.landing.y0, L.landing.y1]) if (v > e.from && v < e.to) cuts.add(v);
    const isDoor = e === wc.door.edge;
    if (isDoor) [wc.door.from, wc.door.to].forEach((v) => cuts.add(v));
    const ts = [...cuts].sort((a, b) => a - b);
    const box = (t0: number, t1: number, z0: number, z1: number, inset0: number, inset1: number, mat: FurnMat) => {
      if (z1 - z0 < 0.5 || t1 - t0 < 0.5) return;
      const a = e.c + e.inward * inset0;
      const b = e.c + e.inward * inset1;
      if (e.along === 'x') B(t0, t1, Math.min(a, b), Math.max(a, b), z0, z1, mat);
      else B(Math.min(a, b), Math.max(a, b), t0, t1, z0, z1, mat);
    };
    for (let i = 0; i + 1 < ts.length; i++) {
      const t0 = ts[i];
      const t1 = ts[i + 1];
      const m = e.along === 'x' ? { x: (t0 + t1) / 2, y: e.c + e.inward * 3 } : { x: e.c + e.inward * 3, y: (t0 + t1) / 2 };
      const top = soffitAt(f, L, m.x, m.y);
      const inDoor = isDoor && t0 >= wc.door.from - 1e-6 && t1 <= wc.door.to + 1e-6;
      if (inDoor) {
        box(t0, t1, wc.door.head, top, 0, T, 'putih'); // ambang atas
        box(t0, t1, 0, wc.door.head, 2, 5, 'kayu'); // daun pintu (tertutup)
      } else box(t0, t1, 0, top, 0, T, 'putih');
    }
  }
  // Kloset (potongan perabot yang sama dengan katalog), diputar 0/90°.
  const cd = FURNITURE_DIMS[wc.closet.type];
  const parts = furnitureParts({ type: wc.closet.type, width: cd.w, depth: cd.d, height: cd.h, mirror: false, params: {} });
  for (const p of parts) {
    let [ax, ay] = [p.min[0], p.min[1]];
    let [bx, by] = [p.max[0], p.max[1]];
    if (wc.closet.rot === 90) [ax, ay, bx, by] = [-by, ax, -ay, bx]; // (x, y) → (−y, x)
    B(wc.closet.x + ax, wc.closet.x + bx, wc.closet.y + ay, wc.closet.y + by, p.min[2] + 1, p.max[2] + 1, p.mat);
  }
}

/** Potongan 3D tangga. */
export function stairParts(f: StairSource, B: Box, C: Box, Pr: Prism): void {
  if (isSpiral(f)) return spiralParts(f, C, Pr);
  const L = stairLayout(f);
  const P = (k: string) => paramValue('tangga', f.params, k);
  const body = Math.round(P('massif'));
  const massive = body === 1;
  const cantilever = body === 2;
  const finish = P('bahan') === 1 ? 'kayu' : 'keramik';
  const rails = Math.round(P('pegangan'));
  const T = 4; // tebal injakan
  const steps = stairSteps(L);
  const kolong = Math.round(P('kolong'));
  for (const s of steps) {
    if (massive) {
      // Kolong: bagian atas jadi pelat bertingkat setebal SLAB, ruang di bawahnya kosong.
      const z0 = kolong > 0 && hollowStep(L, s, f.height) ? Math.max(0, s.z - L.rise - SLAB) : 0;
      B(s.x0, s.x1, s.y0, s.y1, z0, s.z - 2, 'putih');
      B(s.x0, s.x1, s.y0, s.y1, s.z - 2, s.z, finish);
    } else if (cantilever) {
      // Injakan beton tebal tanpa penopang; ujungnya masuk ke dinding di sisi tembok.
      const CT = 14;
      const fl = s.flight;
      let { x0, x1, y0, y1 } = s;
      for (const c of fl.wall) {
        if (fl.axis === 'y') c <= x0 + 1e-6 ? (x0 -= EMBED) : (x1 += EMBED);
        else c <= y0 + 1e-6 ? (y0 -= EMBED) : (y1 += EMBED);
      }
      B(x0, x1, y0, y1, Math.max(0, s.z - CT), s.z - 2, 'putih');
      B(s.x0, s.x1, s.y0, s.y1, s.z - 2, s.z, finish);
    } else {
      B(s.x0, s.x1, s.y0, s.y1, s.z - T, s.z, finish);
      // Rangka tengah bertingkat (seperti balok pemikul zig-zag)
      const fl = s.flight;
      if (fl.axis === 'y') {
        const c = (fl.x0 + fl.x1) / 2;
        B(c - 3, c + 3, s.y0, s.y1, Math.max(0, s.z - T - L.rise), s.z - T, 'gelap');
      } else {
        const c = (fl.y0 + fl.y1) / 2;
        B(s.x0, s.x1, c - 3, c + 3, Math.max(0, s.z - T - L.rise), s.z - T, 'gelap');
      }
    }
  }
  const ld = L.landing;
  if (ld) {
    if (massive) {
      B(ld.x0, ld.x1, ld.y0, ld.y1, kolong > 0 ? ld.z - 16 : 0, ld.z - 2, 'putih');
      B(ld.x0, ld.x1, ld.y0, ld.y1, ld.z - 2, ld.z, finish);
    } else if (cantilever) {
      // Pelat bordes beton tertanam di dinding (sisi tembok bordes), tanpa tiang.
      let { x0, x1, y0, y1 } = ld;
      for (const [ex0, ey0, ex1] of ld.wallEdges) {
        if (ex0 === ex1) ex0 <= ld.x0 + 1e-6 ? (x0 -= EMBED) : (x1 += EMBED);
        else ey0 <= ld.y0 + 1e-6 ? (y0 -= EMBED) : (y1 += EMBED);
      }
      B(x0, x1, y0, y1, ld.z - 16, ld.z - 2, 'putih');
      B(ld.x0, ld.x1, ld.y0, ld.y1, ld.z - 2, ld.z, finish);
    } else {
      B(ld.x0, ld.x1, ld.y0, ld.y1, ld.z - 12, ld.z, finish);
      for (const [x, y] of [
        [ld.x0 + 4, ld.y0 + 4],
        [ld.x1 - 4, ld.y0 + 4],
        [ld.x0 + 4, ld.y1 - 4],
        [ld.x1 - 4, ld.y1 - 4],
      ])
        B(x - 4, x + 4, y - 4, y + 4, 0, ld.z - 12, 'gelap');
    }
  }
  const wc = stairWc(f);
  if (wc) wcParts(f, L, wc, B);
  if (rails <= 0) return;
  // Pegangan: tiang tiap anak tangga + pegangan bertingkat 90 cm di atas injakan.
  const RH = 90;
  for (const s of steps) {
    const fl = s.flight;
    const sides = rails >= 2 ? [...fl.open, ...fl.wall] : fl.open;
    for (const c0 of sides) {
      if (fl.axis === 'y') {
        const c = c0 < (fl.x0 + fl.x1) / 2 ? c0 + 3 : c0 - 3;
        const ym = (s.y0 + s.y1) / 2;
        B(c - 1, c + 1, ym - 1, ym + 1, s.z, s.z + RH, 'logam');
        B(c - 2, c + 2, s.y0, s.y1, s.z + RH - 4, s.z + RH, 'logam');
      } else {
        const c = c0 < (fl.y0 + fl.y1) / 2 ? c0 + 3 : c0 - 3;
        const xm = (s.x0 + s.x1) / 2;
        B(xm - 1, xm + 1, c - 1, c + 1, s.z, s.z + RH, 'logam');
        B(s.x0, s.x1, c - 2, c + 2, s.z + RH - 4, s.z + RH, 'logam');
      }
    }
  }
  if (ld) {
    const edges = rails >= 2 ? [...ld.openEdges, ...ld.wallEdges] : ld.openEdges;
    for (const [x0, y0, x1, y1] of edges) {
      const inX = x0 === x1 ? (x0 < (ld.x0 + ld.x1) / 2 ? 3 : -3) : 0;
      const inY = y0 === y1 ? (y0 < (ld.y0 + ld.y1) / 2 ? 3 : -3) : 0;
      const ax = x0 + inX;
      const ay = y0 + inY;
      const bx = x1 + inX;
      const by = y1 + inY;
      B(Math.min(ax, bx) - 2, Math.max(ax, bx) + 2, Math.min(ay, by) - 2, Math.max(ay, by) + 2, ld.z + RH - 4, ld.z + RH, 'logam');
      const len = Math.hypot(bx - ax, by - ay);
      const n = Math.max(1, Math.round(len / 25));
      for (let i = 0; i <= n; i++) {
        const x = ax + ((bx - ax) * i) / n;
        const y = ay + ((by - ay) * i) / n;
        B(x - 1, x + 1, y - 1, y + 1, ld.z, ld.z + RH, 'logam');
      }
    }
  }
}

// ---------------------------------------------------------------- spiral

type Prism = (pts: [number, number][], z0: number, z1: number, mat: FurnMat) => void;

export const isSpiral = (f: StairSource) => Math.round(paramValue('tangga', f.params, 'bentuk')) === 3;

export interface SpiralTread {
  /** Sudut awal & akhir (radian, bingkai lokal, 0 = +x); a1 < a0 karena naik searah jarum jam. */
  a0: number;
  a1: number;
  z: number;
}

export interface SpiralLayout {
  /** Jari-jari luar, tiang, dan garis jalan. */
  R: number;
  r: number;
  rw: number;
  total: number;
  rise: number;
  /** Sudut tiap injakan (radian). */
  step: number;
  treads: SpiralTread[];
}

/**
 * Tangga spiral di tengah tapak (diameter = sisi terpendek). Mulai di sisi kiri (sudut 180°) dengan arah naik ke
 * belakang (+y), berputar searah jarum jam (belok kanan) sejauh "putaran" derajat. Injakan teratas setinggi lantai atas.
 */
export function spiralLayout(f: StairSource): SpiralLayout {
  const P = (k: string) => paramValue('tangga', f.params, k);
  const R = Math.min(f.width, f.depth) / 2;
  const r = clamp(P('tiang') / 2, 3, Math.max(3, R - 30));
  const total = Math.max(3, Math.round(f.height / IDEAL_RISE));
  const rise = f.height / total;
  const sweep = (clamp(P('putaran'), 90, 1080) * Math.PI) / 180;
  const step = sweep / total;
  const treads = Array.from({ length: total }, (_, i) => ({ a0: Math.PI - i * step, a1: Math.PI - (i + 1) * step, z: (i + 1) * rise }));
  return { R, r, rw: r + (R - r) * 0.55, total, rise, step, treads };
}

/** Poligon cembung satu injakan antara jari-jari r0 dan r1 (berlawanan jarum jam). */
export function spiralTreadPoly(t: Pick<SpiralTread, 'a0' | 'a1'>, r0: number, r1: number): [number, number][] {
  const lo = Math.min(t.a0, t.a1);
  const hi = Math.max(t.a0, t.a1);
  const n = Math.max(2, Math.ceil(((hi - lo) * 180) / Math.PI / 8));
  const pts: [number, number][] = [[r0 * Math.cos(lo), r0 * Math.sin(lo)]];
  for (let i = 0; i <= n; i++) {
    const a = lo + ((hi - lo) * i) / n;
    pts.push([r1 * Math.cos(a), r1 * Math.sin(a)]);
  }
  pts.push([r0 * Math.cos(hi), r0 * Math.sin(hi)]);
  return pts;
}

/** Garis jalan spiral (titik-titik busur) untuk panah naik di denah. */
export function spiralPath(S: SpiralLayout): [number, number][] {
  const a0 = S.treads[0].a0;
  const a1 = S.treads[S.treads.length - 1].a1;
  const n = Math.max(8, Math.ceil(Math.abs(a0 - a1) / (Math.PI / 24)));
  return Array.from({ length: n + 1 }, (_, i): [number, number] => {
    const a = a0 + ((a1 - a0) * i) / n;
    return [S.rw * Math.cos(a), S.rw * Math.sin(a)];
  });
}

function spiralParts(f: StairSource, C: Box, Pr: Prism): void {
  const S = spiralLayout(f);
  const P = (k: string) => paramValue('tangga', f.params, k);
  const finish = P('bahan') === 1 ? 'kayu' : 'keramik';
  const rails = Math.round(P('pegangan'));
  const RH = 90;
  const { R, r } = S;
  // Tiang tengah (sampai pegangan di atas injakan teratas bila ada pegangan).
  C(-r, r, -r, r, 0, f.height + (rails > 0 ? RH : 0), 'logam');
  for (const t of S.treads) {
    Pr(spiralTreadPoly(t, r * 0.5, R), t.z - 4, t.z, finish);
    // Pelat besi penopang di bawah injakan (lebih sempit dari injakan).
    const mid = (t.a0 + t.a1) / 2;
    const half = Math.abs(t.a0 - t.a1) * 0.3;
    Pr(spiralTreadPoly({ a0: mid - half, a1: mid + half }, r * 0.5, R - 8), t.z - 7, t.z - 4, 'gelap');
  }
  if (rails <= 0) return;
  // Pegangan sisi luar: tiang tiap injakan + pegangan bertingkat 90 cm di atas injakan.
  for (const t of S.treads) {
    const mid = (t.a0 + t.a1) / 2;
    const x = (R - 3) * Math.cos(mid);
    const y = (R - 3) * Math.sin(mid);
    C(x - 1, x + 1, y - 1, y + 1, t.z, t.z + RH, 'logam');
    Pr(spiralTreadPoly(t, R - 5, R - 1), t.z + RH - 4, t.z + RH, 'logam');
  }
}
