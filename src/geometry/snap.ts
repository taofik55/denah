// Snap kursor: ujung/tengah tembok, sudut 90°/45°, tembok lain, garis kavling (termasuk garis depan miring), grid.
import type { Plan } from '../model/types';
import { V, add, dist, dot, fromAngle, len, lerp, scale, sub } from './vec';
import { closestOnSegment, lineIntersection } from './polygon';
import { wallEnds } from './walls';

export type SnapKind = 'node' | 'mid' | 'point' | 'wall' | 'lot' | 'angle' | 'axis' | 'align' | 'grid' | 'none';

export interface SnapResult {
  p: V;
  kind: SnapKind;
}

export interface SnapOptions {
  /** Radius snap dalam cm (biasanya px / skala). */
  radius: number;
  /** 90, 45, atau 0 (bebas). */
  angleMode: number;
  /** Titik sebelumnya (saat menggambar tembok). */
  from?: V | null;
  excludeNodeId?: string;
  extraPoints?: V[];
  grid?: number;
}

function segments(plan: Plan, excludeNodeId?: string): { a: V; b: V; kind: 'wall' | 'lot' }[] {
  const out: { a: V; b: V; kind: 'wall' | 'lot' }[] = [];
  for (const w of plan.walls) {
    if (excludeNodeId && (w.nodeA === excludeNodeId || w.nodeB === excludeNodeId)) continue;
    const [a, b] = wallEnds(plan, w);
    out.push({ a, b, kind: 'wall' });
  }
  const lp = plan.lot.polygon;
  for (let i = 0; i < lp.length; i++) {
    const [x1, y1] = lp[i];
    const [x2, y2] = lp[(i + 1) % lp.length];
    out.push({ a: { x: x1, y: y1 }, b: { x: x2, y: y2 }, kind: 'lot' });
  }
  return out;
}

export function snapAngleDir(from: V, to: V, angleMode: number): V {
  const d = sub(to, from);
  if (!angleMode || len(d) < 1e-9) return scale(d, 1 / Math.max(1e-9, len(d)));
  const ang = (Math.atan2(d.y, d.x) * 180) / Math.PI;
  const snapped = Math.round(ang / angleMode) * angleMode;
  return fromAngle(snapped);
}

export function snapPoint(plan: Plan, raw: V, o: SnapOptions): SnapResult {
  const r = o.radius;
  const grid = o.grid ?? 10;

  // 1. Titik penting: ujung tembok, tengah tembok, titik tambahan.
  let best: SnapResult | null = null;
  let bd = r;
  for (const n of plan.nodes) {
    if (n.id === o.excludeNodeId) continue;
    const d = dist(raw, n);
    if (d < bd) {
      bd = d;
      best = { p: { x: n.x, y: n.y }, kind: 'node' };
    }
  }
  for (const p of o.extraPoints ?? []) {
    const d = dist(raw, p);
    if (d < bd) {
      bd = d;
      best = { p, kind: 'point' };
    }
  }
  if (!best) {
    for (const w of plan.walls) {
      if (o.excludeNodeId && (w.nodeA === o.excludeNodeId || w.nodeB === o.excludeNodeId)) continue;
      const [a, b] = wallEnds(plan, w);
      const m = lerp(a, b, 0.5);
      const d = dist(raw, m);
      if (d < bd * 0.8) {
        bd = d;
        best = { p: m, kind: 'mid' };
      }
    }
  }
  if (best) return best;

  const segs = segments(plan, o.excludeNodeId);

  // 2. Sudut terkunci dari titik sebelumnya.
  if (o.from && o.angleMode) {
    const dir = snapAngleDir(o.from, raw, o.angleMode);
    const t = Math.max(0, Math.round(dot(sub(raw, o.from), dir)));
    const p = add(o.from, scale(dir, t));
    let hit: SnapResult | null = null;
    let hd = r;
    for (const s of segs) {
      const x = lineIntersection(o.from, dir, s.a, sub(s.b, s.a));
      if (!x) continue;
      const q = closestOnSegment(x, s.a, s.b);
      if (q.d > 0.01) continue;
      const d = dist(x, p);
      if (d < hd && dot(sub(x, o.from), dir) > 0) {
        hd = d;
        hit = { p: x, kind: s.kind };
      }
    }
    return hit ?? { p, kind: 'angle' };
  }

  // 3. Menempel ke tembok / garis kavling.
  let seg: SnapResult | null = null;
  let sd = r;
  for (const s of segs) {
    const q = closestOnSegment(raw, s.a, s.b);
    if (q.d < sd) {
      sd = q.d;
      seg = { p: q.p, kind: s.kind };
    }
  }
  if (seg) return seg;

  // 4. Grid.
  if (grid > 0) return { p: { x: Math.round(raw.x / grid) * grid, y: Math.round(raw.y / grid) * grid }, kind: 'grid' };
  return { p: raw, kind: 'none' };
}
