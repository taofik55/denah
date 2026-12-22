// Ekspor/impor JSON (meter) + migrasi versi skema. Lihat docs/schema.md.
import type { Furniture, Opening, Plan, Pt, Room, Storey, StoreyData, Wall } from './types';
import { storeyPlan, switchStorey, withStorey } from './storeys';
import { OPENING_TYPES, SCHEMA_VERSION, defaultLot, defaultRoof, emptyPlan, floorMaterialInfo, isFloorMaterial, isHexColor, isRoofType } from './plan';
import { FURNITURE, PAINT_MAT, clampParam, isFurnitureType } from './furniture';
import { furnitureBase, furnitureParts, normAngle } from '../geometry/furniture';
import { round2 } from '../geometry/vec';
import { roomCenterPolygon, roomInnerPolygon, syncRooms } from '../geometry/rooms';
import { polygonArea } from '../geometry/polygon';
import { wallLayout } from '../geometry/openings';
import { roadGeom } from '../geometry/road';
import { type StairVoid, stairVoids, voidHoles } from '../geometry/stairs';

const toM = (v: number) => {
  const r = Math.round(v * 100) / 10000;
  return r === 0 ? 0 : r;
};
const toCm = (v: number) => round2(v * 100);
const ptM = (p: { x: number; y: number }): Pt => [toM(p.x), toM(p.y)];

type Conv = (v: number) => number;

/** Parameter perabot: hanya yang bersatuan cm yang dikonversi. */
function convertParams(f: Furniture, conv: Conv): Record<string, number> {
  const out: Record<string, number> = {};
  const defs = FURNITURE[f.type]?.params ?? [];
  for (const [k, v] of Object.entries(f.params)) {
    const d = defs.find((q) => q.key === k);
    out[k] = d?.unit === 'cm' ? conv(v) : v;
  }
  return out;
}

/** Ubah semua besaran panjang dalam plan dengan fungsi f (cm↔m), termasuk isi lantai lain. Field turunan tidak disertakan. */
function convertLengths(p: Plan, f: Conv): Plan {
  return {
    schemaVersion: p.schemaVersion,
    unit: p.unit,
    meta: { ...p.meta },
    settings: {
      defaultCeilingHeight: f(p.settings.defaultCeilingHeight),
      slabThickness: f(p.settings.slabThickness),
      defaultWallThickness: f(p.settings.defaultWallThickness),
      ...(p.settings.exteriorColor ? { exteriorColor: p.settings.exteriorColor } : {}),
    },
    lot: { polygon: p.lot.polygon.map(([x, y]) => [f(x), f(y)] as Pt), ...(p.lot.follow ? { follow: { margin: f(p.lot.follow.margin) } } : {}) },
    // slope (derajat) tidak dikonversi
    road: p.road ? { ...p.road, width: f(p.road.width), gap: f(p.road.gap), level: f(p.road.level) } : null,
    storeys: p.storeys.map((st) => ({ id: st.id, name: st.name, elevation: f(st.elevation), ...(st.data ? { data: convertData(st.data, f) } : {}) })),
    activeStorey: p.activeStorey,
    ...convertData(p, f),
  };
}

/** Isi satu lantai (nodes … furniture) dikonversi dengan f. */
function convertData(p: StoreyData, f: Conv): StoreyData {
  return {
    nodes: p.nodes.map((n) => ({ id: n.id, x: f(n.x), y: f(n.y) })),
    walls: p.walls.map((w) => ({
      id: w.id,
      nodeA: w.nodeA,
      nodeB: w.nodeB,
      thickness: f(w.thickness),
      height: w.height == null ? null : f(w.height),
      kind: w.kind,
      ...(w.fence ? { fence: { style: w.fence.style, plinth: f(w.fence.plinth) } } : {}),
      notes: w.notes,
    })),
    rooms: p.rooms.map((r) => ({
      id: r.id,
      name: r.name,
      type: r.type,
      nodeIds: [...r.nodeIds],
      floorLevel: f(r.floorLevel),
      ceilingHeight: f(r.ceilingHeight),
      roof: r.roof,
      splitSides: r.splitSides,
      ...(r.floor ? { floor: { material: r.floor.material, color: r.floor.color, tile: f(r.floor.tile) } } : {}),
      ...(r.wallColor ? { wallColor: r.wallColor } : {}),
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
      ...(o.recess ? { recess: { depth: f(o.recess.depth), mode: o.recess.mode } } : {}),
      ...(o.transom ? { transom: { height: f(o.transom.height), kind: o.transom.kind } } : {}),
      notes: o.notes,
    })),
    furniture: p.furniture.map((q) => ({
      id: q.id,
      type: q.type,
      name: q.name,
      x: f(q.x),
      y: f(q.y),
      rotation: q.rotation,
      width: f(q.width),
      depth: f(q.depth),
      height: f(q.height),
      elevation: f(q.elevation),
      mirror: q.mirror,
      params: convertParams(q, f),
      ...(q.color ? { color: q.color } : {}),
      notes: q.notes,
    })),
  };
}

