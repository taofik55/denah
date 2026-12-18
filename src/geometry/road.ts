// Jalan di depan kavling: sejajar sisi kavling yang paling menghadap arah pilihan, menurun sepanjang jalan.
// Dipakai tampilan 2D, 3D, ekspor (derived) dan Blender.
import type { Compass, Plan, Road } from '../model/types';
import { V, add, dot, len, norm, scale, sub } from './vec';
import { signedArea } from './polygon';

export interface V3 {
  x: number;
  y: number;
  z: number;
}

export const COMPASS_VEC: Record<Compass, V> = {
  utara: { x: 0, y: 1 },
  selatan: { x: 0, y: -1 },
  timur: { x: 1, y: 0 },
  barat: { x: -1, y: 0 },
};

/** Arah sepanjang jalan yang boleh dipilih untuk "turun ke", menurut sisi jalan. */
export const alongOptions = (side: Compass): [Compass, Compass] =>
  side === 'barat' || side === 'timur' ? ['utara', 'selatan'] : ['timur', 'barat'];

export const defaultRoad = (): Road => ({ side: 'barat', width: 600, gap: 50, slope: 3, downTo: 'utara', level: -20 });

/** Kemiringan dalam persen dari derajat. */
export const gradePct = (deg: number) => Math.tan((deg * Math.PI) / 180) * 100;

export interface RoadGeom {
  /** Sisi kavling acuan (a → b) dan titik tengahnya. */
  a: V;
  b: V;
  mid: V;
  /** Satuan sepanjang sisi (a → b) dan normal ke luar kavling. */
  t: V;
  n: V;
  /** Tinggi jalan (cm) di proyeksi titik p. */
  zAt: (p: V) => number;
  /** Arah turun (satuan, ±t). */
  down: V;
  /** Permukaan aspal: [dekat-awal, dekat-akhir, jauh-akhir, jauh-awal]. */
  road: V3[];
  /** Bahu/selokan antara batas kavling dan aspal (null bila gap 0). */
  shoulder: V3[] | null;
  /** Talud tegak di batas kavling dari lantai 0 turun ke tinggi jalan (null bila jalan tidak lebih rendah). */
  talud: V3[] | null;
  /** Garis tengah (untuk marka). */
  center: [V3, V3];
  /** Tinggi jalan di depan kedua ujung sisi kavling (a, b). */
  edgeZ: [number, number];
  /** Panjang jalan yang digambar di luar ujung sisi kavling (cm). */
  ext: number;
}

/** Poligon batas: kavling, atau kotak pembungkus rumah (+1 m) bila tanpa kavling. */
export function boundaryPolygon(plan: Plan): V[] | null {
  const lp = plan.lot.polygon;
  if (lp.length >= 3) return lp.map(([x, y]) => ({ x, y }));
  if (!plan.nodes.length) return null;
  const xs = plan.nodes.map((n) => n.x);
  const ys = plan.nodes.map((n) => n.y);
  const m = 100;
  const [x0, x1, y0, y1] = [Math.min(...xs) - m, Math.max(...xs) + m, Math.min(...ys) - m, Math.max(...ys) + m];
  return [
    { x: x0, y: y0 },
    { x: x1, y: y0 },
    { x: x1, y: y1 },
    { x: x0, y: y1 },
  ];
}

export function roadGeom(plan: Plan, road: Road | null = plan.road): RoadGeom | null {
  if (!road) return null;
  const poly = boundaryPolygon(plan);
  if (!poly) return null;
  const ccw = signedArea(poly) > 0;
  const want = COMPASS_VEC[road.side];
  // Sisi yang paling menghadap arah pilihan; bila beberapa hampir sama, pilih yang terpanjang.
  let best: { a: V; b: V; score: number } | null = null;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const d = sub(b, a);
    const L = len(d);
    if (L < 1) continue;
    const t = scale(d, 1 / L);
    const n = ccw ? { x: t.y, y: -t.x } : { x: -t.y, y: t.x };
    const facing = dot(n, want);
    if (facing < 0.3) continue;
    const score = facing * 1000 + Math.min(L, 5000) * (facing > 0.9 ? 1 : 0.2);
    if (!best || score > best.score) best = { a, b, score };
  }
  if (!best) return null;
  const { a, b } = best;
  const t = norm(sub(b, a));
  const n = ccw ? { x: t.y, y: -t.x } : { x: -t.y, y: t.x };
  const mid = scale(add(a, b), 0.5);
  const dsign = Math.sign(dot(t, COMPASS_VEC[road.downTo])) || 1;
  const down = scale(t, dsign);
  const k = Math.tan((Math.max(0, road.slope) * Math.PI) / 180);
  const zAt = (p: V) => road.level - k * dot(sub(p, mid), down);
  const ext = 1500;
  const L = len(sub(b, a));
  const s0 = add(a, scale(t, -ext));
  const s1 = add(a, scale(t, L + ext));
  const P3 = (p: V): V3 => ({ x: p.x, y: p.y, z: zAt(p) });
  const off = (p: V, o: number) => add(p, scale(n, o));
  const g = Math.max(0, road.gap);
  const road4 = [P3(off(s0, g)), P3(off(s1, g)), P3(off(s1, g + road.width)), P3(off(s0, g + road.width))];
  const shoulder = g > 0.5 ? [P3(s0), P3(s1), P3(off(s1, g)), P3(off(s0, g))] : null;
  const za = zAt(a);
  const zb = zAt(b);
  const talud = za < -0.5 || zb < -0.5 ? [{ x: a.x, y: a.y, z: 0 }, { x: b.x, y: b.y, z: 0 }, { x: b.x, y: b.y, z: Math.min(0, zb) }, { x: a.x, y: a.y, z: Math.min(0, za) }] : null;
  const c = g + road.width / 2;
  return {
    a,
    b,
    mid,
    t,
    n,
    zAt,
    down,
    road: road4,
    shoulder,
    talud,
    center: [P3(off(s0, c)), P3(off(s1, c))],
    edgeZ: [za, zb],
    ext,
  };
}
