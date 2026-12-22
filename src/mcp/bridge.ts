// Jembatan MCP: app menyambung ke server MCP lokal (mcp/server.mjs) lewat WebSocket, lalu menjalankan
// perintah Claude memakai store yang sama dengan antarmuka (validasi, Undo, tampilan ikut berubah).
import type { Furniture, Opening, Plan, Road, Room, RoomType, Selection, Wall } from '../model/types';
import type { Store } from '../model/store';
import type { Editor2D } from '../ui/editor2d';
import type { View3D } from '../ui/view3d';
import { DEFAULT_FENCE, FENCE_STYLES, FLOOR_MATERIALS, OPENING_TYPES, ROOF_TYPES, ROOM_TYPES, defaultRoof, floorMaterialInfo, isRoofType } from '../model/plan';
import { FURNITURE, isFurnitureType } from '../model/furniture';
import { exportJSON } from '../model/serialize';
import { V, dist, sub } from '../geometry/vec';
import { polygonArea } from '../geometry/polygon';
import { roomInnerPolygon, roomSides, roomsOfWall } from '../geometry/rooms';
import { addWallBetween, deleteWall, endCompass, getOpening, getWall, openingStartFromA, wallEnds, wallLength } from '../geometry/walls';
import { addRoomFromInnerPolygon, setWallLength } from '../geometry/edit';
import { addOpening, makeOpening, placeOpeningAt, updateOpening } from '../geometry/openings';
import { getFurniture, makeFurniture, updateFurniture } from '../geometry/furniture';
import { fitLotToBuilding } from '../geometry/outline';
import { activeStorey, addStorey, deleteStorey, switchStorey } from '../model/storeys';
import { toast } from '../ui/dialogs';

export interface BridgeContext {
  store: Store;
  editor: Editor2D;
  view3d: View3D;
  projectName: () => string;
  onStatus: (s: 'off' | 'connecting' | 'on') => void;
}

type Params = Record<string, any>;
type Handler = (p: Params) => unknown | Promise<unknown>;

const r1 = (v: number) => Math.round(v * 10) / 10;
const compassOf = (d: V) => (Math.abs(d.x) >= Math.abs(d.y) ? (d.x > 0 ? 'timur' : 'barat') : d.y > 0 ? 'utara' : 'selatan');

