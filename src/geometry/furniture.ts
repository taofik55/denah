// Perabot: pembuatan, bingkai lokal, potongan 3D (dipakai tampilan 3D, ekspor, dan Blender), snap ke tembok.
import type { Furniture, FurnitureType, Plan } from '../model/types';
import { FLOOR_ZONE_MATERIALS, FURNITURE, clampParam, paramValue } from '../model/furniture';
import { newId } from '../model/ids';
import { V, add, dist, dot, left, norm, round2, scale, sub } from './vec';
import { roomAtPoint } from './rooms';
import { openingStartFromA, wallEnds } from './walls';
import { stairParts } from './stairs';

// ---------------------------------------------------------------- dasar

/** Nama bawaan: label katalog; zona lantai memakai nama bahannya (mis. "Rumput sintetis"). */
export function defaultFurnitureName(type: FurnitureType, params: Record<string, number>): string {
  if (type === 'zona_lantai') {
    const v = paramValue(type, params, 'bahan');
    return FLOOR_ZONE_MATERIALS.find((m) => m.v === v)?.label ?? FURNITURE[type].label;
  }
  return FURNITURE[type].label;
}

export function makeFurniture(type: FurnitureType, p: V, patch: Partial<Furniture> = {}): Furniture {
  const d = FURNITURE[type];
  const params: Record<string, number> = {};
  for (const q of d.params) params[q.key] = q.def;
  return {
    id: newId('f'),
    type,
    name: defaultFurnitureName(type, { ...params, ...(patch.params ?? {}) }),
    x: round2(p.x),
    y: round2(p.y),
    rotation: 0,
    width: d.w,
    depth: d.d,
    height: d.h,
    elevation: d.elevation ?? 0,
    mirror: false,
    params,
    notes: '',
    ...patch,
  };
}

export const getFurniture = (plan: Plan, id: string) => plan.furniture.find((f) => f.id === id);

/** Normalisasi sudut ke [0, 360), dibulatkan 0,01°. */
export function normAngle(deg: number): number {
  const a = ((deg % 360) + 360) % 360;
  const r = round2(a);
  return r >= 360 ? 0 : r;
}

/** Sumbu lokal perabot di koordinat denah: ex = arah lebar, ey = arah dalam (ke belakang). */
export function furnitureAxes(rotation: number): { ex: V; ey: V } {
  const r = (rotation * Math.PI) / 180;
  const c = Math.cos(r);
  const s = Math.sin(r);
  return { ex: { x: c, y: s }, ey: { x: -s, y: c } };
}

/** Titik lokal (lx, ly) → koordinat denah. */
export function furnitureToWorld(f: Pick<Furniture, 'x' | 'y' | 'rotation'>, lx: number, ly: number): V {
  const { ex, ey } = furnitureAxes(f.rotation);
  return { x: f.x + ex.x * lx + ey.x * ly, y: f.y + ex.y * lx + ey.y * ly };
}

/** Sudut tapak (berlawanan jarum jam): kiri-depan, kanan-depan, kanan-belakang, kiri-belakang. */
export function furnitureCorners(f: Pick<Furniture, 'x' | 'y' | 'rotation' | 'width' | 'depth'>): V[] {
  const w = f.width / 2;
  const d = f.depth / 2;
  return [
    furnitureToWorld(f, -w, -d),
    furnitureToWorld(f, w, -d),
    furnitureToWorld(f, w, d),
    furnitureToWorld(f, -w, d),
  ];
}

/** Ketinggian dasar perabot (cm): level lantai ruangan tempat titik tengahnya + elevasi. */
export function furnitureBase(plan: Plan, f: Furniture): number {
  return (roomAtPoint(plan, f)?.floorLevel ?? 0) + f.elevation;
}

