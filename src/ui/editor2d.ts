// Editor denah 2D (SVG): gambar tembok, pilih/seret, pasang bukaan, garis ukuran, zoom/pan/pinch.
import type { Furniture, FurnitureType, OpeningType, Plan, Selection, WallKind } from '../model/types';
import { newId } from '../model/ids';
import type { Store } from '../model/store';
import { fmtArea, fmtCm, OPENING_TYPES } from '../model/plan';
import { V, add, dist, dot, left, lerp, norm, roundV, scale, sub } from '../geometry/vec';
import { centroid, offsetPolygon, polygonArea } from '../geometry/polygon';
import { roomInnerPolygon, roomCenterPolygon, roomSides, edgeWallMap, edgeKey } from '../geometry/rooms';
import { OpeningGroupItem, WallLayout, openingGroup, pasteOpenings, placeOpeningAt, recessOf, wallLayout, updateOpening } from '../geometry/openings';
import {
  addWallBetween,
  endCompass,
  getOpening,
  getWall,
  moveNode,
  openingStartFromA,
  setOpeningStartFromA,
  wallEnds,
  wallLength,
  weld,
} from '../geometry/walls';
import { innerEdgeLength } from '../geometry/rooms';
import { setWallLength } from '../geometry/edit';
import { MagnetLine, WallMoveTarget, moveWall, nodeDragTarget, nodeMagnetLines, wallMoveTarget } from '../geometry/drag';
import { SnapResult, snapAngleDir, snapPoint } from '../geometry/snap';
import { esc, promptNumber, toast } from './dialogs';
import { FURNITURE } from '../model/furniture';
import { furnitureBase, furnitureCorners, getFurniture, makeFurniture, snapFurnitureToWalls } from '../geometry/furniture';
import { furnitureSymbol } from './furniture2d';
import { gradePct, roadGeom } from '../geometry/road';
import { activeIndex, storeyPlan } from '../model/storeys';
import { type StairVoid, stairVoid, stairVoids } from '../geometry/stairs';
import { measure2d, measureShape } from '../geometry/measure';
import { type GroupDelta, type GroupStart, applyGroupMove, clampGroupMove, groupStart } from '../geometry/group';
import { L, tr } from '../i18n/i18n';

export type Tool = 'select' | 'wall' | 'opening' | 'walk' | 'furniture' | 'paste';

/** Isi salinan: kelompok bukaan (dengan posisi relatif) atau perabot. Disimpan juga di localStorage (lintas proyek). */
export type Clip =
  | { kind: 'openings'; label: string; ops: OpeningGroupItem[] }
  | { kind: 'furniture'; label: string; items: Furniture[] };

const CLIP_KEY = 'denah3d.clipboard';
function loadClip(): Clip | null {
  try {
    const c = JSON.parse(localStorage.getItem(CLIP_KEY) ?? 'null');
    return c && (c.kind === 'openings' || c.kind === 'furniture') ? (c as Clip) : null;
  } catch {
    return null;
  }
}

type Gesture =
  | { type: 'pan'; sx: number; sy: number; ox: number; oy: number; panned: boolean; right?: boolean }
  | { type: 'pinch'; d0: number; s0: number; world: V }
  | {
      type: 'node';
      id: string;
      sx: number;
      sy: number;
      moved: boolean;
      /** Selisih posisi titik − titik pegangan (cm). */
      grab: V;
      lines: MagnetLine[];
      /** Garis magnet yang sedang menahan (indeks di lines). */
      lock: number | null;
    }
  | { type: 'opening'; id: string; sx: number; sy: number; grab: number; moved: boolean }
  | { type: 'furniture'; id: string; sx: number; sy: number; grab: V; moved: boolean }
  | {
      /** Geser beberapa objek terpilih sekaligus. `axis`: arah tembok bila yang dipegang bukaan (geser sepanjang tembok). */
      type: 'group';
      /** Objek yang dipegang: ketuk tanpa menggeser = pilih objek ini saja. */
      pick: { kind: 'opening' | 'furniture'; id: string };
      sx: number;
      sy: number;
      from: V;
      axis: V | null;
      start: GroupStart;
      last: GroupDelta;
      moved: boolean;
    }
  | {
      type: 'wallmove';
      wallId: string;
      sx: number;
      sy: number;
      start: V;
      base: string;
      moved: boolean;
      axis: boolean;
      target: WallMoveTarget | null;
    };

const pts = (ps: { x: number; y: number }[]) => ps.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');

export class Editor2D {
  readonly svg: SVGSVGElement;
  private status: HTMLElement;
  s = 0.5;
  ox = 40;
  oy = 400;
  tool: Tool = 'select';
  angleMode = 90;
  thickness = 10;
  /** Salinan untuk ditempel (Ctrl+C / Ctrl+V, tombol Salin di panel). */
  clip: Clip | null = loadClip();
  /** Jenis tembok baru saat menggambar. */
  wallKind: WallKind = 'wall';
  openingType: OpeningType = 'pintu';
  /** Ukuran bukaan baru (cm) untuk alat Bukaan; kosong = ukuran bawaan jenisnya. */
  openingSize: { width?: number; height?: number } = {};
  furnitureType: FurnitureType = 'kasur';
  /** Perabot otomatis menempel ke tembok saat dipasang/diseret. */
  furnitureSnap = true;
  lengthBuffer = '';
  draw: { last: V; start: V; count: number } | null = null;
  cursor: V | null = null;
  snapped: SnapResult | null = null;
  walkPreview: V[] | null = null;
  walkStart: V | null = null;
  onWalkPick: ((p: V) => void) | null = null;
  onStateChange: (() => void) | null = null;
  /** Diminta keluar dari alat gambar (selesai menggambar tembok) — main kembali ke alat Pilih. */
  onExitTool: (() => void) | null = null;
  spaceDown = false;
  private pointers = new Map<number, V>();
  private gesture: Gesture | null = null;
  private down: { x: number; y: number; kind: string; id: string; wall: string; room: string } | null = null;
  private raf = 0;
  private fitted = false;
  /** Objek di bawah kursor (untuk ukur jarak dengan Alt). */
  private hover: Selection = null;
  /** Tombol Alt sedang ditahan: tampilkan jarak pilihan → objek di bawah kursor. */
  private altDown = false;

  constructor(root: HTMLElement, private store: Store) {
    root.innerHTML = `
      <svg class="plan2d" xmlns="http://www.w3.org/2000/svg" aria-label="Denah 2D"></svg>
      <div class="compass" aria-hidden="true">
        <svg viewBox="-30 -30 60 60" width="56" height="56">
          <circle r="27" class="c-bg"/>
          <path d="M0,-22 L6,0 L0,-4 L-6,0 Z" class="c-n"/>
          <path d="M0,22 L6,0 L0,4 L-6,0 Z" class="c-s"/>
          <text y="-12" class="c-t">${L('U', 'N')}</text><text y="20" class="c-t">S</text>
          <text x="-17" y="4" class="c-t">${L('B', 'W')}</text><text x="17" y="4" class="c-t">${L('T', 'E')}</text>
        </svg>
      </div>
      <button type="button" class="fit2d" title="Paskan tampilan" aria-label="Paskan tampilan">⤢</button>
      <div class="status2d"></div>`;
    this.svg = root.querySelector('svg.plan2d')!;
    root.querySelector('.fit2d')!.addEventListener('click', () => this.fit());
    this.status = root.querySelector('.status2d')!;
    store.subscribe(() => this.requestRender());
    let lastW = 0;
    let lastH = 0;
    new ResizeObserver(() => {
      const W = this.svg.clientWidth;
      const H = this.svg.clientHeight;
      if (!W || !H) return;
      if (!this.fitted) {
        this.fit();
        this.fitted = true;
      } else if (lastW && lastH) {
        // Pertahankan titik tengah denah saat ukuran panel berubah.
        this.ox += (W - lastW) / 2;
        this.oy += (H - lastH) / 2;
      }
      lastW = W;
      lastH = H;
      this.requestRender();
    }).observe(root);
    this.svg.addEventListener('pointerdown', (e) => this.onDown(e));
    this.svg.addEventListener('pointermove', (e) => this.onMove(e));
    this.svg.addEventListener('pointerup', (e) => this.onUp(e));
    this.svg.addEventListener('pointercancel', (e) => this.onUp(e, true));
    this.svg.addEventListener('pointerleave', () => {
      if (!this.gesture) {
        this.cursor = null;
        this.requestRender();
      }
    });
    this.svg.addEventListener('wheel', (e) => this.onWheel(e), { passive: false });
    this.svg.addEventListener('dblclick', (e) => {
      if (this.tool === 'wall') {
        e.preventDefault();
        this.finishDraw();
      }
    });
    this.svg.addEventListener('contextmenu', (e) => e.preventDefault());
    const alt = (on: boolean) => (e: KeyboardEvent) => {
      if (e.key !== 'Alt') return;
      // Jangan biarkan Alt memindah fokus ke menu peramban.
      if (on && this.store.selection) e.preventDefault();
      if (this.altDown === on) return;
      this.altDown = on;
      this.requestRender();
    };
    window.addEventListener('keydown', alt(true));
    window.addEventListener('keyup', alt(false));
    window.addEventListener('blur', () => {
      if (!this.altDown) return;
      this.altDown = false;
      this.requestRender();
    });
  }

