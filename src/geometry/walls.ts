// Geometri dan topologi tembok: panjang, perpanjangan sudut, posisi bukaan, pecah/sambung/las tembok.
import type { FenceSpec, Opening, Plan, PlanNode, Wall, WallKind } from '../model/types';
import { newId } from '../model/ids';
import { V, add, cross, dist, dot, norm, round2, roundV, scale, sub } from './vec';
import { closestOnSegment, segmentIntersection } from './polygon';

export const getNode = (plan: Plan, id: string) => plan.nodes.find((n) => n.id === id);
export const getWall = (plan: Plan, id: string) => plan.walls.find((w) => w.id === id);
export const getOpening = (plan: Plan, id: string) => plan.openings.find((o) => o.id === id);
export const nodePos = (n: PlanNode): V => ({ x: n.x, y: n.y });

export function wallEnds(plan: Plan, w: Wall): [V, V] {
  const a = getNode(plan, w.nodeA);
  const b = getNode(plan, w.nodeB);
  if (!a || !b) throw new Error(`Tembok ${w.id} merujuk titik yang tidak ada`);
  return [nodePos(a), nodePos(b)];
}

export const wallLength = (plan: Plan, w: Wall) => {
  const [a, b] = wallEnds(plan, w);
  return dist(a, b);
};

export const wallDir = (plan: Plan, w: Wall) => {
  const [a, b] = wallEnds(plan, w);
  return norm(sub(b, a));
};

export const wallsAtNode = (plan: Plan, nodeId: string) =>
  plan.walls.filter((w) => w.nodeA === nodeId || w.nodeB === nodeId);

export const otherEnd = (w: Wall, nodeId: string) => (w.nodeA === nodeId ? w.nodeB : w.nodeA);

/**
 * Seberapa jauh muka plester tembok lain (yang tidak segaris) masuk ke tembok ini di satu ujung.
 * Dipakai untuk: menutup sudut di 2D/3D, dan titik nol "jarak dari sudut" bukaan.
 */
export function wallEndExt(plan: Plan, w: Wall, end: 'A' | 'B'): number {
  const nodeId = end === 'A' ? w.nodeA : w.nodeB;
  const [a, b] = wallEnds(plan, w);
  const here = end === 'A' ? a : b;
  const there = end === 'A' ? b : a;
  const d = norm(sub(there, here));
  let ext = 0;
  for (const o of wallsAtNode(plan, nodeId)) {
    if (o.id === w.id || o.kind === 'separator') continue;
    const on = getNode(plan, otherEnd(o, nodeId));
    if (!on) continue;
    const od = norm(sub(nodePos(on), here));
    if (Math.abs(cross(d, od)) < 0.17) continue; // segaris (±10°): bukan sudut
    ext = Math.max(ext, o.thickness / 2);
  }
  return ext;
}

/** Satu tembok dalam bentang segaris. Koordinat bentang r = off + sign · u (u = jarak dari node A tembok ini). */
export interface RunItem {
  wall: Wall;
  off: number;
  sign: 1 | -1;
  length: number;
}

/** Tembok berikutnya yang segaris di nodeId, bila di titik itu hanya ada pemisah (tanpa tembok/pagar lain). */
function runNeighbor(plan: Plan, w: Wall, nodeId: string): Wall | null {
  const others = wallsAtNode(plan, nodeId).filter((o) => o.id !== w.id && o.kind !== 'separator');
  if (others.length !== 1) return null;
  const n = others[0];
  if (n.kind !== w.kind || Math.abs(n.thickness - w.thickness) > 0.5 || (n.height ?? null) !== (w.height ?? null)) return null;
  const here = getNode(plan, nodeId);
  const wo = getNode(plan, otherEnd(w, nodeId));
  const no = getNode(plan, otherEnd(n, nodeId));
  if (!here || !wo || !no) return null;
  const d1 = norm(sub(nodePos(wo), nodePos(here)));
  const d2 = norm(sub(nodePos(no), nodePos(here)));
  return d1.x * d2.x + d1.y * d2.y < -0.9995 ? n : null;
}