/** Ubah ukuran/parameter dengan validasi sederhana. Kembalikan pesan kesalahan bila tidak valid. */
export function updateFurniture(plan: Plan, id: string, patch: Partial<Furniture>): string | null {
  const f = getFurniture(plan, id);
  if (!f) return 'Perabot tidak ditemukan.';
  const next = { ...f, ...patch, params: { ...f.params, ...(patch.params ?? {}) } };
  for (const k of ['width', 'depth', 'height'] as const) {
    if (!(next[k] >= 1)) return 'Ukuran perabot minimal 1 cm.';
  }
  if (!(next.elevation >= 0)) return 'Tinggi dari lantai tidak boleh negatif.';
  for (const q of FURNITURE[next.type].params) {
    if (q.key in next.params) next.params[q.key] = clampParam(q, next.params[q.key]);
  }
  // Nama yang masih bawaan ikut berganti saat jenis/bahan berubah.
  if (patch.name === undefined && f.name === defaultFurnitureName(f.type, f.params)) next.name = defaultFurnitureName(next.type, next.params);
  next.rotation = normAngle(next.rotation);
  next.x = round2(next.x);
  next.y = round2(next.y);
  Object.assign(f, next);
  return null;
}

// ---------------------------------------------------------------- potongan 3D

export type FurnMat =
  | 'kain'
  | 'bantal'
  | 'kasur'
  | 'selimut'
  | 'kayu'
  | 'kayuMuda'
  | 'kayuGelap'
  | 'putih'
  | 'keramik'
  | 'dalam'
  | 'logam'
  | 'gelap'
  | 'batu'
  | 'kaca'
  | 'air'
  | 'layar'
  | 'rumput'
  | 'koral'
  | 'kerikil'
  | 'deck'
  | 'karpet'
  | 'batuAlam';

export const FURN_MATS: FurnMat[] = [
  'kain',
  'bantal',
  'kasur',
  'selimut',
  'kayu',
  'kayuMuda',
  'kayuGelap',
  'putih',
  'keramik',
  'dalam',
  'logam',
  'gelap',
  'batu',
  'kaca',
  'air',
  'layar',
  'rumput',
  'koral',
  'kerikil',
  'deck',
  'karpet',
  'batuAlam',
];

/** Material 3D per bahan zona lantai (urut sesuai FLOOR_ZONE_MATERIALS). */
export const FLOOR_ZONE_MATS: FurnMat[] = ['rumput', 'koral', 'kerikil', 'deck', 'keramik', 'karpet', 'batuAlam'];

/**
 * Potongan perabot dalam bingkai lokal (cm): x = lebar (−W/2..W/2), y = dalam (−D/2 depan .. D/2 belakang),
 * z dari dasar perabot. 'cyl' = silinder elips yang mengisi kotak [min, max], sumbunya z atau y.
 */
export interface FurnPart {
  shape: 'box' | 'cyl';
  axis: 'z' | 'y';
  min: [number, number, number];
  max: [number, number, number];
  mat: FurnMat;
}