  /** Shift+klik: tambah/lepas objek dari pilihan bersama. */
  toggleSelect(sel: { kind: 'opening' | 'furniture'; id: string }) {
    const multi = this.store.toggle(sel);
    const n = this.store.picked.length;
    if (!multi) toast('Pilih banyak hanya untuk pintu/jendela/bukaan dan perabot.', 'warn');
    else if (n === 2) toast(`${n} objek dipilih. Seret salah satunya untuk menggeser bersama · Shift+klik lagi untuk melepas.`, 'ok');
  }

  /** Objek yang diwakili elemen SVG (titik ujung tembok = titik, label ukuran = tembok). */
  private selOfTarget(t: EventTarget | null): Selection {
    const el = (t as Element | null)?.closest?.('[data-kind]');
    if (!el) return null;
    const kind = el.getAttribute('data-kind');
    const id = el.getAttribute('data-id') ?? '';
    if (kind === 'wall' || kind === 'room' || kind === 'opening' || kind === 'furniture' || kind === 'node') return { kind, id };
    if (kind === 'wallend') return { kind: 'node', id };
    if (kind === 'dim') return { kind: 'wall', id: el.getAttribute('data-wall') ?? id };
    return null;
  }

  // ------------------------------------------------------------ koordinat

  toScreen(p: V): V {
    return { x: p.x * this.s + this.ox, y: this.oy - p.y * this.s };
  }
  toWorld(x: number, y: number): V {
    return { x: (x - this.ox) / this.s, y: (this.oy - y) / this.s };
  }
  private eventPos(e: { clientX: number; clientY: number }): V {
    const r = this.svg.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  fit() {
    const plan = this.store.plan;
    const xs: number[] = [];
    const ys: number[] = [];
    // Fokus ke rumah bila sudah ada tembok; kalau belum, tampilkan seluruh kavling.
    for (const n of plan.nodes) {
      xs.push(n.x);
      ys.push(n.y);
    }
    for (const f of plan.furniture) {
      for (const c of furnitureCorners(f)) {
        xs.push(c.x);
        ys.push(c.y);
      }
    }
    if (xs.length < 2) {
      xs.length = 0;
      ys.length = 0;
      for (const [x, y] of plan.lot.polygon) {
        xs.push(x);
        ys.push(y);
      }
    }
    // Jalan ditampilkan: ikutkan kavling/batas dan lebar jalan di depan sisinya (tanpa perpanjangan).
    const rg = plan.road ? roadGeom(plan) : null;
    if (rg && plan.road) {
      const o = plan.road.gap + plan.road.width;
      for (const p of [rg.a, rg.b, add(rg.a, scale(rg.n, o)), add(rg.b, scale(rg.n, o))]) {
        xs.push(p.x);
        ys.push(p.y);
      }
      for (const [x, y] of plan.lot.polygon) {
        xs.push(x);
        ys.push(y);
      }
    }
    if (!xs.length) {
      xs.push(0, 1000);
      ys.push(0, 800);
    }
    const W = this.svg.clientWidth || 800;
    const H = this.svg.clientHeight || 600;
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);
    const pad = 40;
    this.s = Math.max(0.02, Math.min((W - pad * 2) / Math.max(1, maxX - minX), (H - pad * 2) / Math.max(1, maxY - minY)));
    this.ox = (W - (maxX - minX) * this.s) / 2 - minX * this.s;
    this.oy = (H + (maxY - minY) * this.s) / 2 + minY * this.s;
    this.requestRender();
  }

  zoomAt(sx: number, sy: number, factor: number) {
    const w = this.toWorld(sx, sy);
    this.s = Math.max(0.02, Math.min(20, this.s * factor));
    this.ox = sx - w.x * this.s;
    this.oy = sy + w.y * this.s;
    this.requestRender();
  }

  // ------------------------------------------------------------ alat

  setTool(t: Tool) {
    if (this.tool === 'wall' && t !== 'wall') this.finishDraw();
    this.tool = t;
    this.snapped = null;
    this.onStateChange?.();
    this.requestRender();
  }

  /** Selesai menggambar tembok: putus rantai lalu kembali ke alat Pilih. */
  doneDrawing() {
    this.finishDraw();
    if (this.onExitTool) this.onExitTool();
    else this.setTool('select');
  }

  finishDraw() {
    this.draw = null;
    this.lengthBuffer = '';
    this.onStateChange?.();
    this.requestRender();
  }

  private addPoint(p: V) {
    if (!this.draw) {
      this.draw = { last: roundV(p), start: roundV(p), count: 0 };
      this.onStateChange?.();
      this.requestRender();
      return;
    }
    if (dist(p, this.draw.last) < 0.5) return;
    this.addSegmentTo(p);
  }

  private addSegmentTo(p: V) {
    if (!this.draw) return;
    const a = this.draw.last;
    const b = roundV(p);
    const rooms0 = this.store.plan.rooms.length;
    const err = this.store.commit((plan) => {
      addWallBetween(plan, a, b, { thickness: this.thickness, kind: this.wallKind });
    });
    if (err) {
      toast(err, 'error');
      return;
    }
    this.draw.last = b;
    this.draw.count += 1;
    this.lengthBuffer = '';
    const closed = this.draw.count >= 2 && dist(b, this.draw.start) < 1;
    if (closed || this.store.plan.rooms.length > rooms0) {
      // Rantai tertutup / ruangan baru terbentuk: kembali ke Pilih supaya kursor tidak lanjut menggambar.
      this.doneDrawing();
      toast('Ruangan terbentuk — kembali ke Pilih. Tekan T untuk menggambar tembok lagi.', 'ok');
    } else this.onStateChange?.();
    this.requestRender();
  }

  /** Tambah segmen dengan panjang tertentu. dir = arah; bila kosong, ikuti kursor. */
  addSegmentLength(length: number, dir?: V) {
    if (!this.draw) {
      toast('Ketuk titik awal tembok di denah dulu.', 'warn');
      return;
    }
    if (!(length > 0)) {
      toast('Isi panjang tembok (cm).', 'warn');
      return;
    }
    let d = dir;
    if (!d && this.cursor) d = snapAngleDir(this.draw.last, this.cursor, this.angleMode);
    if (!d || (d.x === 0 && d.y === 0)) {
      toast('Arahkan kursor atau pakai tombol arah.', 'warn');
      return;
    }
    this.addSegmentTo(add(this.draw.last, scale(norm(d), length)));
  }

  /** Keyboard (dipanggil dari main). Kembalikan true bila ditangani. */
  handleKey(e: KeyboardEvent): boolean {
    if (this.tool === 'wall' && this.draw) {
      if (/^[0-9]$/.test(e.key) || e.key === '.' || e.key === ',') {
        this.lengthBuffer += e.key === ',' ? '.' : e.key;
        this.onStateChange?.();
        this.requestRender();
        return true;
      }
      if (e.key === 'Backspace' && this.lengthBuffer) {
        this.lengthBuffer = this.lengthBuffer.slice(0, -1);
        this.onStateChange?.();
        this.requestRender();
        return true;
      }
      if (e.key === 'Enter') {
        const v = parseFloat(this.lengthBuffer);
        if (this.lengthBuffer && Number.isFinite(v)) this.addSegmentLength(v);
        else this.finishDraw();
        return true;
      }
      if (e.key === 'Escape') {
        this.doneDrawing();
        return true;
      }
    }
    return false;
  }

  // ------------------------------------------------------------ dialog ukuran

  async editWallLength(wallId: string, roomId: string | null) {
    const plan = this.store.plan;
    const w = getWall(plan, wallId);
    if (!w) return;
    const room = roomId ? plan.rooms.find((r) => r.id === roomId) : null;
    const cur = (roomId ? innerEdgeLength(plan, wallId, roomId) : null) ?? wallLength(plan, w);
    const labA = endCompass(plan, w, 'A');
    const labB = endCompass(plan, w, 'B');
    const res = await promptNumber({
      title: room ? `Sisi dalam — ${room.name}` : 'Panjang tembok (garis as)',
      label: room ? 'Panjang plester ke plester' : 'Panjang',
      value: cur,
      unit: 'cm',
      choices: [
        { label: `Tahan ujung ${labA}`, value: w.nodeA },
        { label: `Tahan ujung ${labB}`, value: w.nodeB },
      ],
      hint: 'Ujung yang ditahan diam. Tembok yang tersambung di ujung lain ikut bergeser sejajar.',
    });
    if (!res) return;
    const err = this.store.commit((p) => setWallLength(p, wallId, res.value, res.choice!, roomId));
    if (err) toast(err, 'error');
  }

  /**
   * Ubah panjang satu sisi ruangan. Sisi gabungan (beberapa tembok segaris): yang diketik panjang total,
   * dan potongan di ujung yang tidak ditahan yang memanjang/memendek.
   */
  async editSideLength(wallId: string, roomId: string) {
    const plan = this.store.plan;
    const room = plan.rooms.find((r) => r.id === roomId);
    const side = room ? roomSides(plan, room).find((s) => s.wallIds.includes(wallId)) : null;
    if (!room || !side || side.edges.length < 2) return this.editWallLength(wallId, roomId);
    const first = side.edges[0];
    const last = side.edges[side.edges.length - 1];
    if (!first.wallId || !last.wallId) return this.editWallLength(wallId, roomId);
    const d = sub(side.innerB, side.innerA);
    const [labA, labB] = Math.abs(d.x) >= Math.abs(d.y) ? (d.x > 0 ? ['barat', 'timur'] : ['timur', 'barat']) : d.y > 0 ? ['selatan', 'utara'] : ['utara', 'selatan'];
    const res = await promptNumber({
      title: `Sisi dalam — ${room.name}`,
      label: `Panjang plester ke plester (${side.edges.length} tembok segaris)`,
      value: Math.round(side.length * 100) / 100,
      unit: 'cm',
      choices: [
        { label: `Tahan ujung ${labA}`, value: 'A' },
        { label: `Tahan ujung ${labB}`, value: 'B' },
      ],
      hint: 'Ujung yang ditahan diam; potongan tembok di ujung seberang yang berubah panjang. Tembok yang tersambung di ujung itu ikut bergeser sejajar.',
    });
    if (!res) return;
    const delta = res.value - side.length;
    const e = res.choice === 'A' ? last : first;
    const target = e.length + delta;
    if (!(target >= 1)) {
      toast(`Terlalu pendek: potongan ujung ${res.choice === 'A' ? labB : labA} hanya ${fmtCm(e.length)} cm. Pisahkan sisi di panel ruangan untuk mengatur per tembok.`, 'error');
      return;
    }
    const fixed = res.choice === 'A' ? e.a : e.b;
    const err = this.store.commit((p) => setWallLength(p, e.wallId!, target, fixed, roomId));
    if (err) toast(err, 'error');
  }