/** Isi satu lantai dalam meter + field turunan untuk Blender (plan = tampilan lantai itu). */
function exportStorey(plan: Plan, voids: { floor: StairVoid[]; slab: StairVoid[] } = { floor: [], slab: [] }) {
  const m = convertData(plan, toM) as unknown as {
    nodes: unknown[];
    walls: (Wall & { derived?: unknown })[];
    rooms: (Room & Record<string, unknown>)[];
    openings: (Opening & { derived?: unknown })[];
    furniture: (Furniture & { derived?: unknown })[];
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
    const center = roomCenterPolygon(plan, src);
    // Void tangga: lubang lantai (tangga lantai bawah) & dak (tangga lantai ini, bila ada lantai di atasnya).
    const floorHoles = voids.floor.length ? voidHoles(inner, voids.floor, 0.5).map((h) => h.map(ptM)) : [];
    const slabHoles = voids.slab.length ? voidHoles(center, voids.slab, 0.5).map((h) => h.map(ptM)) : [];
    r.derived = {
      centerPolygon: center.map(ptM),
      ...(floorHoles.length ? { floorHoles } : {}),
      ...(slabHoles.length ? { slabHoles } : {}),
    };
  });
  m.openings.forEach((o, i) => {
    const L = wallLayout(plan, plan.walls.find((w) => w.id === plan.openings[i].wallId)!);
    const x = L.ops.find((q) => q.op.id === o.id);
    o.derived = x ? { startFromA: toM(x.s), endFromA: toM(x.e) } : null;
  });
  m.furniture.forEach((q, i) => {
    const src = plan.furniture[i];
    q.derived = {
      base: toM(furnitureBase(plan, src)),
      parts: furnitureParts(src).map((p) => ({
        shape: p.shape,
        axis: p.axis,
        min: p.min.map(toM),
        max: p.max.map(toM),
        ...(p.pts ? { pts: p.pts.map(([x, y]) => [toM(x), toM(y)]) } : {}),
        material: p.mat,
        // Warna pilihan pada bahan utama (Blender membuat material dari warna ini).
        ...(src.color && p.mat === PAINT_MAT[src.type] ? { color: src.color } : {}),
      })),
    };
  });
  return { nodes: m.nodes, walls: m.walls, rooms: m.rooms, openings: m.openings, furniture: m.furniture };
}

/**
 * Bentuk JSON ekspor (meter) + field turunan untuk Blender. Isi lantai 1 selalu di field atas;
 * lantai lain di storeys[i] (nodes … furniture) beserta ketinggiannya.
 */