export function furnitureParts(f: Pick<Furniture, 'type' | 'width' | 'depth' | 'height' | 'mirror' | 'params'>): FurnPart[] {
  const W = f.width;
  const D = f.depth;
  const H = f.height;
  const P = (k: string) => paramValue(f.type, f.params, k);
  const out: FurnPart[] = [];
  const put = (shape: 'box' | 'cyl', axis: 'z' | 'y', x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, mat: FurnMat) => {
    const a: [number, number, number] = [Math.min(x0, x1), Math.min(y0, y1), Math.min(z0, z1)];
    const b: [number, number, number] = [Math.max(x0, x1), Math.max(y0, y1), Math.max(z0, z1)];
    if (b[0] - a[0] < 0.05 || b[1] - a[1] < 0.05 || b[2] - a[2] < 0.05) return;
    out.push({ shape, axis, min: a, max: b, mat });
  };
  const B = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, mat: FurnMat) => put('box', 'z', x0, x1, y0, y1, z0, z1, mat);
  const C = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, mat: FurnMat, axis: 'z' | 'y' = 'z') =>
    put('cyl', axis, x0, x1, y0, y1, z0, z1, mat);
  const w2 = W / 2;
  const d2 = D / 2;

  switch (f.type) {
    case 'kasur': {
      const hbT = Math.min(6, D * 0.1);
      const m = Math.min(25, H * 0.55);
      B(-w2, w2, -d2, d2 - hbT, 0, H - m, 'kayu');
      B(-w2 + 1, w2 - 1, -d2 + 1, d2 - hbT, H - m, H, 'kasur');
      B(-w2, w2, d2 - hbT, d2, 0, Math.max(H, P('sandaran')), 'kayu');
      B(-w2 + 0.5, w2 - 0.5, -d2 + 0.5, -d2 + (D - hbT) * 0.62, H, H + 3, 'selimut');
      const n = P('bantal');
      if (n > 0) {
        const slot = (W - 10) / n;
        const pw = Math.min(70, slot - 6);
        const yb = d2 - hbT - 4;
        for (let i = 0; i < n; i++) {
          const cx = -w2 + 5 + slot * (i + 0.5);
          B(cx - pw / 2, cx + pw / 2, yb - Math.min(35, D * 0.2), yb, H, H + 12, 'bantal');
        }
      }
      break;
    }
    case 'sofa': {
      const bk = Math.min(22, D * 0.3);
      const a = Math.min(P('lengan'), W / 4);
      const s = Math.min(P('tinggiDuduk'), H);
      B(-w2, w2, d2 - bk, d2, 0, H, 'kain');
      if (a > 0) {
        B(-w2, -w2 + a, -d2, d2 - bk, 0, Math.min(H, s + 20), 'kain');
        B(w2 - a, w2, -d2, d2 - bk, 0, Math.min(H, s + 20), 'kain');
      }
      const n = Math.max(1, P('dudukan'));
      const cw = (W - 2 * a) / n;
      for (let i = 0; i < n; i++) {
        const x0 = -w2 + a + cw * i;
        B(x0 + 0.5, x0 + cw - 0.5, -d2, d2 - bk, 0, s, 'bantal');
      }
      break;
    }
    case 'sofa_l': {
      const sd = Math.min(P('dalamDuduk'), D, W);
      const bk = Math.min(22, sd * 0.3);
      const a = Math.min(P('lengan'), W / 4);
      const s = Math.min(P('tinggiDuduk'), H);
      const armH = Math.min(H, s + 20);
      B(-w2, w2, d2 - bk, d2, 0, H, 'kain');
      B(-w2, -w2 + bk, -d2, d2 - bk, 0, H, 'kain');
      // Dudukan sisi panjang (sepanjang belakang)
      const mainLen = W - bk - a;
      const nm = Math.max(1, Math.round(mainLen / 65));
      for (let i = 0; i < nm; i++) {
        const x0 = -w2 + bk + (mainLen * i) / nm;
        B(x0 + 0.5, x0 + mainLen / nm - 0.5, d2 - sd, d2 - bk, 0, s, 'bantal');
      }
      if (a > 0) B(w2 - a, w2, d2 - sd, d2 - bk, 0, armH, 'kain');
      // Dudukan sisi L (ke depan)
      const legLen = D - sd - a;
      if (legLen > 1) {
        const nl = Math.max(1, Math.round(legLen / 65));
        for (let i = 0; i < nl; i++) {
          const y1 = d2 - sd - (legLen * i) / nl;
          B(-w2 + bk, -w2 + sd, y1 - legLen / nl + 0.5, y1 - 0.5, 0, s, 'bantal');
        }
      }
      if (a > 0 && D - sd > 1) B(-w2 + bk, -w2 + sd, -d2, -d2 + a, 0, armH, 'kain');
      break;
    }
    case 'kursi': {
      const s = Math.min(P('tinggiDuduk'), H);
      B(-w2, w2, -d2, d2, s - 4, s, 'kayu');
      const l = Math.min(4, W / 4, D / 4);
      for (const [x, y] of [
        [-w2, -d2],
        [w2 - l, -d2],
        [w2 - l, d2 - l],
        [-w2, d2 - l],
      ])
        B(x, x + l, y, y + l, 0, s - 4, 'kayuGelap');
      B(-w2, w2, d2 - 4, d2, s, H, 'kayu');
      break;
    }
    case 'meja': {
      const t = Math.min(4, H / 4);
      B(-w2, w2, -d2, d2, H - t, H, 'kayu');
      const l = Math.min(5, W / 5, D / 5);
      const ins = Math.min(3, W / 10, D / 10);
      for (const [x, y] of [
        [-w2 + ins, -d2 + ins],
        [w2 - ins - l, -d2 + ins],
        [w2 - ins - l, d2 - ins - l],
        [-w2 + ins, d2 - ins - l],
      ])
        B(x, x + l, y, y + l, 0, H - t, 'kayuGelap');
      break;
    }
    case 'meja_tv': {
      const pl = Math.min(8, H * 0.2);
      B(-w2 + 3, w2 - 3, -d2 + 3, d2 - 3, 0, pl, 'gelap');
      B(-w2, w2, -d2, d2, pl, H, 'kayu');
      const tv = P('tv');
      if (tv > 0) {
        const th = tv * 0.5625;
        B(-15, 15, -10, 10, H, H + 1, 'gelap');
        B(-3, 3, -2, 2, H + 1, H + 7, 'gelap');
        B(-tv / 2, tv / 2, -2, 2, H + 7, H + 7 + th, 'layar');
      }
      break;
    }
    case 'rak': {
      const t = Math.min(2, W / 10);
      const n = Math.max(1, P('susun'));
      B(-w2, -w2 + t, -d2, d2, 0, H, 'kayu');
      B(w2 - t, w2, -d2, d2, 0, H, 'kayu');
      B(-w2 + t, w2 - t, d2 - 1, d2, 0, H, 'kayuGelap');
      for (let i = 0; i <= n; i++) {
        const z = ((H - t) * i) / n;
        B(-w2 + t, w2 - t, -d2, d2 - 1, z, z + t, 'kayu');
      }
      break;
    }
    case 'drawer': {
      const pl = Math.min(6, H * 0.1);
      const rows = Math.max(1, P('laci'));
      const cols = Math.max(1, P('kolom'));
      B(-w2 + 2, w2 - 2, -d2 + 3, d2, 0, pl, 'gelap');
      B(-w2, w2, -d2 + 1.5, d2, pl, H, 'kayu');
      const cw = W / cols;
      const rh = (H - pl) / rows;
      for (let c = 0; c < cols; c++) {
        for (let r = 0; r < rows; r++) {
          const x0 = -w2 + cw * c;
          const z0 = pl + rh * r;
          B(x0 + 0.5, x0 + cw - 0.5, -d2, -d2 + 1.5, z0 + 0.5, z0 + rh - 0.5, 'kayuMuda');
          const cx = x0 + cw / 2;
          const zc = z0 + rh / 2;
          const hw = Math.min(6, cw / 4);
          B(cx - hw, cx + hw, -d2 - 2, -d2, zc - 1, zc + 1, 'logam');
        }
      }
      break;
    }
    case 'lemari': {
      const k = Math.max(1, P('pintu'));
      B(-w2, w2, -d2 + 2, d2, 0, H, 'kayu');
      const dw = W / k;
      const hh = Math.min(25, H * 0.3);
      const zc = Math.min(H * 0.5, 110);
      for (let i = 0; i < k; i++) {
        const x0 = -w2 + dw * i;
        B(x0 + 0.3, x0 + dw - 0.3, -d2, -d2 + 2, 0.3, H - 0.3, 'kayuMuda');
        // Pegangan di tepi pintu yang dekat tengah lemari; pintu tunggal / tengah: tepi kanan.
        const mid = x0 + dw / 2;
        const hx = k === 1 || Math.abs(mid) < 1e-6 ? x0 + dw - 4 : mid < 0 ? x0 + dw - 4 : x0 + 4;
        B(hx - 1, hx + 1, -d2 - 2, -d2, zc - hh / 2, zc + hh / 2, 'logam');
      }
      break;
    }
    case 'meja_dapur': {
      const pl = Math.min(10, H * 0.15);
      const top = Math.min(4, H / 5);
      B(-w2, w2, -d2 + 6, d2, 0, pl, 'gelap');
      B(-w2, w2, -d2 + 2, d2, pl, H - top, 'kayu');
      const nd = Math.max(1, Math.round(W / 50));
      for (let i = 0; i < nd; i++) {
        const x0 = -w2 + (W * i) / nd;
        B(x0 + 0.3, x0 + W / nd - 0.3, -d2, -d2 + 2, pl + 0.5, H - top - 0.5, 'kayuMuda');
      }
      B(-w2, w2, -d2 - 1, d2, H - top, H, 'batu');
      let sinkX0 = w2;
      if (P('bakCuci') > 0) {
        const sw = Math.min(70, W * 0.4);
        const sdp = Math.min(45, D - 15);
        const cx = w2 - sw / 2 - Math.min(15, W * 0.05);
        sinkX0 = cx - sw / 2;
        B(cx - sw / 2, cx + sw / 2, -d2 + 6, -d2 + 6 + sdp, H, H + 0.3, 'logam');
        B(cx - 1.5, cx + 1.5, d2 - 8, d2 - 5, H, H + 25, 'logam');
        B(cx - 1.5, cx + 1.5, d2 - 20, d2 - 8, H + 22, H + 25, 'logam');
      }
      const nt = P('tungku');
      if (nt > 0) {
        const kw = Math.min(nt * 30, Math.max(30, sinkX0 + w2 - 10));
        const cx = -w2 + kw / 2 + 5;
        const kd = Math.min(45, D - 15);
        const y0 = -d2 + 6;
        B(cx - kw / 2, cx + kw / 2, y0, y0 + kd, H, H + 1, 'gelap');
        const r = Math.min(9, kw / nt / 2 - 2, kd / 2 - 3);
        for (let i = 0; i < nt; i++) {
          const bx = cx - kw / 2 + (kw * (i + 0.5)) / nt;
          const by = y0 + kd / 2;
          if (r > 1) C(bx - r, bx + r, by - r, by + r, H + 1, H + 2.5, 'logam');
        }
      }
      break;
    }
    case 'kulkas': {
      const t = Math.min(4, D * 0.1);
      const model = P('pintu');
      B(-w2, w2, -d2 + t, d2, 0, H, 'putih');
      const front = (x0: number, x1: number, z0: number, z1: number) => B(x0, x1, -d2, -d2 + t, z0, z1, 'putih');
      const handle = (x: number, z0: number, z1: number) => B(x - 1, x + 1, -d2 - 3, -d2, z0, z1, 'logam');
      if (model === 3) {
        front(-w2, -0.5, 2, H);
        front(0.5, w2, 2, H);
        handle(-3, H * 0.4, H * 0.7);
        handle(3, H * 0.4, H * 0.7);
      } else if (model === 2) {
        const zs = H * 0.7;
        front(-w2, w2, 2, zs - 0.5);
        front(-w2, w2, zs + 0.5, H);
        handle(w2 - 4, H * 0.45, H * 0.65);
        handle(w2 - 4, H * 0.73, H * 0.83);
      } else {
        front(-w2, w2, 2, H);
        handle(w2 - 4, H * 0.5, H * 0.75);
      }
      break;
    }
    case 'mesin_cuci': {
      const mode = P('bukaan');
      if (mode === 0) {
        B(-w2, w2, -d2, d2, 0, H, 'putih');
        B(-w2 + 3, w2 - 3, -d2 - 0.5, -d2, H - 12, H - 3, 'gelap');
        const r = Math.min(W, H - 12) * 0.32;
        const zc = (H - 12) * 0.5 + 2;
        C(-r, r, -d2 - 2, -d2, zc - r, zc + r, 'logam', 'y');
        C(-r * 0.75, r * 0.75, -d2 - 2.5, -d2 - 2, zc - r * 0.75, zc + r * 0.75, 'kaca', 'y');
      } else {
        const panelD = Math.min(12, D * 0.2);
        B(-w2, w2, -d2, d2, 0, H, 'putih');
        B(-w2, w2, d2 - panelD, d2, H, H + 10, 'putih');
        B(-w2 + 3, w2 - 3, d2 - panelD - 0.5, d2 - panelD, H + 2, H + 8, 'gelap');
        const yd = D - panelD;
        if (mode === 1) {
          const r = Math.min(W, yd) * 0.38;
          const yc = -d2 + yd / 2;
          C(-r, r, yc - r, yc + r, H, H + 1, 'gelap');
        } else {
          B(-w2 + 3, -1, -d2 + 3, d2 - panelD - 3, H, H + 1, 'kaca');
          B(1, w2 - 3, -d2 + 3, d2 - panelD - 3, H, H + 1, 'gelap');
        }
      }
      break;
    }
    case 'wastafel': {
      const bh = Math.min(16, H * 0.3);
      B(-w2, w2, -d2, d2, H - bh, H, 'keramik');
      C(-w2 + 6, w2 - 6, -d2 + 5, d2 - 10, H, H + 0.3, 'dalam');
      B(-9, 9, d2 - Math.min(22, D * 0.6), d2 - 4, 0, H - bh, 'keramik');
      B(-1.5, 1.5, d2 - 8, d2 - 4, H, H + 15, 'logam');
      B(-1.5, 1.5, d2 - 16, d2 - 8, H + 12, H + 15, 'logam');
      break;
    }
    case 'closet_duduk': {
      const s = Math.min(P('tinggiDuduk'), H);
      const tk = Math.min(20, D * 0.3);
      const yb = d2 - tk;
      B(-w2, w2, yb, d2, s, H, 'keramik');
      B(-W * 0.3, W * 0.3, yb - 15, d2 - 2, 0, s, 'keramik');
      C(-W * 0.3, W * 0.3, -d2 + 8, yb - 2, 0, s - 14, 'keramik');
      C(-w2 + 1, w2 - 1, -d2, yb, s - 14, s - 3, 'keramik');
      C(-w2 + 1, w2 - 1, -d2, yb, s - 3, s, 'putih');
      C(-w2 + 8, w2 - 8, -d2 + 6, yb - 6, s, s + 0.2, 'dalam');
      break;
    }
    case 'closet_jongkok': {
      B(-w2, w2, -d2, d2, 0, H, 'keramik');
      C(-W * 0.28, W * 0.28, -d2 + 6, d2 - D * 0.35, H, H + 0.2, 'dalam');
      B(-w2 + 3, -W * 0.28 - 2, d2 - D * 0.38, d2 - 6, H, H + 0.8, 'keramik');
      B(W * 0.28 + 2, w2 - 3, d2 - D * 0.38, d2 - 6, H, H + 0.8, 'keramik');
      break;
    }
    case 'bak_mandi': {
      const t = Math.min(P('tebal'), W / 3, D / 3);
      B(-w2, w2, -d2, -d2 + t, 0, H, 'keramik');
      B(-w2, w2, d2 - t, d2, 0, H, 'keramik');
      B(-w2, -w2 + t, -d2 + t, d2 - t, 0, H, 'keramik');
      B(w2 - t, w2, -d2 + t, d2 - t, 0, H, 'keramik');
      B(-w2 + t, w2 - t, -d2 + t, d2 - t, 0, H * 0.8, 'air');
      break;
    }
    case 'shower': {
      B(-w2, w2, -d2, d2, 0, 4, 'keramik');
      B(-1.5, 1.5, d2 - 3, d2, 4, H, 'logam');
      B(-1.5, 1.5, d2 - 14, d2 - 3, H - 3, H, 'logam');
      C(-8, 8, d2 - 22, d2 - 6, H - 5, H - 3, 'logam');
      if (P('kaca') > 0) B(-w2, Math.min(w2, W * 0.1), -d2, -d2 + 1, 4, H, 'kaca');
      break;
    }
    case 'tangga':
      stairParts(f, B);
      break;
    case 'zona_lantai':
      B(-w2, w2, -d2, d2, 0, H, FLOOR_ZONE_MATS[P('bahan')] ?? 'rumput');
      break;
    case 'kotak':
    default:
      B(-w2, w2, -d2, d2, 0, H, 'kayu');
  }

  if (f.mirror) {
    for (const p of out) {
      const x0 = -p.max[0];
      const x1 = -p.min[0];
      p.min[0] = x0;
      p.max[0] = x1;
    }
  }
  return out;
}