  /**
   * Posisi & rotasi perabot untuk titik tengah p: menempel tembok bila dekat / menembus, bila tidak dibulatkan 1 cm.
   * orient = perabot baru: diputar membelakangi tembok terdekat.
   */
  placeFurniture(f: Plan['furniture'][number], p: V, orient = false): { x: number; y: number; rotation: number } {
    if (this.furnitureSnap) {
      const sn = snapFurnitureToWalls(this.store.plan, f, p, Math.max(4, Math.min(40, 16 / this.s)), orient);
      if (sn.wallIds.length) return { x: sn.p.x, y: sn.p.y, rotation: sn.rotation };
    }
    return { x: Math.round(p.x), y: Math.round(p.y), rotation: f.rotation };
  }

  /** Salin pilihan (bukaan beserta yang bertumpuk dengannya, atau perabot). Kembalikan salinannya, atau null. */
  copySelection(): Clip | null {
    const plan = this.store.plan;
    const sel = this.store.selection;
    let c: Clip | null = null;
    if (sel?.kind === 'opening') {
      const op = getOpening(plan, sel.id);
      if (op) {
        const ops = openingGroup(plan, op);
        c = { kind: 'openings', label: ops.map((g) => OPENING_TYPES[g.op.type].label).join(' + '), ops };
      }
    } else if (sel?.kind === 'furniture') {
      const f = getFurniture(plan, sel.id);
      if (f) c = { kind: 'furniture', label: f.name, items: [JSON.parse(JSON.stringify(f))] };
    }
    if (!c) return null;
    this.clip = c;
    try {
      localStorage.setItem(CLIP_KEY, JSON.stringify(c));
    } catch {
      /* simpanan penuh/terblokir: salinan tetap ada selama sesi */
    }
    return c;
  }

  /**
   * Tempel salinan: bukaan di tembok wallId (berpusat di proyeksi p), perabot di titik p.
   * Dipakai dari ketukan 2D maupun klik 3D. Mode tempel tetap aktif supaya bisa berkali-kali.
   */
  pasteAt(wallId: string | null, p: V) {
    const c = this.clip;
    if (!c) return;
    if (c.kind === 'openings') {
      if (!wallId) {
        toast('Ketuk tepat di tembok untuk menempel bukaan.', 'warn');
        return;
      }
      let ids: string[] = [];
      const err = this.store.commit((pl) => {
        const r = pasteOpenings(pl, wallId, p, c.ops);
        if (r.error) return r.error;
        ids = r.ids!;
        this.refitFurniture(pl);
      });
      if (err) toast(err, 'error');
      else {
        this.store.select({ kind: 'opening', id: ids[0] });
        toast(`Ditempel: ${c.label}. Ketuk tembok lain untuk menempel lagi, Esc untuk selesai.`, 'ok');
      }
      return;
    }
    const src = c.items[0];
    const f: Furniture = { ...(JSON.parse(JSON.stringify(src)) as Furniture), id: newId('f') };
    Object.assign(f, this.placeFurniture(f, p));
    const err = this.store.commit((pl) => void pl.furniture.push(f));
    if (err) toast(err, 'error');
    else {
      this.store.select({ kind: 'furniture', id: f.id });
      toast(`Ditempel: ${c.label}. Ketuk lagi untuk menempel lagi, Esc untuk selesai.`, 'ok');
    }
  }

  /** Setelah tonjolan tembok berubah: dorong keluar semua perabot yang tertembus (bila nempel tembok aktif). */
  refitFurniture(plan: Plan) {
    for (const f of plan.furniture) this.fitFurniture(plan, f.id);
  }

  /** Setelah ukuran/rotasi berubah: dorong keluar dari tembok yang tertembus (bila nempel tembok aktif). */
  fitFurniture(plan: Plan, id: string) {
    if (!this.furnitureSnap) return;
    const f = getFurniture(plan, id);
    if (!f) return;
    const sn = snapFurnitureToWalls(plan, f, f, 0);
    if (sn.wallIds.length) Object.assign(f, { x: sn.p.x, y: sn.p.y, rotation: sn.rotation });
  }

  // ------------------------------------------------------------ pointer

  private snapOpts(extra?: Partial<Parameters<typeof snapPoint>[2]>) {
    return { radius: 14 / this.s, angleMode: this.angleMode, ...extra };
  }

  /** Titik tambahan untuk mode ukur: sudut dalam dan sudut luar (seberang tembok) setiap ruangan. */
  private walkSnapPoints(): V[] {
    const plan = this.store.plan;
    const out: V[] = [];
    const map = edgeWallMap(plan);
    for (const r of plan.rooms) {
      const inner = roomInnerPolygon(plan, r, map);
      out.push(...inner);
      const center = roomCenterPolygon(plan, r);
      if (center.length >= 3 && center.length === r.nodeIds.length) {
        const n = r.nodeIds.length;
        const d = r.nodeIds.map((id, i) => {
          const w = map.get(edgeKey(id, r.nodeIds[(i + 1) % n]));
          return w && w.kind !== 'separator' ? -w.thickness / 2 : 0;
        });
        out.push(...offsetPolygon(center, d));
      }
    }
    return out;
  }

  /** SVG void tangga: garis putus-putus + silang per potongan. filled = lantai atas (lubang menutupi lantai). */
  private voidSvg(v: StairVoid, filled: boolean): string[] {
    const out = [`<polygon class="stair-void${filled ? '' : ' outline'}" points="${pts(v.outline.map((p) => this.toScreen(p)))}"/>`];
    for (const pc of v.pieces) {
      const q = pc.map((p) => this.toScreen(p));
      out.push(`<path class="stair-void-x" d="M${q[0].x},${q[0].y}L${q[2].x},${q[2].y}M${q[1].x},${q[1].y}L${q[3].x},${q[3].y}"/>`);
    }
    const c = this.toScreen(centroid(v.outline));
    out.push(`<text class="stair-void-t" x="${c.x}" y="${c.y - 4}">VOID</text>`);
    return out;
  }

  /** Isi lantai tepat di bawah lantai aktif (null bila lantai aktif paling bawah). */
  private belowStorey(): Plan | null {
    const plan = this.store.plan;
    const i = activeIndex(plan);
    return i > 0 ? storeyPlan(plan, i - 1) : null;
  }

  private updateSnap(sp: V) {
    const raw = this.toWorld(sp.x, sp.y);
    this.cursor = raw;
    const plan = this.store.plan;
    if (this.tool === 'wall') {
      // Di lantai atas, ujung tembok lantai bawah ikut jadi titik tempel.
      const below = this.belowStorey();
      this.snapped = snapPoint(plan, raw, this.snapOpts({ from: this.draw?.last ?? null, extraPoints: below ? below.nodes : undefined }));
    } else if (this.tool === 'walk') {
      this.snapped = snapPoint(plan, raw, this.snapOpts({ angleMode: 0, extraPoints: this.walkSnapPoints(), grid: 1 }));
    } else {
      this.snapped = null;
    }
  }