/** Ringkasan denah untuk Claude (cm). */
function summarize(plan: Plan, project: string) {
  const rooms = plan.rooms.map((r) => {
    const inner = roomInnerPolygon(plan, r);
    const c = inner.reduce((s, p) => ({ x: s.x + p.x / inner.length, y: s.y + p.y / inner.length }), { x: 0, y: 0 });
    return {
      id: r.id,
      name: r.name,
      type: r.type,
      roof: r.roof,
      area_m2: Math.round(polygonArea(inner) / 100) / 100,
      ceilingHeight: r.ceilingHeight,
      floorLevel: r.floorLevel,
      measured: r.measured,
      floor: r.floor ?? null,
      wallColor: r.wallColor ?? null,
      center: [r1(c.x), r1(c.y)],
      // sisi dalam (plester ke plester), arah = sisi mana dari ruangan
      sides: roomSides(plan, r).map((s) => {
        const mid = { x: (s.innerA.x + s.innerB.x) / 2, y: (s.innerA.y + s.innerB.y) / 2 };
        return { side: compassOf(sub(mid, c)), length: r1(s.length), wallIds: s.wallIds };
      }),
    };
  });
  const walls = plan.walls.map((w) => {
    const [a, b] = wallEnds(plan, w);
    return {
      id: w.id,
      kind: w.kind,
      a: [r1(a.x), r1(a.y)],
      b: [r1(b.x), r1(b.y)],
      endA: endCompass(plan, w, 'A'),
      endB: endCompass(plan, w, 'B'),
      length: r1(wallLength(plan, w)),
      thickness: w.thickness,
      height: w.height,
      ...(w.fence ? { fence: w.fence } : {}),
      rooms: roomsOfWall(plan, w.id).map((x) => ({ id: x.room.id, name: x.room.name, side: x.side })),
    };
  });
  const openings = plan.openings.map((o) => ({
    id: o.id,
    wallId: o.wallId,
    type: o.type,
    offsetFrom: o.offsetFrom,
    offset: r1(o.offset),
    width: o.width,
    sill: o.sill,
    head: o.head,
    leaves: o.leaves,
    side: o.swing.side,
    hinge: o.swing.hinge,
    startFromA: r1(openingStartFromA(plan, o)),
    ...(o.recess ? { recess: o.recess } : {}),
    ...(o.transom ? { transom: o.transom } : {}),
  }));
  const furniture = plan.furniture.map((f) => ({
    id: f.id,
    type: f.type,
    name: f.name,
    x: r1(f.x),
    y: r1(f.y),
    rotation: f.rotation,
    width: f.width,
    depth: f.depth,
    height: f.height,
    elevation: f.elevation,
    mirror: f.mirror,
    params: f.params,
    color: f.color ?? null,
  }));
  const lp = plan.lot.polygon;
  return {
    project,
    unit: 'cm',
    storeys: plan.storeys.map((s, i) => ({ id: s.id, name: s.name, elevation: s.elevation, index: i, active: s.id === plan.activeStorey })),
    activeStorey: plan.activeStorey,
    coordinates: 'x barat→timur, y selatan→utara; rotasi perabot berlawanan jarum jam, 0 = depan menghadap selatan',
    settings: plan.settings,
    lot: {
      polygon: lp,
      area_m2: lp.length >= 3 ? Math.round(polygonArea(lp.map(([x, y]) => ({ x, y }))) / 100) / 100 : 0,
      follow: plan.lot.follow ?? null,
    },
    road: plan.road,
    rooms,
    walls,
    openings,
    furniture,
  };
}

function catalog() {
  return {
    openingTypes: Object.fromEntries(Object.entries(OPENING_TYPES).map(([k, d]) => [k, d])),
    furnitureTypes: Object.fromEntries(
      Object.entries(FURNITURE).map(([k, d]) => [
        k,
        {
          label: d.label,
          group: d.group,
          width: d.w,
          depth: d.d,
          height: d.h,
          elevation: d.elevation ?? 0,
          params: d.params.map((q) => ({ key: q.key, label: q.label, default: q.def, unit: q.unit, min: q.min, max: q.max, options: q.options })),
          mirror: d.mirrorLabels ?? null,
        },
      ]),
    ),
    roomTypes: ROOM_TYPES,
    roofTypes: ROOF_TYPES,
    fenceStyles: FENCE_STYLES,
    floorMaterials: FLOOR_MATERIALS,
  };
}

/** Gambar SVG denah 2D jadi PNG (gaya dihitung lalu ditanam supaya terbawa ke kanvas). */
async function svgToPng(svg: SVGSVGElement): Promise<string> {
  const W = svg.clientWidth;
  const H = svg.clientHeight;
  if (!W || !H) throw new Error('Denah 2D tidak terlihat. Buka tampilan 2D atau Berdampingan.');
  const clone = svg.cloneNode(true) as SVGSVGElement;
  const props = ['fill', 'fill-opacity', 'stroke', 'stroke-width', 'stroke-opacity', 'stroke-dasharray', 'opacity', 'font-size', 'font-weight', 'font-family', 'text-anchor', 'paint-order', 'display', 'visibility'];
  const src = [svg, ...Array.from(svg.querySelectorAll('*'))];
  const dst = [clone, ...Array.from(clone.querySelectorAll('*'))];
  src.forEach((el, i) => {
    const cs = getComputedStyle(el);
    (dst[i] as SVGElement).setAttribute('style', props.map((k) => `${k}:${cs.getPropertyValue(k)}`).join(';'));
  });
  clone.setAttribute('width', String(W));
  clone.setAttribute('height', String(H));
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  const bg = getComputedStyle(svg.parentElement ?? svg).backgroundColor || '#fff';
  const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(clone)], { type: 'image/svg+xml' }));
  try {
    const img = new Image();
    await new Promise<void>((res, rej) => {
      img.onload = () => res();
      img.onerror = () => rej(new Error('Gagal menggambar SVG.'));
      img.src = url;
    });
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const g = c.getContext('2d')!;
    g.fillStyle = bg;
    g.fillRect(0, 0, W, H);
    g.drawImage(img, 0, 0);
    return c.toDataURL('image/png');
  } finally {
    URL.revokeObjectURL(url);
  }
}

