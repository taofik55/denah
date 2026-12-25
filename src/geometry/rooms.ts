// Deteksi ruangan otomatis (muka minimal graf tembok), poligon dalam (plester ke plester), luas.
import type { Plan, Room, Wall } from '../model/types';
import { newId } from '../model/ids';
import { V, cross, dist, dot, norm, sub } from './vec';
import { centroid, offsetPolygon, pointInPolygon, polygonArea, signedArea } from './polygon';
import { getWall } from './walls';
import { FENCE_HEIGHT } from '../model/plan';
import { tr } from '../i18n/i18n';

export const edgeKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

export function edgeWallMap(plan: Plan): Map<string, Wall> {
  const m = new Map<string, Wall>();
  for (const w of plan.walls) {
    if (w.nodeA === w.nodeB) continue;
    const k = edgeKey(w.nodeA, w.nodeB);
    if (!m.has(k)) m.set(k, w);
  }
  return m;
}

export function nodePosMap(plan: Plan): Map<string, V> {
  return new Map(plan.nodes.map((n) => [n.id, { x: n.x, y: n.y }]));
}

/**
 * Cari semua muka tertutup (siklus minimal) pada graf tembok planar.
 * Hasil: daftar siklus node, berlawanan jarum jam (luas positif). Muka luar dibuang.
 */
export function detectFaces(plan: Plan): string[][] {
  const pos = nodePosMap(plan);
  const adj = new Map<string, Set<string>>();
  const link = (a: string, b: string) => {
    if (!adj.has(a)) adj.set(a, new Set());
    adj.get(a)!.add(b);
  };
  for (const w of plan.walls) {
    if (w.nodeA === w.nodeB || !pos.has(w.nodeA) || !pos.has(w.nodeB)) continue;
    link(w.nodeA, w.nodeB);
    link(w.nodeB, w.nodeA);
  }
  // Buang tembok "ujung buntu" (node berderajat 1) berulang-ulang.
  let pruned = true;
  while (pruned) {
    pruned = false;
    for (const [id, s] of [...adj]) {
      if (s.size < 2) {
        for (const o of s) adj.get(o)?.delete(id);
        adj.delete(id);
        pruned = true;
      }
    }
  }
  const ang = (from: V, to: V) => Math.atan2(to.y - from.y, to.x - from.x);
  const sorted = new Map<string, string[]>();
  for (const [id, s] of adj) {
    const p = pos.get(id)!;
    sorted.set(
      id,
      [...s].sort((a, b) => ang(p, pos.get(a)!) - ang(p, pos.get(b)!)),
    );
  }
  const visited = new Set<string>();
  const faces: string[][] = [];
  for (const [u, nbrs] of sorted) {
    for (const v of nbrs) {
      if (visited.has(`${u}>${v}`)) continue;
      const face: string[] = [];
      let a = u;
      let b = v;
      let guard = 0;
      while (guard++ < 100000) {
        visited.add(`${a}>${b}`);
        face.push(a);
        const nb = sorted.get(b)!;
        const i = nb.indexOf(a);
        const c = nb[(i - 1 + nb.length) % nb.length]; // belok paling kanan berikutnya → muka di kiri
        a = b;
        b = c;
        if (a === u && b === v) break;
      }
      const pts = face.map((id) => pos.get(id)!);
      if (signedArea(pts) > 1) faces.push(face);
    }
  }
  return faces;
}

export function roomCenterPolygon(plan: Plan, room: Room): V[] {
  const pos = nodePosMap(plan);
  return room.nodeIds.map((id) => pos.get(id)).filter((p): p is V => !!p);
}

/** Poligon sisi dalam ruangan (muka plester), berlawanan jarum jam. */
export function roomInnerPolygon(plan: Plan, room: Room, map = edgeWallMap(plan)): V[] {
  const pts = roomCenterPolygon(plan, room);
  const ids = room.nodeIds;
  const n = ids.length;
  if (pts.length !== n || n < 3) return pts;
  const dists = ids.map((id, i) => {
    const w = map.get(edgeKey(id, ids[(i + 1) % n]));
    return w && w.kind !== 'separator' ? w.thickness / 2 : 0;
  });
  return offsetPolygon(pts, dists);
}

/** Luas bersih (cm²). */
export const roomNetArea = (plan: Plan, room: Room) => polygonArea(roomInnerPolygon(plan, room));

export interface RoomEdge {
  index: number;
  wallId: string | null;
  a: string;
  b: string;
  innerA: V;
  innerB: V;
  length: number;
}