  private onDown(e: PointerEvent) {
    this.svg.setPointerCapture(e.pointerId);
    const p = this.eventPos(e);
    this.pointers.set(e.pointerId, p);
    if (this.pointers.size === 2) {
      const [a, b] = [...this.pointers.values()];
      const gt = this.gesture?.type;
      if (gt === 'node' || gt === 'opening' || gt === 'furniture' || gt === 'wallmove' || gt === 'group') this.store.cancelTransient();
      const mid = lerp(a, b, 0.5);
      this.gesture = { type: 'pinch', d0: Math.max(10, dist(a, b)), s0: this.s, world: this.toWorld(mid.x, mid.y) };
      this.down = null;
      return;
    }
    if (this.pointers.size > 2) return;
    const t = (e.target as Element).closest('[data-kind]');
    const kind = t?.getAttribute('data-kind') ?? '';
    const id = t?.getAttribute('data-id') ?? '';
    this.down = { x: p.x, y: p.y, kind, id, wall: t?.getAttribute('data-wall') ?? '', room: t?.getAttribute('data-room') ?? '' };
    if (e.button === 1 || e.button === 2 || this.spaceDown) {
      this.gesture = { type: 'pan', sx: p.x, sy: p.y, ox: this.ox, oy: this.oy, panned: true, right: e.button === 2 };
      return;
    }
    // Shift+ketuk bukaan/perabot: tambah/lepas dari pilihan (tanpa menyeret).
    if (this.tool === 'select' && e.shiftKey && (kind === 'opening' || kind === 'furniture')) {
      this.toggleSelect({ kind, id });
      this.gesture = null;
      this.down = null;
      return;
    }
    // Pegang salah satu dari beberapa objek terpilih: geser semuanya.
    if (this.tool === 'select' && (kind === 'opening' || kind === 'furniture') && this.store.extra.length && this.store.isSelected({ kind, id })) {
      const plan = this.store.plan;
      let axis: V | null = null;
      if (kind === 'opening') {
        const op = getOpening(plan, id);
        const w = op && getWall(plan, op.wallId);
        if (w) {
          const [a, b] = wallEnds(plan, w);
          axis = norm(sub(b, a));
        }
      }
      this.store.beginTransient();
      const start = groupStart(plan, this.store.picked);
      this.gesture = { type: 'group', pick: { kind, id }, sx: p.x, sy: p.y, from: this.toWorld(p.x, p.y), axis, start, last: { d: { x: 0, y: 0 }, dz: 0 }, moved: false };
      return;
    }
    // Titik (atau bulatan ujung tembok terpilih): seret bebas x/y dengan magnet lurus.
    if (this.tool === 'select' && (kind === 'node' || kind === 'wallend')) {
      const plan = this.store.plan;
      const n = plan.nodes.find((q) => q.id === id);
      if (n) {
        if (kind === 'node') this.store.select({ kind: 'node', id });
        this.store.beginTransient();
        const grab = sub(n, this.toWorld(p.x, p.y));
        this.gesture = { type: 'node', id, sx: p.x, sy: p.y, moved: false, grab, lines: nodeMagnetLines(plan, id), lock: null };
        return;
      }
    }
    // Badan tembok yang sudah terpilih: geser sejajar (Shift = hanya tegak lurus tembok).
    if (this.tool === 'select' && kind === 'wall') {
      const sel = this.store.selection;
      if (getWall(this.store.plan, id) && sel?.kind === 'wall' && sel.id === id) {
        this.store.beginTransient();
        const base = JSON.stringify(this.store.plan.nodes);
        const start = this.toWorld(p.x, p.y);
        this.gesture = { type: 'wallmove', wallId: id, sx: p.x, sy: p.y, start, base, moved: false, axis: e.shiftKey, target: null };
        return;
      }
    }
    if (this.tool === 'select' && kind === 'furniture') {
      const f = getFurniture(this.store.plan, id);
      if (f) {
        this.store.select({ kind: 'furniture', id });
        const w = this.toWorld(p.x, p.y);
        this.store.beginTransient();
        this.gesture = { type: 'furniture', id, sx: p.x, sy: p.y, grab: { x: w.x - f.x, y: w.y - f.y }, moved: false };
        return;
      }
    }
    if (this.tool === 'select' && kind === 'opening') {
      const plan = this.store.plan;
      const op = getOpening(plan, id);
      if (op) {
        this.store.select({ kind: 'opening', id });
        const w = getWall(plan, op.wallId)!;
        const [a, b] = wallEnds(plan, w);
        const u = dot(sub(this.toWorld(p.x, p.y), a), norm(sub(b, a)));
        this.store.beginTransient();
        this.gesture = { type: 'opening', id, sx: p.x, sy: p.y, grab: u - openingStartFromA(plan, op), moved: false };
        return;
      }
    }
    this.gesture = { type: 'pan', sx: p.x, sy: p.y, ox: this.ox, oy: this.oy, panned: false };
  }

  private onMove(e: PointerEvent) {
    const p = this.eventPos(e);
    if (this.pointers.has(e.pointerId)) this.pointers.set(e.pointerId, p);
    const g = this.gesture;
    if (g?.type === 'pinch') {
      if (this.pointers.size < 2) return;
      const [a, b] = [...this.pointers.values()];
      const mid = lerp(a, b, 0.5);
      this.s = Math.max(0.02, Math.min(20, (g.s0 * dist(a, b)) / g.d0));
      this.ox = mid.x - g.world.x * this.s;
      this.oy = mid.y + g.world.y * this.s;
      this.requestRender();
      return;
    }
    this.updateSnap(p);
    if (!e.buttons) {
      const h = this.tool === 'select' ? this.selOfTarget(e.target) : null;
      const alt = e.altKey;
      if (JSON.stringify(h) !== JSON.stringify(this.hover) || alt !== this.altDown) {
        this.hover = h;
        this.altDown = alt;
        this.requestRender();
      }
    }
    if (g?.type === 'group') {
      if (!g.moved && Math.hypot(p.x - g.sx, p.y - g.sy) < 4) return;
      g.moved = true;
      let d = sub(this.toWorld(p.x, p.y), g.from);
      if (g.axis) d = scale(g.axis, dot(d, g.axis));
      const m = clampGroupMove(this.store.plan, g.start, g.last, { d, dz: 0 });
      g.last = m;
      this.store.updateTransient((pl) => void applyGroupMove(pl, g.start, m));
      return;
    }
    if (g?.type === 'pan') {
      const dx = p.x - g.sx;
      const dy = p.y - g.sy;
      if (!g.panned && Math.hypot(dx, dy) > 6) g.panned = true;
      if (g.panned) {
        this.ox = g.ox + dx;
        this.oy = g.oy + dy;
      }
    } else if (g?.type === 'node') {
      if (!g.moved && Math.hypot(p.x - g.sx, p.y - g.sy) < 4) return;
      g.moved = true;
      const raw = add(this.toWorld(p.x, p.y), g.grab);
      const t = nodeDragTarget(this.store.plan, g.id, g.lines, raw, g.lock, {
        radius: 14 / this.s,
        enter: 12 / this.s,
        leave: 44 / this.s,
        hard: e.shiftKey,
      });
      g.lock = t.lock;
      this.snapped = { p: t.p, kind: t.kind };
      this.store.updateTransient((pl) => moveNode(pl, g.id, t.p));
      this.renderStatus();
      return;
    } else if (g?.type === 'wallmove') {
      if (!g.moved && Math.hypot(p.x - g.sx, p.y - g.sy) < 4) return;
      g.moved = true;
      g.axis = e.shiftKey;
      const drag = sub(this.toWorld(p.x, p.y), g.start);
      this.store.updateTransient((pl) => {
        pl.nodes = JSON.parse(g.base);
        const t = wallMoveTarget(pl, g.wallId, drag, g.axis, 14 / this.s);
        g.target = t;
        moveWall(pl, g.wallId, t.delta);
      });
      this.snapped = null;
      this.renderStatus();
      return;
    } else if (g?.type === 'furniture') {
      if (!g.moved && Math.hypot(p.x - g.sx, p.y - g.sy) < 4) return;
      g.moved = true;
      const f = getFurniture(this.store.plan, g.id);
      if (f) {
        const w = this.toWorld(p.x, p.y);
        const target = this.placeFurniture(f, { x: w.x - g.grab.x, y: w.y - g.grab.y });
        this.store.updateTransient(() => Object.assign(f, target));
      }
      return;
    } else if (g?.type === 'opening') {
      if (!g.moved && Math.hypot(p.x - g.sx, p.y - g.sy) < 4) return;
      g.moved = true;
      const plan = this.store.plan;
      const op = getOpening(plan, g.id);
      if (op) {
        const w = getWall(plan, op.wallId)!;
        const [a, b] = wallEnds(plan, w);
        const u = dot(sub(this.toWorld(p.x, p.y), a), norm(sub(b, a)));
        const s = Math.round(u - g.grab);
        const tmp = JSON.parse(JSON.stringify(op));
        setOpeningStartFromA(plan, tmp, s);
        const err = updateOpening(JSON.parse(JSON.stringify(plan)), op.id, { offset: tmp.offset });
        if (!err) this.store.updateTransient(() => Object.assign(op, { offset: tmp.offset }));
      }
      return;
    }
    this.renderStatus();
    this.requestRender();
  }

  private onUp(e: PointerEvent, cancel = false) {
    this.pointers.delete(e.pointerId);
    const g = this.gesture;
    if (g?.type === 'pinch') {
      if (this.pointers.size < 2) this.gesture = null;
      return;
    }
    this.gesture = null;
    if (!g) return;
    if (g.type === 'group') {
      if (g.moved && !cancel) this.store.endTransient((pl) => this.refitFurniture(pl));
      else {
        this.store.cancelTransient();
        if (!cancel) this.store.select(g.pick);
      }
      return;
    }
    if (g.type === 'node' || g.type === 'opening' || g.type === 'furniture' || g.type === 'wallmove') {
      const welds = g.type === 'node' || g.type === 'wallmove';
      const after = welds ? (pl: Plan) => weld(pl, 1) : g.type === 'opening' ? (pl: Plan) => this.refitFurniture(pl) : undefined;
      if (g.moved && !cancel) this.store.endTransient(after);
      else this.store.cancelTransient();
      this.snapped = null;
      return;
    }
    // Klik kanan tanpa menggeser saat menggambar tembok = selesai.
    if (g.type === 'pan' && g.right && !cancel && this.tool === 'wall') {
      const p = this.eventPos(e);
      if (Math.hypot(p.x - g.sx, p.y - g.sy) < 6) this.doneDrawing();
    }
    if (g.type === 'pan' && !g.panned && !cancel && this.down) {
      const p = this.eventPos(e);
      this.tap(this.down, p);
    }
    this.down = null;
  }

  private onWheel(e: WheelEvent) {
    e.preventDefault();
    const p = this.eventPos(e);
    if (e.ctrlKey || Math.abs(e.deltaY) >= Math.abs(e.deltaX)) this.zoomAt(p.x, p.y, Math.exp(-e.deltaY * 0.0015));
    else {
      this.ox -= e.deltaX;
      this.requestRender();
    }
  }