function makeHandlers(ctx: BridgeContext): Record<string, Handler> {
  const { store, editor, view3d } = ctx;
  /** Jalankan perubahan sebagai satu langkah Undo; string = pesan kesalahan. */
  const run = <T>(fn: (p: Plan) => T | string): T => {
    let out: T | undefined;
    const err = store.commit((p) => {
      const r = fn(p);
      if (typeof r === 'string') return r;
      out = r;
    });
    if (err) throw new Error(err);
    return out as T;
  };
  const wallOf = (p: Plan, id: string): Wall => {
    const w = getWall(p, id);
    if (!w) throw new Error(`Tembok ${id} tidak ditemukan. Lihat get_plan.`);
    return w;
  };
  const openingOut = (p: Plan, id: string) => {
    const o = getOpening(p, id)!;
    return { id: o.id, wallId: o.wallId, type: o.type, offsetFrom: o.offsetFrom, offset: r1(o.offset), width: o.width, sill: o.sill, head: o.head };
  };
  const furnOut = (f: Furniture) => ({ id: f.id, type: f.type, name: f.name, x: r1(f.x), y: r1(f.y), rotation: f.rotation, width: f.width, depth: f.depth, height: f.height });
  const openingPatch = (q: Params, base?: Opening): Partial<Opening> => {
    const patch: Partial<Opening> = {};
    for (const k of ['type', 'offsetFrom', 'offset', 'width', 'sill', 'head', 'leaves', 'recess', 'notes', 'wallId'] as const) if (q[k] !== undefined) (patch as Params)[k] = q[k];
    if (q.transom !== undefined) patch.transom = q.transom ?? undefined;
    if (q.side || q.hinge) patch.swing = { side: q.side ?? base?.swing.side ?? 'left', hinge: q.hinge ?? base?.swing.hinge ?? 'A' };
    if (patch.type && !(patch.type in OPENING_TYPES)) throw new Error(`Jenis bukaan "${patch.type}" tidak dikenal. Lihat get_catalog.`);
    return patch;
  };

  return {
    status: () => ({ project: ctx.projectName(), rooms: store.plan.rooms.length, walls: store.plan.walls.length, canUndo: store.canUndo }),
    get_plan: () => summarize(store.plan, ctx.projectName()),
    get_plan_json: () => JSON.parse(exportJSON(store.plan)),
    get_catalog: () => catalog(),
    screenshot: async (q) => {
      if (q.view === '2d') return { image: (await svgToPng(editor.svg)).split(',')[1] };
      const d = view3d.capture();
      if (!d) throw new Error('Tampilan 3D tidak terlihat. Buka tampilan 3D atau Berdampingan.');
      return { image: d.split(',')[1] };
    },

    add_walls: (q) =>
      run((p) => {
        const pts = (q.points as [number, number][]).map(([x, y]) => ({ x, y }));
        if (q.closed && pts.length >= 3) pts.push(pts[0]);
        const before = new Set(p.walls.map((w) => w.id));
        for (let i = 0; i + 1 < pts.length; i++) {
          if (dist(pts[i], pts[i + 1]) < 1) continue;
          addWallBetween(p, pts[i], pts[i + 1], { thickness: q.thickness ?? p.settings.defaultWallThickness, kind: q.kind ?? 'wall' });
        }
        return { newWallIds: p.walls.filter((w) => !before.has(w.id)).map((w) => w.id) };
      }),
    add_room: (q) =>
      run((p) => {
        const inner = (q.inner as [number, number][]).map(([x, y]) => ({ x, y }));
        const props: Partial<Room> = {};
        if (q.name) props.name = q.name;
        if (q.type) Object.assign(props, { type: q.type as RoomType, roof: defaultRoof(q.type as RoomType) });
        const r = addRoomFromInnerPolygon(p, inner, q.thickness ?? 10, props);
        if (!r) return 'Ruangan tidak terbentuk (poligon tidak valid atau tumpang tindih).';
        return { roomId: r.id, name: r.name, area_m2: Math.round(polygonArea(roomInnerPolygon(p, r)) / 100) / 100 };
      }),
    update_wall: (q) =>
      run((p) => {
        const w = wallOf(p, q.id);
        if (q.thickness !== undefined) w.thickness = q.thickness;
        if (q.height !== undefined) w.height = q.height;
        if (q.notes !== undefined) w.notes = q.notes;
        if (q.kind) {
          w.kind = q.kind;
          if (q.kind === 'separator') Object.assign(w, { thickness: 0, fence: undefined });
          else if (!w.thickness) w.thickness = p.settings.defaultWallThickness;
          if (q.kind === 'fence' && !w.fence) w.fence = { ...DEFAULT_FENCE };
          if (q.kind === 'wall') w.fence = undefined;
        }
        if (q.fence) {
          if (w.kind !== 'fence') return 'Gaya pagar hanya untuk tembok berjenis fence.';
          w.fence = { ...q.fence };
        }
        return { id: w.id, kind: w.kind, thickness: w.thickness, height: w.height };
      }),
    set_length: (q) =>
      run((p) => {
        const w = wallOf(p, q.wallId);
        const [a, b] = wallEnds(p, w);
        const hold = String(q.hold ?? 'A');
        // Titik yang ditahan: node A/B, atau ujung yang paling ke arah mata angin yang disebut.
        const dirs: Record<string, V> = { barat: { x: -1, y: 0 }, timur: { x: 1, y: 0 }, utara: { x: 0, y: 1 }, selatan: { x: 0, y: -1 } };
        const pickBy = (P: V, Q: V) => {
          if (hold === 'A' || hold === w.nodeA) return P === a || dist(P, a) <= dist(Q, a);
          if (hold === 'B' || hold === w.nodeB) return P === b || dist(P, b) <= dist(Q, b);
          const d = dirs[hold];
          if (!d) throw new Error('hold harus "A", "B", atau barat/timur/utara/selatan.');
          return P.x * d.x + P.y * d.y >= Q.x * d.x + Q.y * d.y;
        };
        const room = q.roomId ? p.rooms.find((r) => r.id === q.roomId) : null;
        if (q.roomId && !room) return `Ruangan ${q.roomId} tidak ditemukan.`;
        const side = room ? roomSides(p, room).find((s) => s.wallIds.includes(w.id)) : null;
        if (room && !side) return `Tembok ${w.id} bukan sisi ruangan ${room.name}.`;
        if (side && side.edges.length > 1) {
          const holdStart = pickBy(side.innerA, side.innerB);
          const e = holdStart ? side.edges[side.edges.length - 1] : side.edges[0];
          const target = e.length + (q.length - side.length);
          if (!(target >= 1)) return 'Terlalu pendek untuk potongan di ujung yang bergerak.';
          setWallLength(p, e.wallId!, target, holdStart ? e.a : e.b, room!.id);
        } else {
          const fixed = pickBy(a, b) ? w.nodeA : w.nodeB;
          setWallLength(p, w.id, q.length, fixed, room?.id ?? null);
        }
        return { wallId: w.id, length: r1(wallLength(p, getWall(p, w.id) ?? w)) };
      }),
    delete_wall: (q) =>
      run((p) => {
        wallOf(p, q.id);
        deleteWall(p, q.id);
        return { deleted: q.id };
      }),
    update_room: (q) =>
      run((p) => {
        const r = p.rooms.find((x) => x.id === q.id);
        if (!r) return `Ruangan ${q.id} tidak ditemukan.`;
        if (q.type && q.roof === undefined && r.roof === defaultRoof(r.type)) r.roof = defaultRoof(q.type);
        for (const k of ['name', 'type', 'ceilingHeight', 'floorLevel', 'measured', 'splitSides', 'notes'] as const) if (q[k] !== undefined) (r as Params)[k] = q[k];
        if (q.roof !== undefined) {
          if (!isRoofType(q.roof)) return 'roof harus dak, terbuka, atau kanopi.';
          r.roof = q.roof;
        }
        if (q.floor === null) delete r.floor;
        else if (q.floor) {
          const info = floorMaterialInfo(q.floor.material);
          r.floor = { material: info.value, color: q.floor.color ?? info.color, tile: q.floor.tile ?? info.tile };
        }
        if (q.wallColor === null) delete r.wallColor;
        else if (q.wallColor) r.wallColor = q.wallColor;
        return { id: r.id, name: r.name, type: r.type, roof: r.roof, floor: r.floor ?? null, wallColor: r.wallColor ?? null };
      }),
    add_opening: (q) =>
      run((p) => {
        const w = wallOf(p, q.wallId);
        const patch = openingPatch(q);
        let id: string;
        if (q.offset !== undefined) {
          const op = makeOpening(patch.type!, w.id, patch);
          const err = addOpening(p, op);
          if (err) return err;
          id = op.id;
        } else {
          const [a, b] = wallEnds(p, w);
          const res = placeOpeningAt(p, w.id, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, patch.type!, { width: patch.width });
          if (res.error) return res.error;
          id = res.op!.id;
          const rest = { ...patch };
          delete rest.width;
          delete rest.type;
          if (Object.keys(rest).length) {
            const err = updateOpening(p, id, rest);
            if (err) return err;
          }
        }
        editor.refitFurniture(p);
        return openingOut(p, id);
      }),
    update_opening: (q) =>
      run((p) => {
        const o = getOpening(p, q.id);
        if (!o) return `Bukaan ${q.id} tidak ditemukan.`;
        const err = updateOpening(p, q.id, openingPatch(q, o));
        if (err) return err;
        editor.refitFurniture(p);
        return openingOut(p, q.id);
      }),
    delete_opening: (q) =>
      run((p) => {
        if (!getOpening(p, q.id)) return `Bukaan ${q.id} tidak ditemukan.`;
        p.openings = p.openings.filter((o) => o.id !== q.id);
        return { deleted: q.id };
      }),
    add_furniture: (q) =>
      run((p) => {
        if (!isFurnitureType(q.type)) return `Jenis perabot "${q.type}" tidak dikenal. Lihat get_catalog.`;
        const patch: Partial<Furniture> = {};
        for (const k of ['rotation', 'width', 'depth', 'height', 'elevation', 'mirror', 'name', 'color'] as const) if (q[k] !== undefined) (patch as Params)[k] = q[k];
        const f = makeFurniture(q.type, { x: q.x, y: q.y }, patch);
        if (q.params) f.params = { ...f.params, ...q.params };
        if (q.snap !== false) Object.assign(f, editor.placeFurniture(f, { x: q.x, y: q.y }, q.rotation === undefined));
        p.furniture.push(f);
        // validasi ukuran/param lewat updateFurniture
        const err = updateFurniture(p, f.id, {});
        if (err) return err;
        return furnOut(getFurniture(p, f.id)!);
      }),
    update_furniture: (q) =>
      run((p) => {
        const f = getFurniture(p, q.id);
        if (!f) return `Perabot ${q.id} tidak ditemukan.`;
        const patch: Partial<Furniture> = {};
        for (const k of ['x', 'y', 'rotation', 'width', 'depth', 'height', 'elevation', 'mirror', 'name', 'notes'] as const) if (q[k] !== undefined) (patch as Params)[k] = q[k];
        if (q.params) patch.params = q.params;
        if (q.color !== undefined) patch.color = q.color ?? undefined;
        const err = updateFurniture(p, q.id, patch);
        if (err) return err;
        if (q.color === null) delete getFurniture(p, q.id)!.color;
        if (!('x' in patch || 'y' in patch)) editor.fitFurniture(p, q.id);
        return furnOut(getFurniture(p, q.id)!);
      }),
    delete_furniture: (q) =>
      run((p) => {
        if (!getFurniture(p, q.id)) return `Perabot ${q.id} tidak ditemukan.`;
        p.furniture = p.furniture.filter((f) => f.id !== q.id);
        return { deleted: q.id };
      }),
    set_lot: (q) =>
      run((p) => {
        if (q.polygon) p.lot.polygon = (q.polygon as [number, number][]).map(([x, y]) => [x, y]);
        if (q.follow !== undefined) p.lot.follow = q.follow == null ? null : { margin: q.follow };
        if (q.fitToBuilding !== undefined && !fitLotToBuilding(p, q.fitToBuilding)) return 'Belum ada ruangan untuk acuan kavling.';
        if (p.lot.follow && !fitLotToBuilding(p, p.lot.follow.margin)) return 'Belum ada ruangan untuk acuan kavling.';
        const lp = p.lot.polygon;
        return { points: lp.length, area_m2: lp.length >= 3 ? Math.round(polygonArea(lp.map(([x, y]) => ({ x, y }))) / 100) / 100 : 0, follow: p.lot.follow ?? null };
      }),
    set_road: (q) =>
      run((p) => {
        const r = q.road as Road | null;
        if (r) {
          const along = r.side === 'barat' || r.side === 'timur' ? ['utara', 'selatan'] : ['timur', 'barat'];
          if (!along.includes(r.downTo)) return `downTo untuk jalan di ${r.side} harus ${along.join(' atau ')}.`;
        }
        p.road = r ? { ...r } : null;
        return { road: p.road };
      }),
    update_settings: (q) =>
      run((p) => {
        if (q.exteriorColor === null) delete p.settings.exteriorColor;
        else if (q.exteriorColor) p.settings.exteriorColor = q.exteriorColor;
        if (q.defaultCeilingHeight) p.settings.defaultCeilingHeight = q.defaultCeilingHeight;
        if (q.defaultWallThickness) p.settings.defaultWallThickness = q.defaultWallThickness;
        return { settings: p.settings };
      }),
    switch_storey: (q) =>
      run((p) => {
        if (!p.storeys.some((s) => s.id === q.id)) return `Lantai ${q.id} tidak ditemukan.`;
        store.select(null);
        switchStorey(p, q.id);
        return { activeStorey: p.activeStorey, name: activeStorey(p).name };
      }),
    add_storey: (q) =>
      run((p) => {
        const id = addStorey(p, { name: q.name, elevation: q.elevation, copyWalls: !!q.copyWalls });
        if (q.activate !== false) switchStorey(p, id);
        const s = p.storeys.find((x) => x.id === id)!;
        return { id, name: s.name, elevation: s.elevation, active: p.activeStorey === id };
      }),
    update_storey: (q) =>
      run((p) => {
        const i = p.storeys.findIndex((s) => s.id === q.id);
        if (i < 0) return `Lantai ${q.id} tidak ditemukan.`;
        if (q.name) p.storeys[i].name = q.name;
        if (q.elevation !== undefined && i > 0) p.storeys[i].elevation = q.elevation;
        return { id: q.id, name: p.storeys[i].name, elevation: p.storeys[i].elevation };
      }),
    delete_storey: (q) =>
      run((p) => {
        store.select(null);
        return deleteStorey(p, q.id) ?? { deleted: q.id, activeStorey: p.activeStorey };
      }),
    select: (q) => {
      const sel = q.kind ? ({ kind: q.kind, id: q.id } as Selection) : null;
      store.select(sel);
      return { selected: sel };
    },
    undo: () => {
      store.undo();
      return { canUndo: store.canUndo, canRedo: store.canRedo };
    },
    redo: () => {
      store.redo();
      return { canUndo: store.canUndo, canRedo: store.canRedo };
    },
  };
}