/**
 * Bentang tembok: tembok segaris yang tersambung lewat titik yang hanya berisi pemisah (mis. garis batas
 * "sumur cahaya"). Bukaan boleh melewati titik itu. Koordinat bentang = u tembok w.
 */
export function wallRun(plan: Plan, w: Wall): RunItem[] {
  const lenOf = (x: Wall) => {
    const [a, b] = wallEnds(plan, x);
    return Math.hypot(b.x - a.x, b.y - a.y);
  };
  const items: RunItem[] = [{ wall: w, off: 0, sign: 1, length: lenOf(w) }];
  const seen = new Set([w.id]);
  for (const dirSign of [1, -1] as const) {
    let cur = items[0];
    let node = dirSign === 1 ? w.nodeB : w.nodeA;
    for (let guard = 0; guard < 100; guard++) {
      const next = runNeighbor(plan, cur.wall, node);
      if (!next || seen.has(next.id)) break;
      seen.add(next.id);
      const rNode = cur.off + cur.sign * (node === cur.wall.nodeA ? 0 : cur.length);
      const Ln = lenOf(next);
      const fromA = next.nodeA === node;
      // Menjauhi titik sambung, r bertambah (dirSign 1) atau berkurang (dirSign -1).
      const sign = (fromA ? dirSign : -dirSign) as 1 | -1;
      const off = fromA ? rNode : rNode + dirSign * Ln;
      const item = { wall: next, off, sign, length: Ln };
      items.push(item);
      cur = item;
      node = otherEnd(next, node);
    }
  }
  return items;
}

/** Batas bentang (koordinat bentang) dari muka plester ke muka plester di kedua ujung luar. */
export function runBounds(plan: Plan, run: RunItem[]): { lo: number; hi: number } {
  let lo = Infinity;
  let hi = -Infinity;
  for (const it of run) {
    const rA = it.off;
    const rB = it.off + it.sign * it.length;
    const loEnd: 'A' | 'B' = rA <= rB ? 'A' : 'B';
    const lo1 = Math.min(rA, rB) + wallEndExt(plan, it.wall, loEnd);
    const hi1 = Math.max(rA, rB) - wallEndExt(plan, it.wall, loEnd === 'A' ? 'B' : 'A');
    lo = Math.min(lo, lo1);
    hi = Math.max(hi, hi1);
  }
  return { lo, hi };
}

/** Rentang bukaan op dalam koordinat bentang (op harus berada di salah satu tembok bentang). */
export function openingRangeInRun(plan: Plan, run: RunItem[], op: Opening): [number, number] | null {
  const it = run.find((x) => x.wall.id === op.wallId);
  if (!it) return null;
  const s = openingStartFromA(plan, op);
  const r0 = it.off + it.sign * s;
  const r1 = it.off + it.sign * (s + op.width);
  return [Math.min(r0, r1), Math.max(r0, r1)];
}

/** Posisi tepi awal bukaan, diukur di garis as dari node A (cm). */
export function openingStartFromA(plan: Plan, op: Opening): number {
  const w = getWall(plan, op.wallId);
  if (!w) return 0;
  if (op.offsetFrom === 'A') return wallEndExt(plan, w, 'A') + op.offset;
  return wallLength(plan, w) - wallEndExt(plan, w, 'B') - op.offset - op.width;
}

export function setOpeningStartFromA(plan: Plan, op: Opening, s: number): void {
  const w = getWall(plan, op.wallId);
  if (!w) return;
  if (op.offsetFrom === 'A') op.offset = round2(s - wallEndExt(plan, w, 'A'));
  else op.offset = round2(wallLength(plan, w) - wallEndExt(plan, w, 'B') - s - op.width);
}

// ---------------------------------------------------------------- node & tembok

export function createNode(plan: Plan, p: V): PlanNode {
  const q = roundV(p);
  const n: PlanNode = { id: newId('n'), x: q.x, y: q.y };
  plan.nodes.push(n);
  return n;
}