  private tap(info: NonNullable<Editor2D['down']>, sp: V) {
    const plan = this.store.plan;
    this.updateSnap(sp);
    const world = this.toWorld(sp.x, sp.y);
    switch (this.tool) {
      case 'select':
        if (info.kind === 'dim') {
          void (info.room ? this.editSideLength(info.wall, info.room) : this.editWallLength(info.wall, null));
        } else if (info.kind === 'wall' || info.kind === 'room' || info.kind === 'opening' || info.kind === 'node') {
          this.store.select({ kind: info.kind, id: info.id });
        } else {
          this.store.select(null);
        }
        break;
      case 'wall':
        this.addPoint(this.snapped?.p ?? world);
        break;
      case 'opening': {
        let wallId = '';
        if (info.kind === 'wall') wallId = info.id;
        else if (info.kind === 'dim') wallId = info.wall;
        else if (info.kind === 'opening') wallId = getOpening(plan, info.id)?.wallId ?? '';
        if (!wallId) {
          toast('Ketuk tepat di tembok untuk memasang bukaan.', 'warn');
          return;
        }
        let newId = '';
        const err = this.store.commit((pl) => {
          const r = placeOpeningAt(pl, wallId, world, this.openingType, this.openingSize);
          if (r.error) return r.error;
          newId = r.op!.id;
        });
        if (err) toast(err, 'error');
        else {
          this.store.select({ kind: 'opening', id: newId });
          toast(`${OPENING_TYPES[this.openingType].label} dipasang. Atur ukurannya di panel.`, 'ok');
        }
        break;
      }
      case 'furniture': {
        const f = makeFurniture(this.furnitureType, world);
        Object.assign(f, this.placeFurniture(f, world, true));
        // Tangga dengan lantai di atasnya: tinggi naik = lantai ke lantai atas.
        const up = plan.storeys[activeIndex(plan) + 1];
        if (f.type === 'tangga' && up) {
          const rise = Math.round(up.elevation - plan.storeys[activeIndex(plan)].elevation - furnitureBase(plan, f));
          if (rise >= 100) f.height = rise;
        }
        const err = this.store.commit((pl) => void pl.furniture.push(f));
        if (err) toast(err, 'error');
        else {
          this.store.select({ kind: 'furniture', id: f.id });
          this.setTool('select');
          toast(`${FURNITURE[f.type].label} dipasang. Seret untuk memindah, atur ukuran di panel.`, 'ok');
        }
        break;
      }
      case 'paste': {
        let wallId: string | null = null;
        if (info.kind === 'wall') wallId = info.id;
        else if (info.kind === 'dim') wallId = info.wall;
        else if (info.kind === 'opening') wallId = getOpening(plan, info.id)?.wallId ?? null;
        this.pasteAt(wallId, world);
        break;
      }
      case 'walk':
        this.walkStart = roundV(this.snapped?.p ?? world);
        this.onWalkPick?.(this.walkStart);
        this.requestRender();
        break;
    }
  }

  // ------------------------------------------------------------ gambar

  requestRender() {
    if (this.raf) return;
    this.raf = requestAnimationFrame(() => {
      this.raf = 0;
      this.render();
    });
  }

  private renderStatus() {
    const c = this.cursor;
    const sn = this.snapped;
    const names: Record<string, string> = {
      node: 'ujung tembok',
      mid: 'tengah tembok',
      point: 'sudut ruangan',
      wall: 'tembok',
      lot: 'garis kavling',
      angle: `sudut ${this.angleMode}°`,
      axis: 'lurus (magnet)',
      align: 'sejajar sudut lain',
      grid: 'grid',
    };
    let txt = c ? `x ${fmtCm((sn?.p ?? c).x)} · y ${fmtCm((sn?.p ?? c).y)} cm` : '';
    if (sn && names[sn.kind]) txt += ` · nempel: ${names[sn.kind]}`;
    if (this.tool === 'wall' && this.draw && this.lengthBuffer) txt += ` · panjang: ${this.lengthBuffer} cm (Enter)`;
    const g = this.gesture;
    if (g?.type === 'node' && g.moved)
      txt += g.lock != null ? ' · magnet lurus: tarik jauh dari garis untuk lepas · Shift = kunci' : ' · dekatkan ke garis tembok/sumbu untuk lurus';
    if (g?.type === 'wallmove' && g.target)
      txt = `geser ${fmtCm(Math.abs(g.target.offset))} cm${g.target.kind === 'align' ? ' · sejajar sudut lain' : ''} · ${g.axis ? 'lurus tegak lurus tembok (Shift)' : 'tahan Shift untuk geser lurus saja'}`;
    this.status.textContent = txt;
  }