const READ_ONLY = new Set(['status', 'get_plan', 'get_plan_json', 'get_catalog', 'screenshot']);

export const MCP_KEY = 'denah3d.mcp';
const DEFAULT_URL = 'ws://127.0.0.1:4180';

/** Sambungan ke server MCP, dengan sambung-ulang selama diaktifkan. */
export class McpBridge {
  private ws: WebSocket | null = null;
  private timer = 0;
  private enabled = false;
  private handlers: Record<string, Handler>;
  status: 'off' | 'connecting' | 'on' = 'off';

  constructor(private ctx: BridgeContext, private url = DEFAULT_URL) {
    this.handlers = makeHandlers(ctx);
  }

  get isEnabled() {
    return this.enabled;
  }

  setEnabled(on: boolean) {
    this.enabled = on;
    try {
      localStorage.setItem(MCP_KEY, on ? '1' : '0');
    } catch {
      /* simpanan terblokir: tetap jalan selama sesi */
    }
    clearTimeout(this.timer);
    if (on) this.connect();
    else {
      this.ws?.close();
      this.ws = null;
      this.setStatus('off');
    }
  }

  private setStatus(s: 'off' | 'connecting' | 'on') {
    this.status = s;
    this.ctx.onStatus(s);
  }

  private connect() {
    if (!this.enabled) return;
    this.setStatus('connecting');
    let ws: WebSocket;
    try {
      ws = new WebSocket(this.url);
    } catch {
      this.retry();
      return;
    }
    this.ws = ws;
    ws.onopen = () => {
      this.setStatus('on');
      ws.send(JSON.stringify({ type: 'hello', project: this.ctx.projectName() }));
      toast('Claude (MCP) tersambung. Claude bisa membaca & mengedit denah ini.', 'ok');
    };
    ws.onclose = () => {
      if (this.ws === ws) this.ws = null;
      if (this.status === 'on') toast('Sambungan Claude (MCP) terputus. Mencoba lagi…', 'warn');
      this.retry();
    };
    ws.onerror = () => ws.close();
    ws.onmessage = (ev) => void this.handle(ws, String(ev.data));
  }

  private retry() {
    if (!this.enabled) {
      this.setStatus('off');
      return;
    }
    this.setStatus('connecting');
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => this.connect(), 3000);
  }

  private async handle(ws: WebSocket, data: string) {
    let msg: { id: number; method: string; params?: Params };
    try {
      msg = JSON.parse(data);
    } catch {
      return;
    }
    const h = this.handlers[msg.method];
    try {
      if (!h) throw new Error(`Perintah "${msg.method}" tidak dikenal oleh app (perbarui app/server).`);
      const result = await h(msg.params ?? {});
      if (!READ_ONLY.has(msg.method)) toast(`Claude: ${msg.method.replace(/_/g, ' ')}`, 'ok', 1800);
      ws.send(JSON.stringify({ id: msg.id, ok: true, result: result ?? null }));
    } catch (e) {
      ws.send(JSON.stringify({ id: msg.id, ok: false, error: e instanceof Error ? e.message : String(e) }));
    }
  }
}

/** Untuk tes: ringkasan tanpa sambungan. */
export const summarizePlan = summarize;
