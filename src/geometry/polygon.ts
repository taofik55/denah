import { V, add, cross, dot, left, len, norm, scale, sub } from './vec';

/** Luas bertanda (positif = berlawanan jarum jam). */
export function signedArea(p: V[]): number {
  let s = 0;
  for (let i = 0; i < p.length; i++) {
    const j = (i + 1) % p.length;
    s += p[i].x * p[j].y - p[j].x * p[i].y;
  }
  return s / 2;
}

export const polygonArea = (p: V[]) => Math.abs(signedArea(p));

export function perimeter(p: V[]): number {
  let s = 0;
  for (let i = 0; i < p.length; i++) s += len(sub(p[(i + 1) % p.length], p[i]));
  return s;
}

export function centroid(p: V[]): V {
  const a = signedArea(p);
  if (Math.abs(a) < 1e-9) {
    const s = p.reduce((acc, q) => add(acc, q), { x: 0, y: 0 });
    return scale(s, 1 / Math.max(1, p.length));
  }
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < p.length; i++) {
    const j = (i + 1) % p.length;
    const f = p[i].x * p[j].y - p[j].x * p[i].y;
    cx += (p[i].x + p[j].x) * f;
    cy += (p[i].y + p[j].y) * f;
  }
  return { x: cx / (6 * a), y: cy / (6 * a) };
}

export function pointInPolygon(pt: V, poly: V[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if (a.y > pt.y !== b.y > pt.y && pt.x < ((b.x - a.x) * (pt.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/** Perpotongan dua garis tak hingga p1 + t·d1 dan p2 + u·d2. */
export function lineIntersection(p1: V, d1: V, p2: V, d2: V): V | null {
  const den = cross(d1, d2);
  if (Math.abs(den) < 1e-9) return null;
  const t = cross(sub(p2, p1), d2) / den;
  return add(p1, scale(d1, t));
}

/** Perpotongan dua segmen. t, u = parameter 0..1 di masing-masing segmen. */
export function segmentIntersection(a1: V, a2: V, b1: V, b2: V): { p: V; t: number; u: number } | null {
  const r = sub(a2, a1);
  const s = sub(b2, b1);
  const den = cross(r, s);
  if (Math.abs(den) < 1e-9) return null;
  const qp = sub(b1, a1);
  const t = cross(qp, s) / den;
  const u = cross(qp, r) / den;
  if (t < 0 || t > 1 || u < 0 || u > 1) return null;
  return { p: add(a1, scale(r, t)), t, u };
}

/** Titik terdekat di segmen a–b. t = 0..1, d = jarak. */
export function closestOnSegment(p: V, a: V, b: V): { p: V; t: number; d: number } {
  const ab = sub(b, a);
  const l2 = dot(ab, ab);
  const t = l2 < 1e-12 ? 0 : Math.max(0, Math.min(1, dot(sub(p, a), ab) / l2));
  const q = add(a, scale(ab, t));
  return { p: q, t, d: len(sub(p, q)) };
}

/**
 * Geser setiap sisi i (pts[i]→pts[i+1]) ke KIRI sejauh dists[i] (negatif = ke kanan),
 * lalu titik sudut = perpotongan sisi yang bergeser. Untuk poligon berlawanan jarum jam,
 * kiri = ke dalam.
 */
export function offsetPolygon(pts: V[], dists: number[]): V[] {
  const n = pts.length;
  const lines = pts.map((a, i) => {
    const b = pts[(i + 1) % n];
    const d = norm(sub(b, a));
    return { p: add(a, scale(left(d), dists[i])), d };
  });
  return pts.map((pt, i) => {
    const ip = (i - 1 + n) % n;
    const prev = lines[ip];
    const cur = lines[i];
    const x = lineIntersection(prev.p, prev.d, cur.p, cur.d);
    if (!x) return cur.p;
    const limit = Math.max(Math.abs(dists[i]), Math.abs(dists[ip])) * 10 + 1;
    if (len(sub(x, pt)) > limit) return cur.p;
    return x;
  });
}

/**
 * Irisan poligon subject (boleh cekung) dengan poligon cembung clip (Sutherland–Hodgman).
 * Hasil kosong bila tidak beririsan.
 */
export function clipConvex(subject: V[], clip: V[]): V[] {
  const c = signedArea(clip) < 0 ? [...clip].reverse() : clip;
  let out = subject;
  for (let i = 0; i < c.length && out.length; i++) {
    const a = c[i];
    const b = c[(i + 1) % c.length];
    const inside = (p: V) => (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x) >= -1e-9;
    const cut = (p: V, q: V): V => {
      const d1 = (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
      const d2 = (b.x - a.x) * (q.y - a.y) - (b.y - a.y) * (q.x - a.x);
      const t = d1 / (d1 - d2);
      return { x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t };
    };
    const inp = out;
    out = [];
    for (let j = 0; j < inp.length; j++) {
      const p = inp[j];
      const q = inp[(j + 1) % inp.length];
      const pin = inside(p);
      const qin = inside(q);
      if (pin) out.push(p);
      if (pin !== qin) out.push(cut(p, q));
    }
  }
  return out.length >= 3 && polygonArea(out) > 1e-6 ? out : [];
}
