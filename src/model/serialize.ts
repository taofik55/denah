// Ekspor/impor JSON (meter) + migrasi versi skema. Lihat docs/schema.md.
import type { Opening, Plan, Pt, Room, Wall } from './types';
import { SCHEMA_VERSION, defaultLot, emptyPlan } from './plan';
import { round2 } from '../geometry/vec';
import { roomCenterPolygon, roomInnerPolygon, syncRooms } from '../geometry/rooms';
import { polygonArea } from '../geometry/polygon';
import { wallLayout } from '../geometry/openings';

const toM = (v: number) => {
  const r = Math.round(v * 100) / 10000;
  return r === 0 ? 0 : r;
};
const toCm = (v: number) => round2(v * 100);
const ptM = (p: { x: number; y: number }): Pt => [toM(p.x), toM(p.y)];

type Conv = (v: number) => number;

/** Ubah semua besaran panjang dalam plan dengan fungsi f (cm↔m). Field turunan tidak disertakan. */
function convertLengths(p: Plan, f: Conv): Plan {
  return {
    schemaVersion: p.schemaVersion,
    unit: p.unit,
    meta: { ...p.meta },
    settings: {
      defaultCeilingHeight: f(p.settings.defaultCeilingHeight),
      slabThickness: f(p.settings.slabThickness),
      defaultWallThickness: f(p.settings.defaultWallThickness),
    },
    lot: { polygon: p.lot.polygon.map(([x, y]) => [f(x), f(y)] as Pt) },
    nodes: p.nodes.map((n) => ({ id: n.id, x: f(n.x), y: f(n.y) })),
    walls: p.walls.map((w) => ({
      id: w.id,
      nodeA: w.nodeA,
      nodeB: w.nodeB,
      thickness: f(w.thickness),
      height: w.height == null ? null : f(w.height),
      kind: w.kind,
      notes: w.notes,
    })),
    rooms: p.rooms.map((r) => ({
      id: r.id,
      name: r.name,
      type: r.type,
      nodeIds: [...r.nodeIds],
      floorLevel: f(r.floorLevel),
      ceilingHeight: f(r.ceilingHeight),
      measured: r.measured,
      measuredDiagonals: r.measuredDiagonals
        ? (r.measuredDiagonals.map((d) => (d == null ? null : f(d))) as [number | null, number | null])
        : null,
      notes: r.notes,
    })),
    openings: p.openings.map((o) => ({
      id: o.id,
      wallId: o.wallId,
      type: o.type,
      offsetFrom: o.offsetFrom,
      offset: f(o.offset),
      width: f(o.width),
      sill: f(o.sill),
      head: f(o.head),
      leaves: o.leaves,
      swing: { side: o.swing.side, hinge: o.swing.hinge },
      notes: o.notes,
    })),
  };
}

/** Bentuk JSON ekspor (meter) + field turunan untuk Blender. */
export function exportPlan(plan: Plan): Record<string, unknown> {
  const m = convertLengths(plan, toM) as unknown as Record<string, unknown> & {
    walls: (Wall & { derived?: unknown })[];
    rooms: (Room & Record<string, unknown>)[];
    openings: (Opening & { derived?: unknown })[];
  };
  m.walls.forEach((w, i) => {
    const L = wallLayout(plan, plan.walls[i]);
    w.derived = {
      length: toM(L.length),
      extA: toM(L.extA),
      extB: toM(L.extB),
      base: toM(L.base),
      height: toM(L.height),
      pieces: L.pieces.map((p) => [toM(p.u0), toM(p.u1), toM(p.z0), toM(p.z1)]),
    };
  });
  m.rooms.forEach((r, i) => {
    const src = plan.rooms[i];
    const inner = roomInnerPolygon(plan, src);
    r.polygon = inner.map(ptM);
    r.area = Math.round(polygonArea(inner) / 100 + 1e-7) / 100;
    r.derived = { centerPolygon: roomCenterPolygon(plan, src).map(ptM) };
  });
  m.openings.forEach((o, i) => {
    const L = wallLayout(plan, plan.walls.find((w) => w.id === plan.openings[i].wallId)!);
    const x = L.ops.find((q) => q.op.id === o.id);
    o.derived = x ? { startFromA: toM(x.s), endFromA: toM(x.e) } : null;
  });
  return {
    schemaVersion: plan.schemaVersion,
    unit: 'm',
    coordinateSystem:
      'x: barat→timur (depan→belakang rumah), y: selatan→utara, z: tinggi; 0 = lantai dalam lantai 1. Garis depan kavling: x = y / 7.5',
    meta: m.meta,
    settings: m.settings,
    lot: m.lot,
    nodes: m.nodes,
    walls: m.walls,
    rooms: m.rooms,
    openings: m.openings,
  };
}

export const exportJSON = (plan: Plan) => JSON.stringify(exportPlan(plan), null, 2);

// ---------------------------------------------------------------- impor & migrasi

type Raw = Record<string, any>;