export function findNodeNear(plan: Plan, p: V, tol: number, exclude?: string): PlanNode | undefined {
  let best: PlanNode | undefined;
  let bd = tol;
  for (const n of plan.nodes) {
    if (n.id === exclude) continue;
    const d = dist(p, nodePos(n));
    if (d <= bd) {
      bd = d;
      best = n;
    }
  }
  return best;
}

export function moveNode(plan: Plan, id: string, p: V): void {
  const n = getNode(plan, id);
  if (!n) return;
  const q = roundV(p);
  n.x = q.x;
  n.y = q.y;
}

export interface WallOpts {
  thickness?: number;
  kind?: WallKind;
  height?: number | null;
  fence?: FenceSpec;
  notes?: string;
}

export function addWall(plan: Plan, nodeA: string, nodeB: string, opts: WallOpts = {}): Wall {
  const w: Wall = {
    id: newId('w'),
    nodeA,
    nodeB,
    thickness: opts.kind === 'separator' ? 0 : opts.thickness ?? plan.settings.defaultWallThickness,
    height: opts.height ?? null,
    kind: opts.kind ?? 'wall',
    ...(opts.kind === 'fence' ? { fence: { ...(opts.fence ?? { style: 'besi', plinth: 60 }) } } : {}),
    notes: opts.notes ?? '',
  };
  plan.walls.push(w);
  return w;
}

/** Tambah tembok dari titik a ke b (pakai node yang sudah ada bila dekat), lalu las. */
export function addWallBetween(plan: Plan, a: V, b: V, opts: WallOpts = {}, tol = 1): void {
  const na = findNodeNear(plan, a, tol) ?? createNode(plan, a);
  const nb = findNodeNear(plan, b, tol) ?? createNode(plan, b);
  if (na.id === nb.id) return;
  addWall(plan, na.id, nb.id, opts);
  weld(plan, tol);
}

// ---------------------------------------------------------------- pindah bukaan antar tembok

interface OpCapture {
  op: Opening;
  p0: V;
  p1: V;
  dir: V;
}

function captureOpenings(plan: Plan, wallId: string): OpCapture[] {
  const w = getWall(plan, wallId);
  if (!w) return [];
  const [a, b] = wallEnds(plan, w);
  const d = norm(sub(b, a));
  return plan.openings
    .filter((o) => o.wallId === wallId)
    .map((op) => {
      const s = openingStartFromA(plan, op);
      return { op, p0: add(a, scale(d, s)), p1: add(a, scale(d, s + op.width)), dir: d };
    });
}

function reattach(plan: Plan, cap: OpCapture, wallId: string): void {
  const w = getWall(plan, wallId);
  if (!w) return;
  const [a, b] = wallEnds(plan, w);
  const d = norm(sub(b, a));
  const t0 = dot(sub(cap.p0, a), d);
  const t1 = dot(sub(cap.p1, a), d);
  cap.op.wallId = wallId;
  if (dot(d, cap.dir) < 0) {
    cap.op.swing.hinge = cap.op.swing.hinge === 'A' ? 'B' : 'A';
    cap.op.swing.side = cap.op.swing.side === 'left' ? 'right' : 'left';
    cap.op.offsetFrom = cap.op.offsetFrom === 'A' ? 'B' : 'A';
  }
  setOpeningStartFromA(plan, cap.op, Math.min(t0, t1));
}

// ---------------------------------------------------------------- pecah, gabung, hapus