export function roomEdges(plan: Plan, room: Room): RoomEdge[] {
  const map = edgeWallMap(plan);
  const inner = roomInnerPolygon(plan, room, map);
  const n = room.nodeIds.length;
  if (inner.length !== n) return [];
  return room.nodeIds.map((a, i) => {
    const b = room.nodeIds[(i + 1) % n];
    const w = map.get(edgeKey(a, b));
    const innerA = inner[i];
    const innerB = inner[(i + 1) % n];
    return { index: i, wallId: w?.id ?? null, a, b, innerA, innerB, length: dist(innerA, innerB) };
  });
}

/** Sisi ruangan: satu atau beberapa tepi segaris yang bersambung (mis. terpotong sambungan T). */
export interface RoomSide {
  edges: RoomEdge[];
  wallIds: string[];
  innerA: V;
  innerB: V;
  /** Panjang sisi dalam total (plester ke plester). */
  length: number;
}

const collinearEdges = (p: RoomEdge, q: RoomEdge) => {
  const d1 = sub(p.innerB, p.innerA);
  const d2 = sub(q.innerB, q.innerA);
  if (Math.hypot(d1.x, d1.y) < 1e-6 || Math.hypot(d2.x, d2.y) < 1e-6) return false;
  const u = norm(d1);
  const v = norm(d2);
  return Math.abs(cross(u, v)) < 1e-3 && dot(u, v) > 0 && Math.abs(cross(u, sub(q.innerA, p.innerA))) < 0.5;
};

/** Apakah ruangan punya tepi segaris yang bisa digabung. */
export const roomHasCollinearEdges = (plan: Plan, room: Room) => {
  const es = roomEdges(plan, room);
  return es.length > 3 && es.some((e, i) => collinearEdges(e, es[(i + 1) % es.length]));
};

/**
 * Sisi-sisi ruangan. Bila room.splitSides false, tepi segaris yang bersambung digabung
 * (sambungan T di tengah sisi tidak memecah ukuran sisi dalam).
 */
export function roomSides(plan: Plan, room: Room): RoomSide[] {
  const es = roomEdges(plan, room);
  const n = es.length;
  const make = (g: RoomEdge[]): RoomSide => ({
    edges: g,
    wallIds: g.map((e) => e.wallId).filter((x): x is string => !!x),
    innerA: g[0].innerA,
    innerB: g[g.length - 1].innerB,
    length: g.reduce((s, e) => s + e.length, 0),
  });
  if (!n) return [];
  if (room.splitSides || n <= 3) return es.map((e) => make([e]));
  // Mulai dari tepi yang bukan lanjutan tepi sebelumnya (sudut sungguhan).
  let start = es.findIndex((e, i) => !collinearEdges(es[(i - 1 + n) % n], e));
  if (start < 0) return es.map((e) => make([e]));
  const out: RoomSide[] = [];
  let g: RoomEdge[] = [];
  for (let k = 0; k < n; k++) {
    const e = es[(start + k) % n];
    if (g.length && !collinearEdges(g[g.length - 1], e)) {
      out.push(make(g));
      g = [];
    }
    g.push(e);
  }
  if (g.length) out.push(make(g));
  return out;
}

/** Panjang sisi dalam tembok tertentu di ruangan tertentu (cm). */
export function innerEdgeLength(plan: Plan, wallId: string, roomId: string): number | null {
  const room = plan.rooms.find((r) => r.id === roomId);
  if (!room) return null;
  const e = roomEdges(plan, room).find((x) => x.wallId === wallId);
  return e ? e.length : null;
}

export interface WallRoomSide {
  room: Room;
  side: 'left' | 'right';
}

/** Ruangan di kiri/kanan tembok (relatif arah A→B). */
export function roomsOfWall(plan: Plan, wallId: string): WallRoomSide[] {
  const w = getWall(plan, wallId);
  if (!w) return [];
  const out: WallRoomSide[] = [];
  for (const r of plan.rooms) {
    const n = r.nodeIds.length;
    for (let i = 0; i < n; i++) {
      const a = r.nodeIds[i];
      const b = r.nodeIds[(i + 1) % n];
      if (a === w.nodeA && b === w.nodeB) out.push({ room: r, side: 'left' });
      else if (a === w.nodeB && b === w.nodeA) out.push({ room: r, side: 'right' });
    }
  }
  return out;
}