export function exportPlan(plan: Plan): Record<string, unknown> {
  const p0 = JSON.parse(JSON.stringify(plan)) as Plan;
  switchStorey(p0, p0.storeys[0].id);
  const m = convertLengths(p0, toM);
  // Jalan: permukaan 3D siap pakai (meter) untuk Blender.
  const rg = roadGeom(p0);
  if (m.road && rg) {
    const p3 = (p: { x: number; y: number; z: number }) => [toM(p.x), toM(p.y), toM(p.z)];
    (m.road as unknown as Record<string, unknown>).derived = {
      surface: rg.road.map(p3),
      shoulder: rg.shoulder?.map(p3) ?? null,
      talud: rg.talud?.map(p3) ?? null,
      center: rg.center.map(p3),
      edgeLevels: rg.edgeZ.map(toM),
    };
  }
  const sv = p0.storeys.map((_, i) => stairVoids(storeyPlan(p0, i)));
  const voidsOf = (i: number) => ({ floor: i > 0 ? sv[i - 1] : [], slab: i < sv.length - 1 ? sv[i] : [] });
  const ground = exportStorey(p0, voidsOf(0));
  return {
    schemaVersion: plan.schemaVersion,
    unit: 'm',
    coordinateSystem:
      'x: barat→timur (depan→belakang rumah), y: selatan→utara, z: tinggi; 0 = lantai dalam lantai 1. Perabot: x,y = titik tengah, rotasi berlawanan jarum jam (derajat), sisi belakang di +y lokal.',
    meta: m.meta,
    settings: m.settings,
    lot: m.lot,
    road: m.road,
    activeStorey: plan.activeStorey,
    storeys: p0.storeys.map((st, i) => ({ id: st.id, name: st.name, elevation: toM(st.elevation), ...(i > 0 ? exportStorey(storeyPlan(p0, i), voidsOf(i)) : {}) })),
    ...ground,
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
  // v1 → v2: perabot.
  1: (d) => ({ ...d, schemaVersion: 2, furniture: Array.isArray(d.furniture) ? d.furniture : [] }),
  // v2 → v3: penutup atas ruangan (dak / terbuka / kanopi).
  2: (d) => ({
    ...d,
    schemaVersion: 3,
    rooms: (d.rooms ?? []).map((r: Raw) => ({ roof: defaultRoof(r.type ?? 'kamar'), ...r })),
  }),
  // v3 → v4: lantai bertingkat (data lama = lantai 1).
  3: (d) => ({ ...d, schemaVersion: 4, storeys: [{ id: 'lt1', name: 'Lantai 1', elevation: 0 }], activeStorey: 'lt1' }),
};

const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const str = (v: unknown, d = '') => (typeof v === 'string' ? v : d);

/** Lengkapi field yang hilang dan buang referensi rusak (satuan file, cm atau m). */
function normalize(d: Raw): Plan {
  const base = emptyPlan();
  const settings = { ...base.settings, ...(d.settings ?? {}) };
  if (!isHexColor(settings.exteriorColor)) delete settings.exteriorColor;
  // Lantai: isi field atas milik lantai yang tidak membawa isi sendiri (lantai aktif / lantai 1 di file ekspor).
  const rawStoreys: Raw[] = Array.isArray(d.storeys) && d.storeys.length ? d.storeys : [{ id: 'lt1', name: 'Lantai 1', elevation: 0 }];
  const own = (s: Raw): Raw | null => (s.data && typeof s.data === 'object' ? s.data : Array.isArray(s.nodes) ? s : null);
  let holder = rawStoreys.findIndex((s) => s.id === d.activeStorey && !own(s));
  if (holder < 0) holder = rawStoreys.findIndex((s) => !own(s));
  if (holder < 0) holder = 0;
  const seen = new Set<string>();
  const storeys: Storey[] = rawStoreys.map((s, i) => {
    let id = str(s.id) || `lt${i + 1}`;
    if (seen.has(id)) id = `${id}_${i}`;
    seen.add(id);
    const st: Storey = { id, name: str(s.name, `Lantai ${i + 1}`), elevation: num(s.elevation, 0) };
    if (i !== holder) st.data = normData(own(s) ?? {}, settings);
    return st;
  });
  const top = own(rawStoreys[holder]) ?? d;
  const plan: Plan = {
    schemaVersion: SCHEMA_VERSION,
    unit: 'cm',
    meta: { ...base.meta, ...(d.meta ?? {}) },
    settings,
    lot:
      d.lot && Array.isArray(d.lot.polygon)
        ? {
            polygon: d.lot.polygon.map((p: number[]) => [num(p[0], 0), num(p[1], 0)] as Pt),
            ...(d.lot.follow && typeof d.lot.follow === 'object' ? { follow: { margin: Math.max(0, num(d.lot.follow.margin, 0)) } } : {}),
          }
        : defaultLot(),
    road: normRoad(d.road),
    storeys,
    activeStorey: storeys[holder].id,
    ...normData(top, settings),
  };
  if (typeof d.activeStorey === 'string' && storeys.some((s) => s.id === d.activeStorey)) switchStorey(plan, d.activeStorey);
  return plan;
}

/** Isi satu lantai: lengkapi field dan buang referensi rusak. */
function normData(d: Raw, settings: Plan['settings']): StoreyData {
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
      kind: w.kind === 'separator' ? 'separator' : w.kind === 'fence' ? 'fence' : 'wall',
      ...(w.kind === 'fence'
        ? {
            fence: {
              style: ['besi', 'bata_besi', 'kayu'].includes(w.fence?.style) ? w.fence.style : 'besi',
              plinth: num(w.fence?.plinth, NaN),
            },
          }
        : {}),
      notes: str(w.notes),
    }));
  const wallIds = new Set(walls.map((w) => w.id));
  return {
    nodes,
    walls,
    rooms: (Array.isArray(d.rooms) ? d.rooms : []).map((r: Raw) => ({
      id: str(r.id),
      name: str(r.name, 'Ruang'),
      type: r.type ?? 'kamar',
      nodeIds: Array.isArray(r.nodeIds) ? r.nodeIds.filter((x: string) => nodeIds.has(x)) : [],
      floorLevel: num(r.floorLevel, 0),
      ceilingHeight: num(r.ceilingHeight, settings.defaultCeilingHeight),
      roof: isRoofType(r.roof) ? r.roof : defaultRoof(r.type ?? 'kamar'),
      splitSides: !!r.splitSides,
      ...(r.floor && isFloorMaterial(r.floor.material)
        ? { floor: { material: r.floor.material, color: isHexColor(r.floor.color) ? r.floor.color : floorMaterialInfo(r.floor.material).color, tile: num(r.floor.tile, NaN) } }
        : {}),
      ...(isHexColor(r.wallColor) ? { wallColor: r.wallColor } : {}),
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
        type: o.type in OPENING_TYPES ? o.type : 'pintu',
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
        ...(o.type === 'lekukan'
          ? { recess: { depth: num(o.recess?.depth, NaN), mode: o.recess?.mode === 'menonjol' ? 'menonjol' : 'masuk' } }
          : {}),
        ...(o.transom && typeof o.transom.height === 'number' && o.transom.height > 0
          ? { transom: { height: o.transom.height, kind: o.transom.kind === 'kaca' ? 'kaca' : 'jalusi' } }
          : {}),
        notes: str(o.notes),
      })),
    furniture: (Array.isArray(d.furniture) ? d.furniture : []).map((f: Raw) => normFurniture(f)),
  };
}