/** Pecah tembok di node yang sudah ada. Tembok lama jadi A–M, tembok baru M–B. */
export function splitWallAtNode(plan: Plan, wallId: string, nodeId: string): Wall | undefined {
  const w = getWall(plan, wallId);
  const m = getNode(plan, nodeId);
  if (!w || !m || w.nodeA === nodeId || w.nodeB === nodeId) return undefined;
  const [a, b] = wallEnds(plan, w);
  const d = norm(sub(b, a));
  const l1 = dot(sub(nodePos(m), a), d);
  const caps = captureOpenings(plan, wallId);
  const w2: Wall = { ...w, id: newId('w'), nodeA: nodeId, nodeB: w.nodeB };
  w.nodeB = nodeId;
  plan.walls.push(w2);
  for (const c of caps) {
    const mid = dot(sub(scale(add(c.p0, c.p1), 0.5), a), d);
    reattach(plan, c, mid <= l1 ? w.id : w2.id);
  }
  return w2;
}

export function splitWallAtPoint(plan: Plan, wallId: string, p: V): string | undefined {
  const w = getWall(plan, wallId);
  if (!w) return undefined;
  const [a, b] = wallEnds(plan, w);
  const q = closestOnSegment(p, a, b);
  if (q.t <= 0.001 || q.t >= 0.999) return undefined;
  const n = createNode(plan, q.p);
  splitWallAtNode(plan, wallId, n.id);
  return n.id;
}

export function mergeNodes(plan: Plan, keep: string, drop: string): void {
  for (const w of plan.walls) {
    if (w.nodeA === drop) w.nodeA = keep;
    if (w.nodeB === drop) w.nodeB = keep;
  }
  plan.nodes = plan.nodes.filter((n) => n.id !== drop);
}

export function removeOrphanNodes(plan: Plan): void {
  const used = new Set<string>();
  for (const w of plan.walls) {
    used.add(w.nodeA);
    used.add(w.nodeB);
  }
  plan.nodes = plan.nodes.filter((n) => used.has(n.id));
}

export function deleteWall(plan: Plan, id: string): void {
  plan.walls = plan.walls.filter((w) => w.id !== id);
  plan.openings = plan.openings.filter((o) => o.wallId !== id);
  removeOrphanNodes(plan);
}

/**
 * Hapus node. Bila node menyambung tepat 2 tembok yang segaris, keduanya digabung jadi satu
 * (kebalikan "pecah tembok"). Selain itu semua tembok di node ikut terhapus.
 */
export function deleteNode(plan: Plan, id: string): void {
  const ws = wallsAtNode(plan, id);
  const n = getNode(plan, id);
  if (!n) return;
  if (ws.length === 2) {
    const [w1, w2] = ws;
    const x = otherEnd(w1, id);
    const y = otherEnd(w2, id);
    const px = getNode(plan, x);
    const py = getNode(plan, y);
    if (px && py && x !== y) {
      const d1 = norm(sub(nodePos(n), nodePos(px)));
      const d2 = norm(sub(nodePos(py), nodePos(n)));
      if (Math.abs(cross(d1, d2)) < 0.05 && dot(d1, d2) > 0) {
        const caps = [...captureOpenings(plan, w1.id), ...captureOpenings(plan, w2.id)];
        if (w1.nodeA === id) w1.nodeA = y;
        else w1.nodeB = y;
        plan.walls = plan.walls.filter((w) => w.id !== w2.id);
        plan.nodes = plan.nodes.filter((q) => q.id !== id);
        for (const c of caps) reattach(plan, c, w1.id);
        return;
      }
    }
  }
  const ids = new Set(ws.map((w) => w.id));
  plan.walls = plan.walls.filter((w) => !ids.has(w.id));
  plan.openings = plan.openings.filter((o) => !ids.has(o.wallId));
  plan.nodes = plan.nodes.filter((q) => q.id !== id);
  removeOrphanNodes(plan);
}

// ---------------------------------------------------------------- las (weld)

function stepMergeNodes(plan: Plan, tol: number): boolean {
  for (let i = 0; i < plan.nodes.length; i++) {
    for (let j = i + 1; j < plan.nodes.length; j++) {
      if (dist(nodePos(plan.nodes[i]), nodePos(plan.nodes[j])) < tol) {
        mergeNodes(plan, plan.nodes[i].id, plan.nodes[j].id);
        return true;
      }
    }
  }
  return false;
}

