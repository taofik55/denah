// Seret di denah 2D: titik dengan magnet lurus yang "lengket", dan badan tembok digeser sejajar.
import type { Plan } from '../model/types';
import { V, add, cross, dot, left, norm, scale, sub } from './vec';
import { closestOnSegment, lineIntersection } from './polygon';
import { getNode, getWall, moveNode, nodePos, otherEnd, wallEnds, wallsAtNode } from './walls';
import { SnapKind, snapPoint } from './snap';

/** Garis magnet: titik o + arah satuan d. */
export interface MagnetLine {
  o: V;
  d: V;
}

/**
 * Garis magnet untuk titik yang diseret: garis setiap tembok yang tersambung (lewat ujung seberangnya),
 * plus sumbu x dan y lewat posisi awal titik. Garis yang berimpit hanya dihitung sekali.
 */
export function nodeMagnetLines(plan: Plan, nodeId: string): MagnetLine[] {
  const n = getNode(plan, nodeId);
  if (!n) return [];
  const start = nodePos(n);
  const out: MagnetLine[] = [];
  const add1 = (l: MagnetLine) => {
    for (const e of out) {
      if (Math.abs(cross(e.d, l.d)) < 1e-3 && Math.abs(cross(e.d, sub(l.o, e.o))) < 0.5) return;
    }
    out.push(l);
  };
  for (const w of wallsAtNode(plan, nodeId)) {
    const c = getNode(plan, otherEnd(w, nodeId));
    if (!c) continue;
    const o = nodePos(c);
    const v = sub(start, o);
    if (Math.hypot(v.x, v.y) < 1e-6) continue;
    add1({ o, d: norm(v) });
  }
  add1({ o: start, d: { x: 1, y: 0 } });
  add1({ o: start, d: { x: 0, y: 1 } });
  return out;
}

export interface MagnetOpts {
  /** Radius snap titik/tembok lain (cm). */
  radius: number;
  /** Jarak masuk magnet (cm). */
  enter: number;
  /** Jarak lepas magnet (cm), lebih besar dari enter supaya perlu usaha untuk keluar dari garis. */
  leave: number;
  /** Kunci keras: tidak bisa lepas dari garis. */
  hard?: boolean;
}

export interface NodeDragTarget {
  p: V;
  kind: SnapKind;
  /** Indeks garis magnet yang sedang menahan, atau null bila bebas. */
  lock: number | null;
}

const perpDist = (l: MagnetLine, p: V) => Math.abs(cross(l.d, sub(p, l.o)));

/**
 * Posisi tujuan titik yang diseret. Kursor dekat garis magnet (≤ enter) → titik tertahan di garis itu,
 * dan baru lepas setelah kursor menjauh > leave. Selama tertahan, titik menempel ke tembok/kavling
 * yang dipotong garis atau sejajar dengan titik lain. Di luar magnet: snap biasa.
 */
export function nodeDragTarget(
  plan: Plan,
  nodeId: string,
  lines: MagnetLine[],
  raw: V,
  prevLock: number | null,
  o: MagnetOpts,
): NodeDragTarget {
  let lock = prevLock != null && lines[prevLock] ? prevLock : null;
  if (lock != null && !o.hard && perpDist(lines[lock], raw) > o.leave) lock = null;
  if (lock == null) {
    let bd = o.hard ? Infinity : o.enter;
    lines.forEach((l, i) => {
      const d = perpDist(l, raw);
      if (d <= bd) {
        bd = d;
        lock = i;
      }
    });
  }
  if (lock == null) {
    const sn = snapPoint(plan, raw, { radius: o.radius, angleMode: 0, excludeNodeId: nodeId, grid: 1 });
    return { p: sn.p, kind: sn.kind, lock: null };
  }
  const L = lines[lock];
  const t = dot(sub(raw, L.o), L.d);
  let best: { t: number; kind: SnapKind } | null = null;
  let bd = o.radius;
  const consider = (tc: number, kind: SnapKind, weight = 1) => {
    const d = Math.abs(tc - t) * weight;
    if (d < bd) {
      bd = d;
      best = { t: tc, kind };
    }
  };
  const seg = (a: V, b: V, kind: SnapKind) => {
    const x = lineIntersection(L.o, L.d, a, sub(b, a));
    if (x && closestOnSegment(x, a, b).d < 0.01) consider(dot(sub(x, L.o), L.d), kind);
  };
  for (const w of plan.walls) {
    if (w.nodeA === nodeId || w.nodeB === nodeId) continue;
    const [a, b] = wallEnds(plan, w);
    seg(a, b, 'wall');
  }
  const lp = plan.lot.polygon;
  for (let i = 0; i < lp.length; i++) {
    const [x1, y1] = lp[i];
    const [x2, y2] = lp[(i + 1) % lp.length];
    seg({ x: x1, y: y1 }, { x: x2, y: y2 }, 'lot');
  }
  for (const n of plan.nodes) {
    if (n.id === nodeId) continue;
    const r = sub(nodePos(n), L.o);
    const onLine = Math.abs(cross(L.d, r)) < 0.5;
    consider(dot(r, L.d), onLine ? 'node' : 'align', onLine ? 1 : 1.5);
  }
  const hit = best as { t: number; kind: SnapKind } | null;
  const tt = hit ? hit.t : Math.round(t);
  return { p: add(L.o, scale(L.d, tt)), kind: hit ? hit.kind : 'axis', lock };
}

export interface WallMoveTarget {
  /** Pergeseran kedua ujung tembok (cm). */
  delta: V;
  /** Jarak geser tegak lurus tembok (bertanda, arah normal kiri A→B). */
  offset: number;
  kind: SnapKind;
}

/**
 * Geser badan tembok sejauh drag. axisOnly (Shift): hanya tegak lurus tembok, dan menempel
 * sejajar dengan titik lain (mis. sejajar sisi ruangan sebelah). Tembok yang tersambung di
 * kedua ujung ikut memanjang/memendek karena titiknya ikut bergeser.
 */
export function wallMoveTarget(plan: Plan, wallId: string, drag: V, axisOnly: boolean, radius: number): WallMoveTarget {
  const w = getWall(plan, wallId);
  if (!w) return { delta: { x: 0, y: 0 }, offset: 0, kind: 'none' };
  const [a, b] = wallEnds(plan, w);
  const n = left(norm(sub(b, a)));
  if (!axisOnly) {
    const delta = { x: Math.round(drag.x), y: Math.round(drag.y) };
    return { delta, offset: dot(delta, n), kind: 'none' };
  }
  const s = dot(drag, n);
  let best: number | null = null;
  let bd = radius;
  for (const q of plan.nodes) {
    if (q.id === w.nodeA || q.id === w.nodeB) continue;
    const sc = dot(sub(nodePos(q), a), n);
    const d = Math.abs(sc - s);
    if (d < bd) {
      bd = d;
      best = sc;
    }
  }
  const offset = best ?? Math.round(s);
  return { delta: scale(n, offset), offset, kind: best != null ? 'align' : 'axis' };
}

/** Terapkan pergeseran ke kedua ujung tembok (dari posisi pada plan saat ini). */
export function moveWall(plan: Plan, wallId: string, delta: V): void {
  const w = getWall(plan, wallId);
  if (!w) return;
  for (const id of [w.nodeA, w.nodeB]) {
    const nd = getNode(plan, id);
    if (nd) moveNode(plan, id, add(nodePos(nd), delta));
  }
}
