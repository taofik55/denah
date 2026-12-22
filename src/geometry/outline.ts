// Garis luar bangunan: tepi ruangan yang hanya dimiliki satu ruangan, dirangkai jadi poligon, lalu digeser
// keluar setengah tebal tembok (muka luar plester). Dipakai untuk "Sesuaikan kavling dengan bangunan".
import type { Plan } from '../model/types';
import { V, add, cross, dot, left, norm, scale, sub } from './vec';
import { lineIntersection, polygonArea, signedArea } from './polygon';
import { edgeKey, edgeWallMap } from './rooms';
import { nodePos } from './walls';
import { storeyPlan } from '../model/storeys';

/** Siklus node batas luar (berlawanan jarum jam) — gabungan semua ruangan yang bersambung; terbesar bila terpisah. */
export function outerBoundaryNodes(plan: Plan): string[] | null {
  const count = new Map<string, number>();
  const dirEdges: [string, string][] = [];
  for (const r of plan.rooms) {
    const n = r.nodeIds.length;
    for (let i = 0; i < n; i++) {
      const a = r.nodeIds[i];
      const b = r.nodeIds[(i + 1) % n];
      count.set(edgeKey(a, b), (count.get(edgeKey(a, b)) ?? 0) + 1);
      dirEdges.push([a, b]);
    }
  }
  const next = new Map<string, string[]>();
  for (const [a, b] of dirEdges) {
    if (count.get(edgeKey(a, b)) !== 1) continue;
    if (!next.has(a)) next.set(a, []);
    next.get(a)!.push(b);
  }
  const pos = new Map(plan.nodes.map((n) => [n.id, nodePos(n)]));
  const used = new Set<string>();
  let best: { ids: string[]; area: number } | null = null;
  for (const start of next.keys()) {
    for (const first of next.get(start)!) {
      if (used.has(`${start}>${first}`)) continue;
      const ids = [start];
      let prev = start;
      let cur = first;
      used.add(`${start}>${first}`);
      let ok = false;
      for (let guard = 0; guard < 10000; guard++) {
        if (cur === start) {
          ok = true;
          break;
        }
        ids.push(cur);
        const outs = (next.get(cur) ?? []).filter((x) => !used.has(`${cur}>${x}`));
        if (!outs.length) break;
        // Di titik bercabang: belok paling kanan (tetap di sisi luar).
        let pick = outs[0];
        if (outs.length > 1) {
          const pv = sub(pos.get(cur)!, pos.get(prev)!);
          let bestAng = Infinity;
          for (const o of outs) {
            const d = sub(pos.get(o)!, pos.get(cur)!);
            const ang = Math.atan2(cross(pv, d), dot(pv, d)); // + = kiri
            if (ang < bestAng) {
              bestAng = ang;
              pick = o;
            }
          }
        }
        used.add(`${cur}>${pick}`);
        prev = cur;
        cur = pick;
      }
      if (!ok || ids.length < 3) continue;
      const area = signedArea(ids.map((id) => pos.get(id)!));
      if (area > 0 && (!best || area > best.area)) best = { ids, area };
    }
  }
  return best?.ids ?? null;
}

/**
 * Poligon muka luar bangunan (cm, berlawanan jarum jam), digeser keluar tambahan `margin` cm.
 * Titik segaris dengan tebal sama dibuang; bila tebal beda, dibuat tangga (dua titik).
 */
export function buildingOutline(planIn: Plan, margin = 0): V[] | null {
  // Kavling mengikuti tapak lantai 1, apa pun lantai yang sedang aktif.
  const plan = planIn.storeys?.length ? storeyPlan(planIn, 0) : planIn;
  const ids = outerBoundaryNodes(plan);
  if (!ids) return null;
  const map = edgeWallMap(plan);
  const pos = new Map(plan.nodes.map((n) => [n.id, nodePos(n)]));
  const n = ids.length;
  const pts = ids.map((id) => pos.get(id)!);
  const out = ids.map((id, i) => {
    const w = map.get(edgeKey(id, ids[(i + 1) % n]));
    return -((w && w.kind !== 'separator' ? w.thickness / 2 : 0) + margin);
  });
  const lines = pts.map((a, i) => {
    const d = norm(sub(pts[(i + 1) % n], a));
    return { p: add(a, scale(left(d), out[i])), d };
  });
  const res: V[] = [];
  for (let i = 0; i < n; i++) {
    const ip = (i - 1 + n) % n;
    const prev = lines[ip];
    const cur = lines[i];
    const step = () => res.push(add(pts[i], scale(left(prev.d), out[ip])), add(pts[i], scale(left(cur.d), out[i])));
    const parallel = Math.abs(cross(prev.d, cur.d)) < 1e-6 && dot(prev.d, cur.d) > 0;
    if (parallel) {
      if (Math.abs(out[i] - out[ip]) < 1e-6) continue; // segaris, tebal sama: buang
      step(); // tebal beda: tangga di titik ini
      continue;
    }
    // Sisi hampir sejajar: titik potong bisa terlempar jauh → pakai tangga.
    const x = lineIntersection(prev.p, prev.d, cur.p, cur.d);
    const limit = Math.max(Math.abs(out[i]), Math.abs(out[ip])) * 10 + 1;
    if (!x || Math.hypot(x.x - pts[i].x, x.y - pts[i].y) > limit) step();
    else res.push(x);
  }
  return res.length >= 3 ? res : null;
}

export const outlineArea = (poly: V[] | null) => (poly ? polygonArea(poly) : 0);

/** Kavling = garis luar bangunan (+ margin). Tidak mengubah apa pun bila belum ada ruangan. */
export function fitLotToBuilding(plan: Plan, margin: number): boolean {
  const poly = buildingOutline(plan, Math.max(0, margin));
  if (!poly) return false;
  plan.lot.polygon = poly.map((q) => [Math.round(q.x * 100) / 100, Math.round(q.y * 100) / 100]);
  return true;
}
