// Tangga (jenis perabot 'tangga'): tata letak lurus / L (bordes di sudut) / U, dipakai 2D, 3D, ekspor & Blender.
// Bingkai lokal perabot: x = lebar (−W/2..W/2), y = dalam (−D/2 depan .. D/2 belakang), z dari lantai.
// Naik dimulai dari sisi depan (−y). Bentuk L berbelok ke kanan (tombol cermin = belok kiri).
import type { Furniture } from '../model/types';
import { paramValue } from '../model/furniture';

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

type Box = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, mat: 'putih' | 'keramik' | 'kayu' | 'logam' | 'gelap') => void;

/** Potongan 3D tangga (box saja). */
export function stairParts(f: StairSource, B: Box): void {
  const L = stairLayout(f);
  const P = (k: string) => paramValue('tangga', f.params, k);
  const body = Math.round(P('massif'));
  const massive = body === 1;
  const cantilever = body === 2;
  const finish = P('bahan') === 1 ? 'kayu' : 'keramik';
  const rails = Math.round(P('pegangan'));
  const T = 4; // tebal injakan
  const steps = stairSteps(L);
  for (const s of steps) {
    if (massive) {
      B(s.x0, s.x1, s.y0, s.y1, 0, s.z - 2, 'putih');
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
      B(ld.x0, ld.x1, ld.y0, ld.y1, 0, ld.z - 2, 'putih');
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