/** Migrasi berurutan: MIGRATIONS[v] mengubah data versi v ke v+1. */
const MIGRATIONS: Record<number, (d: Raw) => Raw> = {
  // v0: prototipe awal tanpa schemaVersion, tanpa 'kind' di tembok dan tanpa 'swing' di bukaan.
  0: (d) => ({
    ...d,
    schemaVersion: 1,
    walls: (d.walls ?? []).map((w: Raw) => ({ kind: 'wall', ...w })),
    openings: (d.openings ?? []).map((o: Raw) => ({
      swing: { side: o.swing === 'out' ? 'right' : 'left', hinge: 'A' },
      ...o,
      ...(typeof o.swing === 'string' ? { swing: { side: o.swing === 'out' ? 'right' : 'left', hinge: 'A' } } : {}),
    })),
  }),
};

const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const str = (v: unknown, d = '') => (typeof v === 'string' ? v : d);

/** Lengkapi field yang hilang dan buang referensi rusak. Data dalam cm. */
function normalize(d: Raw): Plan {
  const base = emptyPlan();
  const nodes = (Array.isArray(d.nodes) ? d.nodes : []).map((n: Raw) => ({ id: str(n.id), x: num(n.x, 0), y: num(n.y, 0) }));
  const nodeIds = new Set(nodes.map((n: { id: string }) => n.id));
  const walls: Wall[] = (Array.isArray(d.walls) ? d.walls : [])
    .filter((w: Raw) => nodeIds.has(w.nodeA) && nodeIds.has(w.nodeB))
    .map((w: Raw) => ({
      id: str(w.id),
      nodeA: w.nodeA,
      nodeB: w.nodeB,
      thickness: num(w.thickness, base.settings.defaultWallThickness),
      height: typeof w.height === 'number' ? w.height : null,
      kind: w.kind === 'separator' ? 'separator' : 'wall',
      notes: str(w.notes),
    }));
  const wallIds = new Set(walls.map((w) => w.id));
  const settings = { ...base.settings, ...(d.settings ?? {}) };
  return {
    schemaVersion: SCHEMA_VERSION,
    unit: 'cm',
    meta: { ...base.meta, ...(d.meta ?? {}) },
    settings,
    lot: d.lot && Array.isArray(d.lot.polygon) ? { polygon: d.lot.polygon.map((p: number[]) => [num(p[0], 0), num(p[1], 0)] as Pt) } : defaultLot(),
    nodes,
    walls,
    rooms: (Array.isArray(d.rooms) ? d.rooms : []).map((r: Raw) => ({
      id: str(r.id),
      name: str(r.name, 'Ruang'),
      type: r.type ?? 'kamar',
      nodeIds: Array.isArray(r.nodeIds) ? r.nodeIds.filter((x: string) => nodeIds.has(x)) : [],
      floorLevel: num(r.floorLevel, 0),
      ceilingHeight: num(r.ceilingHeight, settings.defaultCeilingHeight),
      measured: !!r.measured,
      measuredDiagonals: Array.isArray(r.measuredDiagonals)
        ? [typeof r.measuredDiagonals[0] === 'number' ? r.measuredDiagonals[0] : null, typeof r.measuredDiagonals[1] === 'number' ? r.measuredDiagonals[1] : null]
        : null,
      notes: str(r.notes),
    })),
    openings: (Array.isArray(d.openings) ? d.openings : [])
      .filter((o: Raw) => wallIds.has(o.wallId))
      .map((o: Raw) => ({
        id: str(o.id),
        wallId: o.wallId,
        type: o.type ?? 'pintu',
        offsetFrom: o.offsetFrom === 'B' ? 'B' : 'A',
        offset: num(o.offset, 0),
        width: num(o.width, 80),
        sill: num(o.sill, 0),
        head: num(o.head, 210),
        leaves: num(o.leaves, 1),
        swing: {
          side: o.swing?.side === 'right' ? 'right' : 'left',
          hinge: o.swing?.hinge === 'B' ? 'B' : 'A',
        },
        notes: str(o.notes),
      })),
  };
}

/** Terima data mentah (cm atau m, versi lama atau baru) → Plan internal (cm). */
export function migrate(raw: unknown): Plan {
  if (!raw || typeof raw !== 'object') throw new Error('Format file tidak dikenal.');
  let d: Raw = JSON.parse(JSON.stringify(raw));
  let v = typeof d.schemaVersion === 'number' ? d.schemaVersion : 0;
  if (v > SCHEMA_VERSION) throw new Error(`File memakai skema versi ${v}, app ini baru versi ${SCHEMA_VERSION}.`);
  while (v < SCHEMA_VERSION) {
    d = MIGRATIONS[v](d);
    v += 1;
  }
  const isMeter = d.unit === 'm';
  // Field turunan tidak dipakai saat impor.
  for (const w of d.walls ?? []) delete w.derived;
  for (const o of d.openings ?? []) delete o.derived;
  for (const r of d.rooms ?? []) {
    delete r.polygon;
    delete r.area;
    delete r.derived;
  }
  let plan = normalize({ ...d, unit: 'cm' });
  if (isMeter) plan = { ...convertLengths(plan, toCm), unit: 'cm' };
  syncRooms(plan);
  return plan;
}

export function importJSON(text: string): Plan {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('Teks bukan JSON yang valid.');
  }
  return migrate(data);
}