function stepDegenerate(plan: Plan): boolean {
  const bad = plan.walls.find((w) => w.nodeA === w.nodeB);
  if (!bad) return false;
  plan.walls = plan.walls.filter((w) => w !== bad);
  plan.openings = plan.openings.filter((o) => o.wallId !== bad.id);
  return true;
}

function stepTJunction(plan: Plan, tol: number): boolean {
  for (const n of plan.nodes) {
    const p = nodePos(n);
    for (const w of plan.walls) {
      if (w.nodeA === n.id || w.nodeB === n.id) continue;
      const [a, b] = wallEnds(plan, w);
      const q = closestOnSegment(p, a, b);
      const L = dist(a, b);
      if (q.d < tol && q.t * L > tol && (1 - q.t) * L > tol) {
        splitWallAtNode(plan, w.id, n.id);
        return true;
      }
    }
  }
  return false;
}

function stepCrossings(plan: Plan, tol: number): boolean {
  const ws = plan.walls;
  for (let i = 0; i < ws.length; i++) {
    for (let j = i + 1; j < ws.length; j++) {
      const w1 = ws[i];
      const w2 = ws[j];
      if (w1.nodeA === w2.nodeA || w1.nodeA === w2.nodeB || w1.nodeB === w2.nodeA || w1.nodeB === w2.nodeB) continue;
      const [a1, a2] = wallEnds(plan, w1);
      const [b1, b2] = wallEnds(plan, w2);
      const x = segmentIntersection(a1, a2, b1, b2);
      if (!x) continue;
      const L1 = dist(a1, a2);
      const L2 = dist(b1, b2);
      if (x.t * L1 <= tol || (1 - x.t) * L1 <= tol || x.u * L2 <= tol || (1 - x.u) * L2 <= tol) continue;
      const n = createNode(plan, x.p);
      splitWallAtNode(plan, w1.id, n.id);
      splitWallAtNode(plan, w2.id, n.id);
      return true;
    }
  }
  return false;
}

function stepDuplicates(plan: Plan): boolean {
  const seen = new Map<string, Wall>();
  for (const w of plan.walls) {
    const key = w.nodeA < w.nodeB ? `${w.nodeA}|${w.nodeB}` : `${w.nodeB}|${w.nodeA}`;
    const k = seen.get(key);
    if (!k) {
      seen.set(key, w);
      continue;
    }
    // Tembok dobel: pertahankan yang lebih dulu ada.
    if (k.kind === 'separator' && w.kind !== 'separator') {
      k.kind = w.kind;
      k.thickness = w.thickness;
      if (w.fence) k.fence = { ...w.fence };
    }
    const caps = captureOpenings(plan, w.id);
    plan.walls = plan.walls.filter((q) => q !== w);
    for (const c of caps) reattach(plan, c, k.id);
    return true;
  }
  return false;
}

/**
 * Rapikan topologi: gabung node yang berdekatan, pecah tembok di sambungan-T dan persilangan,
 * buang tembok dobel/nol. Dipanggil setelah menggambar atau membuat ruangan.
 */
export function weld(plan: Plan, tol = 1): void {
  let guard = 0;
  while (guard++ < 2000) {
    if (stepMergeNodes(plan, tol)) continue;
    if (stepDegenerate(plan)) continue;
    if (stepTJunction(plan, tol)) continue;
    if (stepCrossings(plan, tol)) continue;
    if (stepDuplicates(plan)) continue;
    break;
  }
  removeOrphanNodes(plan);
}

/** Nama arah ujung tembok untuk antarmuka: "barat", "timur", "selatan", "utara". */
export function endCompass(plan: Plan, w: Wall, end: 'A' | 'B'): string {
  const [a, b] = wallEnds(plan, w);
  const d = sub(b, a);
  if (Math.abs(d.x) >= Math.abs(d.y)) return (end === 'A') === d.x > 0 ? 'barat' : 'timur';
  return (end === 'A') === d.y > 0 ? 'selatan' : 'utara';
}