  render() {
    const plan = this.store.plan;
    const sel = this.store.selection;
    const W = this.svg.clientWidth;
    const H = this.svg.clientHeight;
    if (!W || !H) return;
    const out: string[] = [];
    out.push(this.gridSvg(W, H));

    // Kavling
    const lot = plan.lot.polygon.map(([x, y]) => this.toScreen({ x, y }));
    if (lot.length >= 3) out.push(`<polygon class="lot" points="${pts(lot)}"/>`);
    // Jalan (simulasi): aspal, bahu, marka, panah turun, beda tinggi di kedua ujung depan kavling.
    const rg = plan.road ? roadGeom(plan) : null;
    if (rg && plan.road) {
      const rd = plan.road;
      const sp = (ps: { x: number; y: number }[]) => pts(ps.map((p) => this.toScreen(p)));
      if (rg.shoulder) out.push(`<polygon class="road-shoulder" points="${sp(rg.shoulder)}"/>`);
      out.push(`<polygon class="road" points="${sp(rg.road)}"/>`);
      const [c0, c1] = rg.center.map((p) => this.toScreen(p));
      out.push(`<line class="road-mark" x1="${c0.x}" y1="${c0.y}" x2="${c1.x}" y2="${c1.y}"/>`);
      const c = add(rg.mid, scale(rg.n, rd.gap + rd.width / 2));
      const A = this.toScreen(add(c, scale(rg.down, -120)));
      const B = this.toScreen(add(c, scale(rg.down, 120)));
      const d = norm(sub(B, A));
      const hs = 10;
      out.push(
        `<g class="road-arrow"><line x1="${A.x}" y1="${A.y}" x2="${B.x}" y2="${B.y}"/>` +
          `<polygon points="${B.x},${B.y} ${B.x - d.x * hs - d.y * hs * 0.6},${B.y - d.y * hs + d.x * hs * 0.6} ${B.x - d.x * hs + d.y * hs * 0.6},${B.y - d.y * hs - d.x * hs * 0.6}"/></g>`,
      );
      const lc = this.toScreen(add(c, scale(rg.down, -120 - 40 / this.s)));
      out.push(
        `<g class="road-label" transform="translate(${lc.x.toFixed(1)},${lc.y.toFixed(1)})"><text y="0">Jalan · turun ${fmtCm(rd.slope)}° (${fmtCm(gradePct(rd.slope))}%) ke ${rd.downTo}</text></g>`,
      );
      const sgn = (z: number) => `${z > 0 ? '+' : z < 0 ? '−' : '±'}${fmtCm(Math.abs(z))}`;
      for (const [p, z] of [
        [rg.a, rg.edgeZ[0]],
        [rg.b, rg.edgeZ[1]],
      ] as const) {
        const q = this.toScreen(add(p, scale(rg.n, rd.gap + 25)));
        out.push(`<g class="road-lvl" transform="translate(${q.x.toFixed(1)},${q.y.toFixed(1)})"><text>${sgn(z)} cm</text></g>`);
      }
    }

    // Ruangan
    out.push(
      `<defs><pattern id="hatch-kanopi" width="10" height="10" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">` +
        `<line x1="0" y1="0" x2="0" y2="10" class="hatch-line"/></pattern></defs>`,
    );
    const map = edgeWallMap(plan);
    const roomInner = new Map(plan.rooms.map((r) => [r.id, roomInnerPolygon(plan, r, map)]));
    for (const r of plan.rooms) {
      const inner = roomInner.get(r.id)!;
      if (inner.length < 3) continue;
      const cls = `room t-${r.type}${r.measured ? ' measured' : ''}${sel?.kind === 'room' && sel.id === r.id ? ' sel' : ''}`;
      // Lantai pilihan: warna bahannya (pilihan tetap tersorot lewat .sel).
      const floorStyle = r.floor && !(sel?.kind === 'room' && sel.id === r.id) ? ` style="fill:${r.floor.color}"` : '';
      out.push(`<polygon class="${cls}"${floorStyle} data-kind="room" data-id="${r.id}" points="${pts(inner.map((p) => this.toScreen(p)))}"/>`);
      // Kanopi bening: arsir miring tipis (tanda atap tembus cahaya).
      if (r.roof === 'kanopi') out.push(`<polygon class="roof-kanopi" points="${pts(inner.map((p) => this.toScreen(p)))}"/>`);
    }

    // Bayangan tembok lantai di bawahnya (acuan saat menggambar lantai atas).
    const below = this.belowStorey();
    if (below) {
      const pos = new Map(below.nodes.map((n) => [n.id, n]));
      for (const w of below.walls) {
        if (w.kind === 'separator') continue;
        const a = pos.get(w.nodeA);
        const b = pos.get(w.nodeB);
        if (!a || !b) continue;
        const sa = this.toScreen(a);
        const sb = this.toScreen(b);
        out.push(`<line class="ghost-wall" x1="${sa.x}" y1="${sa.y}" x2="${sb.x}" y2="${sb.y}" stroke-width="${Math.max(2, w.thickness * this.s)}"/>`);
      }
      // Void tangga lantai bawah: lantai & dak di sini dilubangi.
      for (const v of stairVoids(below)) out.push(...this.voidSvg(v, true));
    }

    // Tembok
    const layouts: WallLayout[] = [];
    for (const w of plan.walls) {
      let a: V, b: V;
      try {
        [a, b] = wallEnds(plan, w);
      } catch {
        continue;
      }
      const isSel = sel?.kind === 'wall' && sel.id === w.id;
      const sa = this.toScreen(a);
      const sb = this.toScreen(b);
      if (w.kind === 'separator') {
        out.push(`<line class="sep${isSel ? ' sel' : ''}" x1="${sa.x}" y1="${sa.y}" x2="${sb.x}" y2="${sb.y}"/>`);
      } else {
        const L = wallLayout(plan, w);
        layouts.push(L);
        const h = w.thickness / 2;
        for (const [u0, u1] of L.solids) {
          const q = [
            add(add(L.a, scale(L.dir, u0)), scale(L.n, -h)),
            add(add(L.a, scale(L.dir, u1)), scale(L.n, -h)),
            add(add(L.a, scale(L.dir, u1)), scale(L.n, h)),
            add(add(L.a, scale(L.dir, u0)), scale(L.n, h)),
          ].map((p) => this.toScreen(p));
          out.push(`<polygon class="${w.kind === 'fence' ? 'fence' : 'wall'}${isSel ? ' sel' : ''}" points="${pts(q)}"/>`);
        }
        if (w.kind === 'fence') {
          // Garis tengah + tiang tiap ±2 m.
          for (const [u0, u1] of L.solids) {
            const p0 = this.toScreen(add(L.a, scale(L.dir, u0)));
            const p1 = this.toScreen(add(L.a, scale(L.dir, u1)));
            out.push(`<line class="fence-mid" x1="${p0.x}" y1="${p0.y}" x2="${p1.x}" y2="${p1.y}"/>`);
          }
          const start = -L.extA;
          const end = L.length + L.extB;
          const n = Math.max(1, Math.round((end - start) / 200));
          const r = Math.max(2, (h + 1) * this.s);
          for (let i = 0; i <= n; i++) {
            const u = Math.min(end - h, Math.max(start + h, start + ((end - start) * i) / n));
            if (L.ops.some((o) => u + h > o.s && u - h < o.e && o.op.sill < 1)) continue;
            const c = this.toScreen(add(L.a, scale(L.dir, u)));
            out.push(`<rect class="fence-post" x="${(c.x - r).toFixed(1)}" y="${(c.y - r).toFixed(1)}" width="${(2 * r).toFixed(1)}" height="${(2 * r).toFixed(1)}"/>`);
          }
        }
      }
      const hw = Math.max(16, w.thickness * this.s + 6);
      out.push(
        `<line class="hit${isSel && this.tool === 'select' ? ' wsel' : ''}" data-kind="wall" data-id="${w.id}" x1="${sa.x}" y1="${sa.y}" x2="${sb.x}" y2="${sb.y}" stroke-width="${hw}"/>`,
      );
    }

    // Bukaan. Bukaan yang bertumpuk di atas bukaan lain (mis. ventilasi di atas pintu) digambar putus-putus,
    // sesudah bukaan bawahnya, dan diketuk dari pinggir luar tembok.
    for (const L of layouts) {
      const high = (o: WallLayout['ops'][number]) =>
        o.op.type !== 'lekukan' &&
        L.ops.some((x) => x !== o && x.op.type !== 'lekukan' && x.s < o.e - 0.01 && o.s < x.e - 0.01 && x.op.sill < o.op.sill);
      const ordered = [...L.ops].sort((x, y) => Number(high(x)) - Number(high(y)));
      for (const o of ordered) out.push(this.openingSvg(L, o, this.store.isSelected({ kind: 'opening', id: o.op.id }), high(o)));
    }

    // Perabot (zona lantai paling bawah)
    const furnOrder = [...plan.furniture].sort((a, b) => Number(b.type === 'zona_lantai') - Number(a.type === 'zona_lantai'));
    for (const f of furnOrder) {
      const c = this.toScreen(f);
      const isSel = this.store.isSelected({ kind: 'furniture', id: f.id });
      out.push(
        `<g class="furn${isSel ? ' sel' : ''}" data-kind="furniture" data-id="${f.id}" ${f.color ? `style="--furn:${f.color}" ` : ''}` +
          `transform="translate(${c.x.toFixed(1)},${c.y.toFixed(1)}) rotate(${(-f.rotation).toFixed(2)}) scale(${this.s.toFixed(5)},${(-this.s).toFixed(5)})">` +
          furnitureSymbol(f) +
          `</g>`,
      );
    }

    // Label ruangan (dipendekkan bila ruangan kecil di layar)
    const boxOf = (poly: V[]) => {
      const sp = poly.map((p) => this.toScreen(p));
      const xs = sp.map((p) => p.x);
      const ys = sp.map((p) => p.y);
      return { w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
    };
    const roomBox = new Map(plan.rooms.map((r) => [r.id, boxOf(roomInner.get(r.id)!)]));
    for (const r of plan.rooms) {
      const inner = roomInner.get(r.id)!;
      if (inner.length < 3) continue;
      const bb = roomBox.get(r.id)!;
      if (bb.h < 30 || bb.w < 36) continue;
      const c = this.toScreen(centroid(inner));
      const area = polygonArea(inner);
      const maxChars = Math.max(3, Math.floor((bb.w - 8) / 6.8));
      const full = tr(r.name); // terjemahkan dulu: potongan berakhiran … tidak bisa diterjemahkan lagi
      const name = full.length > maxChars ? `${full.slice(0, maxChars - 1)}…` : full;
      out.push(
        `<g class="rlabel" transform="translate(${c.x.toFixed(1)},${c.y.toFixed(1)})">` +
          `<text class="rname" y="-4">${esc(name)}</text>` +
          `<text class="rarea" y="12">${fmtArea(area)} m²${r.measured ? ' ✓' : ''}</text>` +
          (r.roof === 'kanopi' ? `<text class="rroof" y="26">kanopi bening</text>` : r.roof === 'terbuka' && r.type !== 'luar' ? `<text class="rroof" y="26">atap terbuka</text>` : '') +
          `</g>`,
      );
    }

    // Tangga terpilih & ada lantai di atasnya: tampilkan garis void di dak.
    if (sel?.kind === 'furniture' && plan.storeys[activeIndex(plan) + 1]) {
      const f = getFurniture(plan, sel.id);
      if (f?.type === 'tangga') for (const v of stairVoid(f, plan.settings.slabThickness)) out.push(...this.voidSvg(v, false));
    }

    for (const f of plan.furniture) {
      const isSel = sel?.kind === 'furniture' && sel.id === f.id;
      const minSide = Math.min(f.width, f.depth) * this.s;
      if (!isSel && minSide < 44) continue;
      const c = this.toScreen(f);
      out.push(
        `<g class="flabel" transform="translate(${c.x.toFixed(1)},${c.y.toFixed(1)})">` +
          (isSel ? `<text y="-2">${esc(f.name)}</text><text class="fdim" y="11">${fmtCm(f.width)}×${fmtCm(f.depth)}</text>` : `<text y="4">${esc(tr(f.name).length > 14 ? tr(f.name).slice(0, 13) + '…' : tr(f.name))}</text>`) +
          `</g>`,
      );
    }

    // Garis ukuran (sisi dalam per ruangan)
    const inRoom = new Set<string>();
    for (const r of plan.rooms) {
      const bb = roomBox.get(r.id)!;
      const roomSel = sel?.kind === 'room' && sel.id === r.id;
      const roomBig = Math.min(bb.w, bb.h) >= 110;
      for (const sd of roomSides(plan, r)) {
        if (!sd.wallIds.length) continue;
        sd.wallIds.forEach((id) => inRoom.add(id));
        const wallSel = sel?.kind === 'wall' && sd.wallIds.includes(sel.id);
        if (!(roomBig || roomSel || wallSel) || sd.length * this.s < 40) continue;
        const mid = lerp(sd.innerA, sd.innerB, 0.5);
        const inward = left(norm(sub(sd.innerB, sd.innerA)));
        const sm = this.toScreen(mid);
        const pos = { x: sm.x + inward.x * 13, y: sm.y - inward.y * 13 };
        out.push(this.dimLabel(pos, fmtCm(sd.length), sd.wallIds[0], r.id));
      }
    }
    for (const L of layouts) {
      if (inRoom.has(L.wall.id) || L.length * this.s < 34) continue;
      const mid = this.toScreen(lerp(L.a, L.b, 0.5));
      const off = (L.wall.thickness / 2) * this.s + 12;
      out.push(this.dimLabel({ x: mid.x + L.n.x * off, y: mid.y - L.n.y * off }, fmtCm(L.length), L.wall.id, ''));
    }

    // Titik (node)
    if (this.tool === 'select') {
      for (const n of plan.nodes) {
        const p = this.toScreen(n);
        const isSel = sel?.kind === 'node' && sel.id === n.id;
        const sz = isSel ? 12 : 8;
        out.push(
          `<g data-kind="node" data-id="${n.id}"><circle class="hit" cx="${p.x}" cy="${p.y}" r="13"/>` +
            `<rect class="node${isSel ? ' sel' : ''}" x="${p.x - sz / 2}" y="${p.y - sz / 2}" width="${sz}" height="${sz}"/></g>`,
        );
      }
    }

    // Garis magnet / pratinjau geser tembok.
    const gg = this.gesture;
    const ext = (this.svg.clientWidth + this.svg.clientHeight) / this.s;
    const guide = (o: V, d: V) => {
      const p1 = this.toScreen(add(o, scale(d, -ext)));
      const p2 = this.toScreen(add(o, scale(d, ext)));
      out.push(`<line class="wguide" x1="${p1.x}" y1="${p1.y}" x2="${p2.x}" y2="${p2.y}"/>`);
    };
    const tag = (at: V, txt: string) => {
      const m = this.toScreen(at);
      const bw = txt.length * 7 + 14;
      out.push(`<g class="draw-len" transform="translate(${m.x},${m.y - 22})"><rect x="${-bw / 2}" y="-11" width="${bw}" height="20" rx="4"/><text y="4">${txt}</text></g>`);
    };
    if (gg?.type === 'node' && gg.moved && gg.lock != null) {
      const L = gg.lines[gg.lock];
      if (L) guide(L.o, L.d);
    }
    if (gg?.type === 'wallmove' && gg.moved && gg.target) {
      const w = getWall(plan, gg.wallId);
      if (w) {
        const [a, b] = wallEnds(plan, w);
        const d = norm(sub(b, a));
        if (gg.axis) guide(sub(a, gg.target.delta), d);
        tag(lerp(a, b, 0.5), `${fmtCm(Math.abs(gg.target.offset))} cm`);
      }
    }

    // Pegangan ujung tembok terpilih: seret untuk memanjangkan/memendekkan.
    if (this.tool === 'select' && sel?.kind === 'wall') {
      const w = getWall(plan, sel.id);
      const g = gg?.type === 'node' ? gg : null;
      if (w) {
        const [a, b] = wallEnds(plan, w);
        for (const [nid, q] of [[w.nodeA, a], [w.nodeB, b]] as const) {
          const s = this.toScreen(q);
          const act = g?.id === nid;
          out.push(
            `<g class="wend-g" data-kind="wallend" data-id="${nid}" data-wall="${w.id}"><circle class="hit" cx="${s.x}" cy="${s.y}" r="16"/>` +
              `<circle class="wend${act ? ' act' : ''}" cx="${s.x}" cy="${s.y}" r="${act ? 8 : 7}"/></g>`,
          );
        }
      }
    }

    out.push(this.measureSvg());

    // Pratinjau menggambar
    if (this.tool === 'wall' && this.draw) {
      const a = this.toScreen(this.draw.last);
      out.push(`<circle class="draw-start" cx="${this.toScreen(this.draw.start).x}" cy="${this.toScreen(this.draw.start).y}" r="5"/>`);
      if (this.snapped && this.cursor) {
        let target = this.snapped.p;
        const typed = parseFloat(this.lengthBuffer);
        if (this.lengthBuffer && Number.isFinite(typed)) {
          target = add(this.draw.last, scale(snapAngleDir(this.draw.last, this.cursor, this.angleMode), typed));
        }
        const b = this.toScreen(target);
        const tw = Math.max(2, this.thickness * this.s);
        out.push(`<line class="draw-prev" x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke-width="${tw}"/>`);
        const len = dist(this.draw.last, target);
        const m = lerp(a, b, 0.5);
        out.push(`<g class="draw-len" transform="translate(${m.x},${m.y - 14})"><rect x="-34" y="-11" width="68" height="20" rx="4"/><text y="4">${this.lengthBuffer ? this.lengthBuffer + '▌' : fmtCm(len)} cm</text></g>`);
      }
    }
    // Penanda snap
    if (this.snapped && (this.tool === 'wall' || this.tool === 'walk' || this.gesture?.type === 'node')) {
      const p = this.toScreen(this.snapped.p);
      out.push(`<circle class="snap snap-${this.snapped.kind}" cx="${p.x}" cy="${p.y}" r="6"/>`);
    }
    // Pratinjau jalan keliling
    if (this.tool === 'walk') {
      if (this.walkPreview && this.walkPreview.length > 1) {
        const ps = this.walkPreview.map((p) => this.toScreen(p));
        out.push(`<polyline class="walk-prev" points="${pts(ps)}"/>`);
        ps.forEach((p, i) => {
          if (i < ps.length - 1 || ps.length === 1)
            out.push(`<g class="walk-pt" transform="translate(${p.x},${p.y})"><circle r="9"/><text y="4">${i + 1}</text></g>`);
        });
      } else if (this.walkStart) {
        const p = this.toScreen(this.walkStart);
        out.push(`<g class="walk-pt" transform="translate(${p.x},${p.y})"><circle r="9"/><text y="4">1</text></g>`);
      }
    }

    this.svg.innerHTML = out.join('');
    this.renderStatus();
  }

  /** Alt ditahan + ada pilihan + kursor di objek lain: garis jarak antara keduanya. */
  private measureSvg(): string {
    const a = this.store.selection;
    const b = this.hover;
    if (!this.altDown || !a || !b || this.gesture || this.tool !== 'select') return '';
    if (a.kind === b.kind && a.id === b.id) return '';
    const plan = this.store.plan;
    const out: string[] = ['<g class="measure">'];
    for (const [sel, cls] of [
      [a, 'm-from'],
      [b, 'm-to'],
    ] as const) {
      const sh = measureShape(plan, sel);
      if (!sh) continue;
      const p = this.toScreen({ x: sh.box.x0, y: sh.box.y1 });
      const q = this.toScreen({ x: sh.box.x1, y: sh.box.y0 });
      out.push(`<rect class="${cls}" x="${p.x.toFixed(1)}" y="${p.y.toFixed(1)}" width="${Math.max(1, q.x - p.x).toFixed(1)}" height="${Math.max(1, q.y - p.y).toFixed(1)}"/>`);
    }
    const gaps = measure2d(plan, a, b);
    for (const g of gaps) {
      for (const [p0, p1] of g.guides) {
        const u = this.toScreen(p0);
        const v = this.toScreen(p1);
        out.push(`<line class="m-guide" x1="${u.x.toFixed(1)}" y1="${u.y.toFixed(1)}" x2="${v.x.toFixed(1)}" y2="${v.y.toFixed(1)}"/>`);
      }
      const u = this.toScreen(g.a);
      const v = this.toScreen(g.b);
      out.push(`<line class="m-line" x1="${u.x.toFixed(1)}" y1="${u.y.toFixed(1)}" x2="${v.x.toFixed(1)}" y2="${v.y.toFixed(1)}"/>`);
      // Tanda ujung tegak lurus garis.
      const d = norm(sub(v, u));
      const t = { x: -d.y * 5, y: d.x * 5 };
      for (const e of [u, v]) out.push(`<line class="m-line" x1="${(e.x - t.x).toFixed(1)}" y1="${(e.y - t.y).toFixed(1)}" x2="${(e.x + t.x).toFixed(1)}" y2="${(e.y + t.y).toFixed(1)}"/>`);
      const txt = `${fmtCm(g.len)} cm`;
      const m = lerp(u, v, 0.5);
      const bw = txt.length * 6.6 + 10;
      out.push(`<g class="m-tag" transform="translate(${m.x.toFixed(1)},${m.y.toFixed(1)})"><rect x="${-bw / 2}" y="-9" width="${bw}" height="18" rx="4"/><text y="4">${txt}</text></g>`);
    }
    const c = this.cursor;
    if (!gaps.length && c) {
      // Kotak sama persis / bersentuhan rapat: tidak ada jarak.
      const q = this.toScreen(c);
      out.push(`<g class="m-tag" transform="translate(${q.x.toFixed(1)},${(q.y - 20).toFixed(1)})"><rect x="-26" y="-9" width="52" height="18" rx="4"/><text y="4">0 cm</text></g>`);
    }
    out.push('</g>');
    return out.join('');
  }

  private dimLabel(p: V, text: string, wallId: string, roomId: string) {
    const w = text.length * 7 + 10;
    return (
      `<g class="dim" data-kind="dim" data-id="${wallId}" data-wall="${wallId}" data-room="${roomId}" transform="translate(${p.x.toFixed(1)},${p.y.toFixed(1)})">` +
      `<rect x="${-w / 2}" y="-9" width="${w}" height="18" rx="4"/><text y="4">${text}</text></g>`
    );
  }

  private gridSvg(W: number, H: number): string {
    const x0 = (0 - this.ox) / this.s;
    const x1 = (W - this.ox) / this.s;
    const y1 = this.oy / this.s;
    const y0 = (this.oy - H) / this.s;
    const lines = (step: number) => {
      let d = '';
      for (let x = Math.ceil(x0 / step) * step; x <= x1; x += step) {
        const sx = (x * this.s + this.ox).toFixed(1);
        d += `M${sx} 0V${H}`;
      }
      for (let y = Math.ceil(y0 / step) * step; y <= y1; y += step) {
        const sy = (this.oy - y * this.s).toFixed(1);
        d += `M0 ${sy}H${W}`;
      }
      return d;
    };
    let out = '';
    if (10 * this.s >= 7) out += `<path class="grid-minor" d="${lines(10)}"/>`;
    if (100 * this.s >= 8) out += `<path class="grid-major" d="${lines(100)}"/>`;
    return out;
  }

  private openingSvg(L: WallLayout, o: { op: Plan['openings'][number]; s: number; e: number }, selected: boolean, stackedHigh = false): string {
    const { op } = o;
    const h = L.wall.thickness / 2;
    const at = (u: number, v: number) => this.toScreen(add(add(L.a, scale(L.dir, u)), scale(L.n, v)));
    const line = (p: V, q: V, cls = 'op-line') => `<line class="${cls}" x1="${p.x.toFixed(1)}" y1="${p.y.toFixed(1)}" x2="${q.x.toFixed(1)}" y2="${q.y.toFixed(1)}"/>`;
    const rect = [at(o.s, -h), at(o.e, -h), at(o.e, h), at(o.s, h)];
    const parts: string[] = [];
    if (stackedHigh) {
      // Di atas bidang potong denah: garis putus-putus sedikit di luar muka tembok, area ketuk di kedua pinggirnya.
      const g = 3 / this.s;
      const band = 9 / this.s;
      const outline = [at(o.s, -h - g), at(o.e, -h - g), at(o.e, h + g), at(o.s, h + g)];
      const strip = (v0: number, v1: number) => pts([at(o.s, v0), at(o.e, v0), at(o.e, v1), at(o.s, v1)]);
      return (
        `<g class="op op-high${selected ? ' sel' : ''}"><polygon points="${pts(outline)}"/></g>` +
        `<polygon class="hit op-hit" data-kind="opening" data-id="${op.id}" points="${strip(h, h + band)}"/>` +
        `<polygon class="hit op-hit" data-kind="opening" data-id="${op.id}" points="${strip(-h - band, -h)}"/>`
      );
    }
    const sg = op.swing.side === 'left' ? 1 : -1;
    const face = sg * h;
    const w = o.e - o.s;
    if (op.type === 'lekukan') {
      // Ceruk: bagian muka tembok yang masuk; tonjolan: tambahan di luar muka. Garis putus-putus = di bawah bidang potong.
      const r = recessOf(op);
      const v0 = r.mode === 'masuk' ? face - sg * r.depth : face;
      const v1 = r.mode === 'masuk' ? face : face + sg * r.depth;
      const poly = [at(o.s, v0), at(o.e, v0), at(o.e, v1), at(o.s, v1)];
      const pad = 4 / this.s;
      const lo = Math.min(v0, v1) - pad;
      const hi = Math.max(v0, v1) + pad;
      const hit = [at(o.s - pad, lo), at(o.e + pad, lo), at(o.e + pad, hi), at(o.s - pad, hi)];
      return (
        `<g class="op${selected ? ' sel' : ''}"><polygon class="op-recess op-recess-${r.mode}" points="${pts(poly)}"/></g>` +
        `<polygon class="hit op-hit" data-kind="opening" data-id="${op.id}" points="${pts(hit)}"/>`
      );
    }
    switch (op.type) {
      case 'jendela': {
        parts.push(`<polygon class="op-win" points="${pts(rect)}"/>`);
        parts.push(line(at(o.s, 0), at(o.e, 0), 'op-glass'));
        const k = Math.max(1, op.leaves);
        for (let i = 1; i < k; i++) parts.push(line(at(o.s + (w * i) / k, -h), at(o.s + (w * i) / k, h)));
        break;
      }
      case 'exhaust': {
        // Kotak kipas: bingkai + silang + poros.
        parts.push(`<polygon class="op-exhaust" points="${pts(rect)}"/>`);
        parts.push(line(at(o.s, -h), at(o.e, h), 'op-exhaust-line'), line(at(o.s, h), at(o.e, -h), 'op-exhaust-line'));
        const c = at((o.s + o.e) / 2, 0);
        parts.push(`<circle class="op-exhaust-hub" cx="${c.x.toFixed(1)}" cy="${c.y.toFixed(1)}" r="${Math.max(1.5, Math.min(w, 2 * h) * 0.15 * this.s).toFixed(1)}"/>`);
        break;
      }
      case 'roster': {
        // Deretan blok roster (±20 cm) dengan lubang di tengah tiap blok.
        parts.push(`<polygon class="op-roster" points="${pts(rect)}"/>`);
        const m = Math.max(1, Math.round(w / 20));
        const cw = w / m;
        for (let i = 0; i < m; i++) {
          const u0 = o.s + i * cw;
          if (i) parts.push(line(at(u0, -h), at(u0, h), 'op-roster-line'));
          const hu = Math.min(cw * 0.25, 5);
          const hv = Math.min(h * 0.45, 4);
          parts.push(`<polygon class="op-roster-hole" points="${pts([at(u0 + cw / 2 - hu, -hv), at(u0 + cw / 2 + hu, -hv), at(u0 + cw / 2 + hu, hv), at(u0 + cw / 2 - hu, hv)])}"/>`);
        }
        break;
      }
      case 'ventilasi': {
        parts.push(`<polygon class="op-vent" points="${pts(rect)}"/>`);
        const m = Math.max(2, Math.round(w / 8));
        for (let i = 0; i < m; i++) {
          const u = o.s + ((i + 0.5) * w) / m;
          parts.push(line(at(u - w / m / 2, -h), at(u + w / m / 2, h)));
        }
        break;
      }
      case 'glass_block': {
        parts.push(`<polygon class="op-gb" points="${pts(rect)}"/>`);
        const m = Math.max(1, Math.round(w / 20));
        for (let i = 1; i < m; i++) parts.push(line(at(o.s + (w * i) / m, -h), at(o.s + (w * i) / m, h)));
        parts.push(line(at(o.s, 0), at(o.e, 0)));
        break;
      }
      case 'bukaan':
        parts.push(`<polygon class="op-open" points="${pts(rect)}"/>`);
        break;
      case 'pintu_geser':
      case 'pintu_geser_biasa': {
        // Panel di dua rel, saling tumpang sedikit; rel bergeser ke sisi yang dipilih.
        // Pintu geser biasa 1 daun: daun menggantung di muka tembok (model barn), rel menjulur ke arah geser.
        parts.push(line(at(o.s, -h), at(o.s, h), 'op-jamb'), line(at(o.e, -h), at(o.e, h), 'op-jamb'));
        const solid = op.type === 'pintu_geser_biasa';
        const cls = solid ? 'op-slide-solid' : 'op-slide';
        const kk = Math.max(1, Math.min(4, Math.round(op.leaves)));
        if (solid && kk === 1) {
          const v0 = face + sg * 1;
          const v1 = face + sg * 4;
          parts.push(`<polygon class="${cls}" points="${pts([at(o.s - 3, v0), at(o.e + 3, v0), at(o.e + 3, v1), at(o.s - 3, v1)])}"/>`);
          const toA = op.swing.hinge === 'A';
          const r0 = toA ? o.s - w : o.s - 3;
          const r1 = toA ? o.e + 3 : o.e + w;
          parts.push(line(at(r0, face + sg * 5.5), at(r1, face + sg * 5.5), 'op-rail'));
          break;
        }
        const k = Math.max(2, kk);
        const ov = Math.min(5, w / k / 4);
        const pw = (w + (k - 1) * ov) / k;
        const t1 = Math.max(1, h * 0.35);
        const mid = sg * h * 0.25;
        for (let i = 0; i < k; i++) {
          const u0 = o.s + i * (pw - ov);
          const v = mid + (i % 2 ? t1 : -t1) * 0.6;
          const pr = [at(u0, v - 1), at(u0 + pw, v - 1), at(u0 + pw, v + 1), at(u0, v + 1)];
          parts.push(`<polygon class="${cls}" points="${pts(pr)}"/>`);
        }
        break;
      }
      case 'pintu':
      case 'pintu_lipat': {
        parts.push(line(at(o.s, -h), at(o.s, h), 'op-jamb'), line(at(o.e, -h), at(o.e, h), 'op-jamb'));
        const arc = (hu: number, ou: number, r: number) => {
          const dirU = Math.sign(ou - hu);
          const ps: V[] = [];
          for (let i = 0; i <= 12; i++) {
            const th = (i / 12) * (Math.PI / 2);
            ps.push(at(hu + dirU * r * Math.cos(th), face + sg * r * Math.sin(th)));
          }
          return `<polyline class="op-arc" points="${pts(ps)}"/>` + line(at(hu, face), at(hu, face + sg * r), 'op-leaf');
        };
        if (op.type === 'pintu') {
          if (op.leaves >= 2) parts.push(arc(o.s, o.e, w / 2), arc(o.e, o.s, w / 2));
          else if (op.swing.hinge === 'A') parts.push(arc(o.s, o.e, w));
          else parts.push(arc(o.e, o.s, w));
        } else {
          const k = Math.max(2, op.leaves);
          const depth = Math.min(25, w / k);
          const ps: V[] = [];
          for (let i = 0; i <= k; i++) ps.push(at(o.s + (w * i) / k, face + (i % 2 ? sg * depth : 0)));
          parts.push(`<polyline class="op-leaf" points="${pts(ps)}"/>`);
        }
        break;
      }
    }
    // Ventilasi atas menyatu di pintu: garis putus-putus di as tembok (di atas bidang potong).
    if (op.transom) parts.push(line(at(o.s, 0), at(o.e, 0), 'op-transom'));
    const pad = 4 / this.s;
    const hit = [at(o.s - pad, -h - pad), at(o.e + pad, -h - pad), at(o.e + pad, h + pad), at(o.s - pad, h + pad)];
    return (
      `<g class="op${selected ? ' sel' : ''}">${parts.join('')}</g>` +
      `<polygon class="hit op-hit" data-kind="opening" data-id="${op.id}" points="${pts(hit)}"/>`
    );
  }
}