/** Dasar dan puncak tembok (cm) berdasarkan ruangan di sebelahnya. */
export function wallHeightInfo(plan: Plan, w: Wall): { base: number; top: number; height: number } {
  const rs = roomsOfWall(plan, w.id).map((x) => x.room);
  const base = rs.length ? Math.min(...rs.map((r) => r.floorLevel)) : 0;
  let top: number;
  if (w.height != null) top = base + w.height;
  else if (w.kind === 'fence') top = base + FENCE_HEIGHT;
  else if (rs.length) top = Math.max(...rs.map((r) => r.floorLevel + r.ceilingHeight));
  else top = base + plan.settings.defaultCeilingHeight;
  return { base, top, height: Math.max(0, top - base) };
}

export function roomAtPoint(plan: Plan, p: V): Room | undefined {
  let best: Room | undefined;
  let bestA = Infinity;
  for (const r of plan.rooms) {
    const poly = roomCenterPolygon(plan, r);
    if (poly.length >= 3 && pointInPolygon(p, poly)) {
      const a = polygonArea(poly);
      if (a < bestA) {
        bestA = a;
        best = r;
      }
    }
  }
  return best;
}

function newRoom(plan: Plan, nodeIds: string[], k: number): Room {
  return {
    id: newId('r'),
    name: tr(`Ruang ${k}`),
    type: 'kamar',
    nodeIds,
    floorLevel: 0,
    ceilingHeight: plan.settings.defaultCeilingHeight,
    roof: 'dak',
    splitSides: false,
    measured: false,
    measuredDiagonals: null,
    notes: '',
  };
}

/**
 * Hitung ulang ruangan dari tembok, sambil mempertahankan data ruangan lama
 * (nama, jenis, status ukur…) bila muka yang sama/serupa masih ada.
 */
export function syncRooms(plan: Plan): void {
  const faces = detectFaces(plan);
  const pos = nodePosMap(plan);
  const sig = (ids: string[]) => [...ids].sort().join(',');
  const old = plan.rooms;
  const used = new Set<string>();
  const assigned: (Room | null)[] = faces.map(() => null);

  const bySig = new Map(old.map((r) => [sig(r.nodeIds), r]));
  faces.forEach((f, i) => {
    const r = bySig.get(sig(f));
    if (r && !used.has(r.id)) {
      used.add(r.id);
      assigned[i] = r;
    }
  });

  // Cocokkan sisanya berdasarkan node bersama + titik tengah lama berada di dalam muka baru.
  const cands: { i: number; r: Room; score: number }[] = [];
  faces.forEach((f, i) => {
    if (assigned[i]) return;
    const fset = new Set(f);
    const fpoly = f.map((id) => pos.get(id)!);
    for (const r of old) {
      if (used.has(r.id)) continue;
      const shared = r.nodeIds.filter((id) => fset.has(id)).length;
      const alive = r.nodeIds.map((id) => pos.get(id)).filter((p): p is V => !!p);
      const inside = alive.length >= 3 && pointInPolygon(centroid(alive), fpoly) ? 3 : 0;
      const score = shared + inside;
      if (score >= 2) cands.push({ i, r, score });
    }
  });
  cands.sort((a, b) => b.score - a.score);
  for (const c of cands) {
    if (assigned[c.i] || used.has(c.r.id)) continue;
    assigned[c.i] = c.r;
    used.add(c.r.id);
  }

  const rotateTo = (f: string[], start?: string) => {
    const k = start ? f.indexOf(start) : -1;
    return k > 0 ? [...f.slice(k), ...f.slice(0, k)] : f;
  };

  const kept: Room[] = [];
  const fresh: Room[] = [];
  let k = old.length;
  faces.forEach((f, i) => {
    const r = assigned[i];
    if (r) {
      r.nodeIds = rotateTo(f, r.nodeIds[0]);
      kept.push(r);
    } else {
      k += 1;
      fresh.push(newRoom(plan, f, k));
    }
  });
  kept.sort((a, b) => old.indexOf(a) - old.indexOf(b));
  plan.rooms = [...kept, ...fresh];
}

/** Diagonal ruangan 4 sudut: [barat daya→timur laut, tenggara→barat laut] dari poligon dalam. */
export function quadDiagonalsCompass(pts: V[]): [number, number] | null {
  if (pts.length !== 4) return null;
  const by = (f: (p: V) => number, max: boolean) =>
    pts.reduce((best, p) => ((max ? f(p) > f(best) : f(p) < f(best)) ? p : best), pts[0]);
  const sw = by((p) => p.x + p.y, false);
  const ne = by((p) => p.x + p.y, true);
  const se = by((p) => p.x - p.y, true);
  const nw = by((p) => p.x - p.y, false);
  return [dist(sw, ne), dist(se, nw)];
}