// ---------------------------------------------------------------- snap ke tembok

export interface FurnitureSnap {
  p: V;
  rotation: number;
  wallIds: string[];
}

/**
 * Tempelkan perabot ke muka tembok terdekat lalu ke tembok tegak lurus kedua (sudut ruangan).
 * Tembok dipilih bila tepi perabot berjarak ≤ tol cm dari muka tembok, atau perabot menembus tembok
 * (didorong keluar ke sisi titik tengahnya). Bila perabot belum sejajar tembok, atau orient = true
 * (perabot baru), perabot diputar supaya sisi belakangnya menempel tembok.
 */
/**
 * Tonjolan (lekukan menonjol) di muka tembok yang mengenai perabot: kedalaman terbesar di sisi sg
 * (+1 = kiri arah A→B) yang rentang u-nya beririsan [u0, u1] dan tingginya beririsan [z0, z1].
 */
function protrusionDepth(plan: Plan, wallId: string, sg: number, u0: number, u1: number, z0: number, z1: number): number {
  let d = 0;
  for (const op of plan.openings) {
    if (op.wallId !== wallId || op.type !== 'lekukan') continue;
    const r = op.recess;
    if (!r || r.mode !== 'menonjol') continue;
    if ((op.swing.side === 'left' ? 1 : -1) !== sg) continue;
    const s = openingStartFromA(plan, op);
    if (s >= u1 - 0.5 || s + op.width <= u0 + 0.5) continue;
    if (op.sill >= z1 - 0.5 || op.head <= z0 + 0.5) continue;
    d = Math.max(d, r.depth);
  }
  return d;
}

