// Ukur jarak antara dua objek (Alt + arahkan kursor): garis jarak gaya aplikasi desain, dihitung
// dari kotak pembatas sejajar sumbu tiap objek.
import type { Plan, Selection } from '../model/types';
import { V, dot, sub } from './vec';
import { getOpening, getWall, wallEnds } from './walls';
import { wallLayout } from './openings';
import { edgeWallMap, roomInnerPolygon, wallHeightInfo } from './rooms';
import { furnitureBase, furnitureCorners } from './furniture';

/** Kotak sejajar sumbu (cm). Untuk denah x/y; untuk bidang tembok x = sepanjang tembok, y = tinggi. */
export interface Box {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

/** Bentuk objek untuk diukur: kotak di denah + rentang tinggi dari lantai aktif (cm). */
export interface MeasureShape {
  box: Box;
  z: [number, number];
}

/** Garis jarak 2D: dari a ke b, panjang len. Garis bantu (putus-putus) menyambung ke objek kedua. */
export interface Gap {
  a: V;
  b: V;
  len: number;
  guides: [V, V][];
}

export interface P3 {
  x: number;
  y: number;
  z: number;
}

/** Garis jarak 3D (denah x/y, z tinggi dari lantai aktif). `face`: boleh digeser ke muka tembok yang menghadap kamera. */
export interface Gap3 {
  a: P3;
  b: P3;
  len: number;
  guides: [P3, P3][];
  face?: { n: V; off: number };
}

const MIN = 0.5;

function boxOf(ps: V[]): Box {
  const xs = ps.map((p) => p.x);
  const ys = ps.map((p) => p.y);
  return {
    x0: Math.min(...xs),
    x1: Math.max(...xs),
    y0: Math.min(...ys),
    y1: Math.max(...ys),
  };
}

/** Rentang bukaan di tembok: s..e sepanjang as dari A (cm), atau null. */
function openingSpan(plan: Plan, id: string) {
  const op = getOpening(plan, id);
  const w = op && getWall(plan, op.wallId);
  if (!op || !w) return null;
  const L = wallLayout(plan, w);
  const o = L.ops.find((x) => x.op.id === id);
  if (!o) return null;
  return { op, L, s: o.s, e: o.e };
}

export function measureShape(plan: Plan, sel: Selection): MeasureShape | null {
  if (!sel) return null;
  switch (sel.kind) {
    case 'node': {
      const n = plan.nodes.find((q) => q.id === sel.id);
      return n ? { box: { x0: n.x, x1: n.x, y0: n.y, y1: n.y }, z: [0, 0] } : null;
    }
    case 'wall': {
      const w = getWall(plan, sel.id);
      if (!w) return null;
      const [a, b] = wallEnds(plan, w);
      const L = wallLayout(plan, w);
      const h = w.kind === 'separator' ? 0 : w.thickness / 2;
      const ps = [a, b].flatMap((p) => [
        { x: p.x + L.n.x * h, y: p.y + L.n.y * h },
        { x: p.x - L.n.x * h, y: p.y - L.n.y * h },
      ]);
      const hi = wallHeightInfo(plan, w);
      return { box: boxOf(ps), z: [hi.base, hi.top] };
    }
    case 'room': {
      const r = plan.rooms.find((q) => q.id === sel.id);
      if (!r) return null;
      const inner = roomInnerPolygon(plan, r, edgeWallMap(plan));
      if (inner.length < 3) return null;
      return { box: boxOf(inner), z: [r.floorLevel ?? 0, r.floorLevel ?? 0] };
    }
    case 'opening': {
      const sp = openingSpan(plan, sel.id);
      if (!sp) return null;
      const { L, s, e, op } = sp;
      const h = L.wall.thickness / 2;
      const ps = [s, e].flatMap((u) => {
        const c = { x: L.a.x + L.dir.x * u, y: L.a.y + L.dir.y * u };
        return [
          { x: c.x + L.n.x * h, y: c.y + L.n.y * h },
          { x: c.x - L.n.x * h, y: c.y - L.n.y * h },
        ];
      });
      return { box: boxOf(ps), z: [L.base + op.sill, L.base + op.head] };
    }
    case 'furniture': {
      const f = plan.furniture.find((q) => q.id === sel.id);
      if (!f) return null;
      const base = furnitureBase(plan, f);
      return { box: boxOf(furnitureCorners(f)), z: [base, base + f.height] };
    }
  }
  return null;
}

const overlap = (a0: number, a1: number, b0: number, b1: number): [number, number] | null => {
  const lo = Math.max(a0, b0);
  const hi = Math.min(a1, b1);
  return hi >= lo - 1e-6 ? [lo, hi] : null;
};

/**
 * Garis jarak antara kotak A (terpilih) dan B (ditunjuk):
 * - terpisah di satu/dua sumbu → jarak celah per sumbu (dengan garis bantu bila tidak sejajar);
 * - saling menimpa/di dalam → jarak tepi ke tepi yang bersesuaian (kiri–kiri, kanan–kanan, …).
 */
export function boxGaps(A: Box, B: Box): Gap[] {
  const out: Gap[] = [];
  const sepX = A.x1 < B.x0 - MIN || B.x1 < A.x0 - MIN;
  const sepY = A.y1 < B.y0 - MIN || B.y1 < A.y0 - MIN;
  const ox = overlap(A.x0, A.x1, B.x0, B.x1);
  const oy = overlap(A.y0, A.y1, B.y0, B.y1);
  const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
  if (sepX || sepY) {
    if (sepX) {
      const [xa, xb] = A.x1 < B.x0 ? [A.x1, B.x0] : [A.x0, B.x1];
      const y = oy ? (oy[0] + oy[1]) / 2 : (A.y0 + A.y1) / 2;
      const guides: [V, V][] = oy
        ? []
        : [
            [
              { x: xb, y },
              { x: xb, y: clamp(y, B.y0, B.y1) },
            ],
          ];
      out.push({
        a: { x: xa, y },
        b: { x: xb, y },
        len: Math.abs(xb - xa),
        guides,
      });
    }
    if (sepY) {
      const [ya, yb] = A.y1 < B.y0 ? [A.y1, B.y0] : [A.y0, B.y1];
      const x = ox ? (ox[0] + ox[1]) / 2 : (A.x0 + A.x1) / 2;
      const guides: [V, V][] = ox
        ? []
        : [
            [
              { x, y: yb },
              { x: clamp(x, B.x0, B.x1), y: yb },
            ],
          ];
      out.push({
        a: { x, y: ya },
        b: { x, y: yb },
        len: Math.abs(yb - ya),
        guides,
      });
    }
    return out;
  }
  const yc = oy ? (oy[0] + oy[1]) / 2 : (A.y0 + A.y1) / 2;
  const xc = ox ? (ox[0] + ox[1]) / 2 : (A.x0 + A.x1) / 2;
  // Hanya bersentuhan di satu sumbu (mis. jendela di tembok ruangan): tepi di sumbu itu tidak diukur
  // (hanya tebal tembok), cukup jarak sepanjang sumbu lainnya.
  const touchX = !!ox && ox[1] - ox[0] < MIN && A.x1 - A.x0 >= MIN && B.x1 - B.x0 >= MIN;
  const touchY = !!oy && oy[1] - oy[0] < MIN && A.y1 - A.y0 >= MIN && B.y1 - B.y0 >= MIN;
  if (!touchX)
    for (const [pa, pb] of [
      [A.x0, B.x0],
      [A.x1, B.x1],
    ])
      if (Math.abs(pa - pb) >= MIN)
        out.push({
          a: { x: pa, y: yc },
          b: { x: pb, y: yc },
          len: Math.abs(pa - pb),
          guides: [],
        });
  if (!touchY)
    for (const [pa, pb] of [
      [A.y0, B.y0],
      [A.y1, B.y1],
    ])
      if (Math.abs(pa - pb) >= MIN)
        out.push({
          a: { x: xc, y: pa },
          b: { x: xc, y: pb },
          len: Math.abs(pa - pb),
          guides: [],
        });
  return out;
}

/** Jarak di denah 2D antara objek a (terpilih) dan b (ditunjuk). */
export function measure2d(plan: Plan, a: Selection, b: Selection): Gap[] {
  const A = measureShape(plan, a);
  const B = measureShape(plan, b);
  if (!A || !B) return [];
  return boxGaps(A.box, B.box);
}

/**
 * Jarak di 3D. Dua bukaan di garis tembok yang sama → diukur di bidang tembok (sepanjang tembok &
 * tinggi). Selain itu jarak di denah (pada ketinggian bersama) + jarak tegak bila tingginya terpisah.
 */
export function measure3d(plan: Plan, a: Selection, b: Selection): Gap3[] {
  if (a?.kind === 'opening' && b?.kind === 'opening') {
    const sa = openingSpan(plan, a.id);
    const sb = openingSpan(plan, b.id);
    if (sa && sb) {
      const La = sa.L;
      const Lb = sb.L;
      const cross = La.dir.x * Lb.dir.y - La.dir.y * Lb.dir.x;
      const off = sub(Lb.a, La.a);
      const dLine = Math.abs(off.x * La.n.x + off.y * La.n.y);
      if (Math.abs(cross) < 1e-3 && dLine < Math.max(La.wall.thickness, Lb.wall.thickness) / 2) {
        const u = (L: typeof La, v: number) => dot(sub({ x: L.a.x + L.dir.x * v, y: L.a.y + L.dir.y * v }, La.a), La.dir);
        const ub = [u(Lb, sb.s), u(Lb, sb.e)];
        const A: Box = {
          x0: sa.s,
          x1: sa.e,
          y0: La.base + sa.op.sill,
          y1: La.base + sa.op.head,
        };
        const B: Box = {
          x0: Math.min(...ub),
          x1: Math.max(...ub),
          y0: Lb.base + sb.op.sill,
          y1: Lb.base + sb.op.head,
        };
        const at = (p: V): P3 => ({
          x: La.a.x + La.dir.x * p.x,
          y: La.a.y + La.dir.y * p.x,
          z: p.y,
        });
        const face = {
          n: La.n,
          off: Math.max(La.wall.thickness, Lb.wall.thickness) / 2 + 1,
        };
        return boxGaps(A, B).map((g) => ({
          a: at(g.a),
          b: at(g.b),
          len: g.len,
          guides: g.guides.map(([p, q]) => [at(p), at(q)] as [P3, P3]),
          face,
        }));
      }
    }
  }
  const A = measureShape(plan, a);
  const B = measureShape(plan, b);
  if (!A || !B) return [];
  const oz = overlap(A.z[0], A.z[1], B.z[0], B.z[1]);
  const zLine = oz ? (oz[0] + oz[1]) / 2 : Math.max(A.z[0], B.z[0]);
  const lift = (p: V, z: number): P3 => ({ x: p.x, y: p.y, z });
  const out: Gap3[] = boxGaps(A.box, B.box).map((g) => ({
    a: lift(g.a, zLine),
    b: lift(g.b, zLine),
    len: g.len,
    guides: g.guides.map(([p, q]) => [lift(p, zLine), lift(q, zLine)] as [P3, P3]),
  }));
  // Tinggi terpisah (mis. meja di bawah jendela): jarak tegak.
  const sepZ = A.z[1] < B.z[0] - MIN || B.z[1] < A.z[0] - MIN;
  if (sepZ) {
    const ox = overlap(A.box.x0, A.box.x1, B.box.x0, B.box.x1);
    const oy = overlap(A.box.y0, A.box.y1, B.box.y0, B.box.y1);
    const p = {
      x: ox ? (ox[0] + ox[1]) / 2 : (A.box.x0 + A.box.x1) / 2,
      y: oy ? (oy[0] + oy[1]) / 2 : (A.box.y0 + A.box.y1) / 2,
    };
    const [za, zb] = A.z[1] < B.z[0] ? [A.z[1], B.z[0]] : [A.z[0], B.z[1]];
    out.push({
      a: lift(p, za),
      b: lift(p, zb),
      len: Math.abs(zb - za),
      guides: [],
    });
  }
  return out;
}
