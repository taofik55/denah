// Operasi edit tingkat tinggi: ubah panjang tembok dengan anchor, buat ruangan dari poligon dalam.
import type { Plan, Room } from '../model/types';
import { V, add, cross, norm, scale, sub } from './vec';
import { centroid, offsetPolygon, pointInPolygon, polygonArea, signedArea } from './polygon';
import { addWall, createNode, getNode, getWall, moveNode, nodePos, otherEnd, wallLength, wallsAtNode, weld } from './walls';
import { innerEdgeLength, roomCenterPolygon, syncRooms } from './rooms';

/** Titik yang ikut bergeser bila ujung movingId didorong sepanjang tembok (lihat pushEnd). */
function pushSet(plan: Plan, wallId: string, fixedId: string, movingId: string): Set<string> {
  const toMove = new Set([movingId]);
  const F = getNode(plan, fixedId);
  const M = getNode(plan, movingId);
  if (!F || !M) return toMove;
  const u = norm(sub(nodePos(M), nodePos(F)));
  for (const o of wallsAtNode(plan, movingId)) {
    if (o.id === wallId) continue;
    const c = otherEnd(o, movingId);
    if (c === fixedId) continue;
    const cn = getNode(plan, c);
    if (!cn) continue;
    const e = norm(sub(nodePos(cn), nodePos(M)));
    if (Math.abs(cross(u, e)) < 0.17) continue; // segaris: ikut memendek/memanjang saja
    toMove.add(c);
  }
  return toMove;
}

/**
 * Geser ujung tembok yang tidak di-anchor sejauh delta (sepanjang arah tembok).
 * Tembok yang tersambung di ujung itu (dan tidak segaris) ikut bergeser sejajar,
 * sehingga ruangan persegi tetap persegi (seperti Home.by.me).
 */
function pushEnd(plan: Plan, wallId: string, fixedId: string, movingId: string, delta: number): void {
  const F = getNode(plan, fixedId);
  const M = getNode(plan, movingId);
  if (!F || !M) return;
  const d = scale(norm(sub(nodePos(M), nodePos(F))), delta);
  for (const id of pushSet(plan, wallId, fixedId, movingId)) {
    const n = getNode(plan, id)!;
    moveNode(plan, id, add(nodePos(n), d));
  }
}

/**
 * Ubah panjang tembok. Bila roomId diberikan, panjang yang dimaksud adalah sisi dalam
 * (plester ke plester) di ruangan itu; bila null, panjang as tembok.
 */
export function setWallLength(plan: Plan, wallId: string, newLen: number, fixedNodeId: string, roomId: string | null): void {
  const w = getWall(plan, wallId);
  if (!w || !(newLen > 0)) return;
  const movingId = otherEnd(w, fixedNodeId);
  for (let iter = 0; iter < 8; iter++) {
    const cur = (roomId ? innerEdgeLength(plan, wallId, roomId) : null) ?? wallLength(plan, w);
    const delta = newLen - cur;
    if (Math.abs(delta) < 0.005) break;
    pushEnd(plan, wallId, fixedNodeId, movingId, delta);
  }
}

/**
 * Buat ruangan dari poligon sisi dalam (hasil ukur plester ke plester).
 * Garis as tembok = poligon dalam digeser keluar setengah tebal. Lalu dilas ke denah yang ada,
 * sehingga tembok yang berimpit dengan ruangan sebelah menyatu.
 */
export function addRoomFromInnerPolygon(plan: Plan, inner: V[], thickness: number, props: Partial<Room> = {}): Room | undefined {
  if (inner.length < 3) return undefined;
  const pts = signedArea(inner) < 0 ? [...inner].reverse() : inner;
  const center = offsetPolygon(
    pts,
    pts.map(() => -thickness / 2),
  );
  const nodes = center.map((p) => createNode(plan, p));
  nodes.forEach((n, i) => addWall(plan, n.id, nodes[(i + 1) % nodes.length].id, { thickness }));
  weld(plan, 1);
  syncRooms(plan);
  const c = centroid(pts);
  let best: Room | undefined;
  let bestA = Infinity;
  for (const r of plan.rooms) {
    const poly = roomCenterPolygon(plan, r);
    if (pointInPolygon(c, poly)) {
      const a = polygonArea(poly);
      if (a < bestA) {
        bestA = a;
        best = r;
      }
    }
  }
  if (best) Object.assign(best, props);
  return best;
}