export function snapFurnitureToWalls(
  plan: Plan,
  f: Pick<Furniture, 'width' | 'depth' | 'rotation'> & Partial<Pick<Furniture, 'elevation' | 'height' | 'type'>>,
  p: V,
  tol: number,
  orient = false,
): FurnitureSnap {
  let pos = p;
  let rot = f.rotation;
  const used: string[] = [];
  let firstDir: V | null = null;
  for (let pass = 0; pass < 2; pass++) {
    let best: { gap: number; id: string; r: number; p: V; dir: V } | null = null;
    for (const w of plan.walls) {
      if (w.kind === 'separator' || used.includes(w.id)) continue;
      let a: V, b: V;
      try {
        [a, b] = wallEnds(plan, w);
      } catch {
        continue;
      }
      const L = dist(a, b);
      if (L < 1) continue;
      const dir = norm(sub(b, a));
      if (firstDir && Math.abs(dot(dir, firstDir)) > 0.02) continue; // tembok kedua harus tegak lurus
      const n = left(dir);
      const rel = sub(pos, a);
      const u = dot(rel, dir);
      const v = dot(rel, n);
      if (Math.abs(v) < 1e-6) continue;
      const sg = Math.sign(v);
      let r = rot;
      let ax = furnitureAxes(r);
      const aligned = Math.abs(dot(ax.ex, dir)) > 0.999 || Math.abs(dot(ax.ex, n)) > 0.999;
      if (!aligned || (orient && pass === 0)) {
        if (pass > 0) continue;
        const m = scale(n, -sg);
        r = normAngle((Math.atan2(-m.x, m.y) * 180) / Math.PI);
        ax = furnitureAxes(r);
      }
      const halfN = (Math.abs(dot(ax.ex, n)) * f.width) / 2 + (Math.abs(dot(ax.ey, n)) * f.depth) / 2;
      const halfU = (Math.abs(dot(ax.ex, dir)) * f.width) / 2 + (Math.abs(dot(ax.ey, dir)) * f.depth) / 2;
      if (u < -halfU + 1 || u > L + halfU - 1) continue;
      // Tonjolan di muka tembok ikut jadi penghalang (bila rentang & tingginya mengenai perabot).
      const z0 = f.elevation ?? 0;
      const z1 = z0 + (f.height ?? Infinity);
      // Tangga boleh menembus tonjolan (menempel/tertanam di dinding).
      const ledge = f.type === 'tangga' ? 0 : protrusionDepth(plan, w.id, sg, u - halfU, u + halfU, z0, z1);
      const target = w.thickness / 2 + ledge + halfN;
      const signed = Math.abs(v) - target; // < 0 = menembus tembok
      if (signed > tol) continue;
      const gap = Math.abs(signed);
      if (!best || gap < best.gap) best = { gap, id: w.id, r, p: add(pos, scale(n, sg * (target - Math.abs(v)))), dir };
    }
    if (!best) break;
    pos = best.p;
    rot = best.r;
    used.push(best.id);
    firstDir = best.dir;
  }
  return { p: { x: round2(pos.x), y: round2(pos.y) }, rotation: rot, wallIds: used };
}