const COMPASS = ['utara', 'selatan', 'timur', 'barat'];

/** Jalan: null bila tidak ada/rusak. Panjang di sini masih dalam satuan file (cm atau m). */
function normRoad(r: Raw | null | undefined): Plan['road'] {
  if (!r || typeof r !== 'object') return null;
  const side = COMPASS.includes(r.side) ? r.side : 'barat';
  const along = side === 'barat' || side === 'timur' ? ['utara', 'selatan'] : ['timur', 'barat'];
  return {
    side,
    width: num(r.width, NaN),
    gap: num(r.gap, 0),
    slope: Math.max(0, Math.min(45, num(r.slope, 0))),
    downTo: along.includes(r.downTo) ? r.downTo : along[0],
    level: num(r.level, 0),
  };
}

function normFurniture(f: Raw): Furniture {
  const type = isFurnitureType(f.type) ? f.type : 'kotak';
  const def = FURNITURE[type];
  const params: Record<string, number> = {};
  // Parameter cm belum dibatasi di sini: data bisa masih dalam meter (konversi terjadi setelahnya).
  for (const q of def.params) {
    const v = num(f.params?.[q.key], NaN);
    if (Number.isFinite(v)) params[q.key] = q.unit === 'cm' ? v : clampParam(q, v);
  }
  const pos = (v: unknown, d: number) => (typeof v === 'number' && v > 0 ? v : d);
  return {
    id: str(f.id),
    type,
    name: str(f.name, def.label),
    x: num(f.x, 0),
    y: num(f.y, 0),
    rotation: normAngle(num(f.rotation, 0)),
    width: pos(f.width, def.w),
    depth: pos(f.depth, def.d),
    height: pos(f.height, def.h),
    elevation: Math.max(0, num(f.elevation, 0)),
    mirror: !!f.mirror,
    params,
    ...(isHexColor(f.color) ? { color: f.color } : {}),
    notes: str(f.notes),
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
  // Field turunan tidak dipakai saat impor (lantai atas dan lantai di storeys[]).
  const stripDerived = (x: Raw) => {
    for (const w of x.walls ?? []) delete w.derived;
    for (const o of x.openings ?? []) delete o.derived;
    for (const f of x.furniture ?? []) delete f.derived;
    for (const r of x.rooms ?? []) {
      delete r.polygon;
      delete r.area;
      delete r.derived;
    }
  };
  stripDerived(d);
  for (const st of Array.isArray(d.storeys) ? d.storeys : []) stripDerived(st.data ?? st);
  if (d.road) delete d.road.derived;
  let plan = normalize({ ...d, unit: 'cm' });
  if (isMeter) plan = { ...convertLengths(plan, toCm), unit: 'cm' };
  // Nilai yang hilang/rusak diisi setelah konversi satuan, di setiap lantai.
  if (plan.road && !(plan.road.width > 0)) plan.road.width = 600;
  plan.storeys.forEach((_, i) =>
    withStorey(plan, i, (sp) => {
      for (const o of sp.openings) if (o.recess && !(o.recess.depth > 0)) o.recess.depth = 5;
      for (const w of sp.walls) if (w.fence && !(w.fence.plinth >= 0)) w.fence.plinth = 60;
      for (const r of sp.rooms) if (r.floor && !(r.floor.tile >= 0)) r.floor.tile = floorMaterialInfo(r.floor.material).tile;
      syncRooms(sp);
    }),
  );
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
