// Tampilan 3D (three.js): tembok berlubang bukaan, lantai, dak opsional, orbit/atas/jalan, potong tembok.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { FloorFinish, Furniture, Opening, Plan, Selection } from '../model/types';
import type { Store } from '../model/store';
import { V, add, dot, left, scale } from '../geometry/vec';
import { centroid } from '../geometry/polygon';
import { roomAtPoint, roomCenterPolygon, roomInnerPolygon, roomsOfWall, edgeWallMap } from '../geometry/rooms';
import { WallLayout, leafHead, recessOf, updateOpening, wallLayout } from '../geometry/openings';
import { getOpening, getWall, openingStartFromA, runBounds, setOpeningStartFromA, wallRun } from '../geometry/walls';
import { DEFAULT_FENCE, OPENING_TYPES, fmtCm } from '../model/plan';
import { FurnMat, furnitureBase, furnitureCorners, furnitureParts } from '../geometry/furniture';
import { V3, boundaryPolygon, roadGeom } from '../geometry/road';
import { activeElevation, activeIndex, allStoreys } from '../model/storeys';
import { type StairVoid, stairVoids, voidHoles } from '../geometry/stairs';
import { PAINT_MAT } from '../model/furniture';
import { floorMaterialInfo } from '../model/plan';
import { floorPattern } from './floorPattern';
import { type Gap3, type P3, measure3d } from '../geometry/measure';
import { type GroupDelta, type GroupStart, applyGroupMove, clampGroupMove, groupStart, movesVertically } from '../geometry/group';
import { toast } from './dialogs';

const M = 0.01; // cm → m
/** Koordinat denah (x timur, y utara, z atas; cm) → three.js (Y atas; m). */
const P = (x: number, y: number, z: number) => new THREE.Vector3(x * M, z * M, -y * M);

/** Geometri satuan bersama: kotak 1×1×1 dan silinder Ø1×1 per sumbu (ukuran lewat skala mesh). Tidak pernah di-dispose. */
const UNIT_BOX = new THREE.BoxGeometry(1, 1, 1);
const UNIT_CYL: Record<'x' | 'y' | 'z', THREE.BufferGeometry> = {
  z: new THREE.CylinderGeometry(0.5, 0.5, 1, 28),
  y: new THREE.CylinderGeometry(0.5, 0.5, 1, 28).rotateX(Math.PI / 2),
  x: new THREE.CylinderGeometry(0.5, 0.5, 1, 28).rotateZ(Math.PI / 2),
};
for (const g of [UNIT_BOX, ...Object.values(UNIT_CYL)]) g.userData.shared = true;

export type CamMode = 'orbit' | 'top' | 'walk';
type Edge = 'move' | 'left' | 'right' | 'top' | 'bottom';
const EDGE_CURSOR: Record<Edge, string> = { move: 'grab', left: 'ew-resize', right: 'ew-resize', top: 'ns-resize', bottom: 'ns-resize' };
export type CutMode = 'full' | 'half' | 'low';
const CUT_HEIGHT: Record<CutMode, number> = { full: Infinity, half: 120, low: 20 };
const EYE = 155;

/** Warna perabot (sama dengan skrip Blender). */
export const FURN_COLORS: Record<FurnMat, [number, number?]> = {
  kain: [0x8a9bb0],
  bantal: [0xb7c3d1],
  kasur: [0xf4f1ea],
  selimut: [0x7f9ec0],
  kayu: [0xa47c55],
  kayuMuda: [0xc9a57c],
  kayuGelap: [0x5d4330],
  putih: [0xf2f2f0],
  keramik: [0xf7f7f5],
  dalam: [0xb8c6cf],
  logam: [0xb5b9bd],
  gelap: [0x3a3b3f],
  batu: [0x55575c],
  kaca: [0xa9d4f0, 0.35],
  air: [0x7fb8d8, 0.6],
  layar: [0x15171a],
  cat: [0x2f5d8a],
  merah: [0xc0392b],
  daun: [0x4f8a3c],
  pot: [0xb5653d],
  rumput: [0x5f9e48],
  koral: [0xbdb6a6],
  kerikil: [0x9b978f],
  deck: [0x8b5e3c],
  karpet: [0x9a6f6a],
  batuAlam: [0x8c877c],
};

const FLOOR_COLORS: Record<string, number> = {
  kamar: 0xd9c7a7,
  ruang_bersama: 0xe3d5b8,
  dapur_servis: 0xcfd8d6,
  km_wc: 0xbfd3e0,
  tangga: 0xd0c4b4,
  luar: 0xb9b5ad,
  sumur_cahaya: 0xc8d9c0,
};

export class View3D {
  private renderer: THREE.WebGLRenderer | null = null;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(55, 1, 0.05, 500);
  private controls!: OrbitControls;
  private content = new THREE.Group();
  private canvasWrap: HTMLElement;
  private joy: HTMLElement;
  camMode: CamMode = 'orbit';
  cut: CutMode = 'full';
  showSlab = false;
  private visible = false;
  private dirty = true;
  /** Ketinggian lantai aktif (cm): isi lantai aktif digambar setinggi ini. */
  private activeElev = 0;
  /** Tampilkan lantai di atas lantai aktif. */
  showUpper = false;
  private lastRebuild = 0;
  private needsRender = true;
  private keys = new Set<string>();
  private yaw = 0;
  private pitch = 0;
  private joyVec = { x: 0, y: 0 };
  private last = performance.now();
  private downAt: { x: number; y: number } | null = null;
  private looking: { x: number; y: number } | null = null;
  private mats: Record<string, THREE.Material> = {};
  private hiMat = new THREE.MeshStandardMaterial({ color: 0x2f6fde, emissive: 0x1a3d80, roughness: 0.6 });
  /** Kotak tak terlihat di lubang tiap bukaan: supaya bukaan mudah diketuk/diseret (juga bukaan tanpa daun). */
  private pickMat = new THREE.MeshBasicMaterial({ visible: false });
  /** Pegangan ubah ukuran bukaan terpilih (kiri/kanan = lebar, atas/bawah = ambang). */
  private handles = new THREE.Group();
  private handleGeo = new THREE.SphereGeometry(1, 16, 12);
  private handleMats = {
    ring: new THREE.MeshBasicMaterial({ color: 0xffffff, depthTest: false, transparent: true }),
    dot: new THREE.MeshBasicMaterial({ color: 0x2f6fde, depthTest: false, transparent: true }),
  };
  private drag: {
    edge: Edge;
    id: string;
    grabU: number;
    grabZ: number;
    vertical: boolean;
    sx: number;
    sy: number;
    moved: boolean;
  } | null = null;
  /** Seret beberapa objek terpilih sekaligus: di bidang tembok (pegang bukaan) atau di lantai (pegang perabot). */
  private gdrag: {
    pick: { kind: 'opening' | 'furniture'; id: string };
    wall: WallLayout | null;
    floorY: number;
    from: { x: number; y: number; z: number };
    start: GroupStart;
    last: GroupDelta;
    vertical: boolean;
    sx: number;
    sy: number;
    moved: boolean;
  } | null = null;
  /** Ukur jarak (Alt + arahkan kursor). */
  private hover: Selection = null;
  private altDown = false;
  private measureGrp = new THREE.Group();
  private measureEl!: HTMLElement;
  private measureLabels: { at: THREE.Vector3; el: HTMLElement }[] = [];
  private measureMat = new THREE.LineBasicMaterial({ color: 0xe5484d, depthTest: false, transparent: true });
  private guideMat = new THREE.LineDashedMaterial({ color: 0xe5484d, depthTest: false, transparent: true, dashSize: 0.06, gapSize: 0.05 });
  private framed = false;
  onStateChange: (() => void) | null = null;
  /** Dipanggil setelah bukaan selesai diseret (untuk notifikasi). */
  onDragged: ((msg: string) => void) | null = null;
  /** Mode tempel (editor) aktif? Bila ya, klik 3D menempel salinan, bukan memilih. */
  isPasting: () => boolean = () => false;
  /** Tempel di tembok wallId (null bila bukan tembok) pada titik denah p (cm). */
  onPaste: ((wallId: string | null, p: V) => void) | null = null;
  /** Dipanggil sebelum hasil seret bukaan disimpan (mis. dorong perabot keluar dari tonjolan). */
  onBeforeDragCommit: ((plan: Plan) => void) | null = null;

  constructor(private root: HTMLElement, private store: Store) {
    root.innerHTML = `
      <div class="v3d-canvas"></div>
      <div class="v3d-bar">
        <div class="seg" data-group="cam">
          <button data-cam="orbit" title="Putar keliling">Orbit</button>
          <button data-cam="top" title="Tampak atas">Atas</button>
          <button data-cam="walk" title="Jalan orang pertama (WASD / joystick)">Jalan</button>
        </div>
        <div class="seg" data-group="cut">
          <button data-cut="full" title="Tembok penuh">Penuh</button>
          <button data-cut="half" title="Tembok setengah tinggi">½</button>
          <button data-cut="low" title="Tembok rendah">Rendah</button>
        </div>
        <label class="chk"><input type="checkbox" data-slab /> Dak</label>
        <label class="chk" title="Tampilkan lantai di atas lantai yang sedang diedit"><input type="checkbox" data-upper /> Lantai atas</label>
      </div>
      <div class="joy" hidden><div class="joy-knob"></div></div>
      <div class="v3d-help" hidden>Seret untuk melihat sekeliling · WASD/panah untuk jalan</div>`;
    this.canvasWrap = root.querySelector('.v3d-canvas')!;
    this.measureEl = document.createElement('div');
    this.measureEl.className = 'v3d-measure';
    this.joy = root.querySelector('.joy')!;
    try {
      this.renderer = new THREE.WebGLRenderer({ antialias: true });
      this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
      this.canvasWrap.appendChild(this.renderer.domElement);
      this.canvasWrap.appendChild(this.measureEl);
    } catch (e) {
      console.error(e);
      this.canvasWrap.innerHTML = '<p class="empty">WebGL tidak tersedia di perangkat ini, tampilan 3D tidak bisa dibuka.</p>';
    }
    this.scene.background = new THREE.Color(0xdfe7ee);
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x8d8471, 1.6));
    const sun = new THREE.DirectionalLight(0xffffff, 1.6);
    sun.position.set(-8, 14, 6);
    this.scene.add(sun);
    this.scene.add(this.content);
    this.scene.add(this.handles);
    this.scene.add(this.measureGrp);
    this.camera.position.set(-6, 12, 12);
    this.initMaterials();

    if (this.renderer) {
      this.controls = new OrbitControls(this.camera, this.renderer.domElement);
      this.controls.addEventListener('change', () => (this.needsRender = true));
      this.controls.maxPolarAngle = Math.PI * 0.495;
      const el = this.renderer.domElement;
      // Capture: dijalankan sebelum OrbitControls, supaya kamera bisa dimatikan saat menyeret bukaan.
      el.addEventListener('pointerdown', (e) => this.onDown(e), { capture: true });
      el.addEventListener('pointerleave', () => {
        if (!this.drag && !this.gdrag) el.style.cursor = '';
        if (this.hover) {
          this.hover = null;
          this.updateMeasure();
        }
      });
      el.addEventListener('pointermove', (e) => this.onMove(e));
      el.addEventListener('pointerup', (e) => this.onUp(e));
      el.addEventListener('pointercancel', () => {
        this.looking = null;
        this.endDrag(true);
        this.endGroupDrag(true);
      });
      new ResizeObserver(() => this.resize()).observe(this.canvasWrap);
    }

    root.querySelectorAll<HTMLButtonElement>('[data-cam]').forEach((b) =>
      b.addEventListener('click', () => this.setCamMode(b.dataset.cam as CamMode)),
    );
    root.querySelectorAll<HTMLButtonElement>('[data-cut]').forEach((b) =>
      b.addEventListener('click', () => {
        this.cut = b.dataset.cut as CutMode;
        this.dirty = true;
        this.syncBar();
      }),
    );
    const slab = root.querySelector<HTMLInputElement>('[data-slab]')!;
    slab.addEventListener('change', () => {
      this.showSlab = slab.checked;
      this.dirty = true;
    });
    const upper = root.querySelector<HTMLInputElement>('[data-upper]')!;
    upper.addEventListener('change', () => {
      this.showUpper = upper.checked;
      this.dirty = true;
    });
    this.initJoystick();
    window.addEventListener('keydown', (e) => this.onKey(e, true));
    window.addEventListener('keyup', (e) => this.onKey(e, false));
    window.addEventListener('blur', () => {
      this.keys.clear();
      this.setAlt(false);
    });
    window.addEventListener('keydown', (e) => {
      if (e.key !== 'Alt') return;
      if (this.store.selection && this.visible) e.preventDefault();
      this.setAlt(true);
    });
    window.addEventListener('keyup', (e) => {
      if (e.key === 'Alt') this.setAlt(false);
    });

    store.subscribe((reason) => {
      if (reason === 'plan') this.dirty = true;
      else this.applySelection();
      this.needsRender = true;
    });
    this.syncBar();
    requestAnimationFrame(this.tick);
  }

  /** Bingkai ulang kamera setelah denah diganti (impor / muat contoh). */
  requestFrame() {
    this.framed = false;
    this.dirty = true;
  }

  setVisible(v: boolean) {
    this.visible = v;
    if (v) {
      this.resize();
      this.needsRender = true;
    }
  }

  private syncBar() {
    this.root.querySelectorAll<HTMLButtonElement>('[data-cam]').forEach((b) => b.classList.toggle('on', b.dataset.cam === this.camMode));
    this.root.querySelectorAll<HTMLButtonElement>('[data-cut]').forEach((b) => b.classList.toggle('on', b.dataset.cut === this.cut));
    const walking = this.camMode === 'walk';
    this.joy.hidden = !walking;
    (this.root.querySelector('.v3d-help') as HTMLElement).hidden = !walking;
  }

  private initMaterials() {
    const std = (color: number, extra: THREE.MeshStandardMaterialParameters = {}) =>
      new THREE.MeshStandardMaterial({ color, roughness: 0.85, ...extra });
    this.mats = {
      wall: std(0xf3f0ea),
      ground: std(0x9fae8c, { side: THREE.DoubleSide }),
      frame: std(0x6b4f35),
      leaf: std(0x9a7550),
      glass: std(0xa9d4f0, { transparent: true, opacity: 0.35, roughness: 0.1 }),
      alu: std(0x9ea4aa, { roughness: 0.4, metalness: 0.3 }),
      canopy: std(0xdff1fb, { transparent: true, opacity: 0.28, roughness: 0.05, side: THREE.DoubleSide, depthWrite: false }),
      road: std(0x55585d, { roughness: 0.95, side: THREE.DoubleSide }),
      shoulder: std(0x8d9a7b, { side: THREE.DoubleSide }),
      talud: std(0xb5ada0, { side: THREE.DoubleSide }),
      marka: std(0xf2f2f2, { side: THREE.DoubleSide }),
      fenceMetal: std(0x3a3e44, { roughness: 0.45, metalness: 0.5 }),
      canopyFrame: std(0x6f767c, { roughness: 0.5, metalness: 0.3 }),
      glassblock: std(0xcfe8f5, { transparent: true, opacity: 0.6, roughness: 0.3 }),
      vent: std(0xd9d6cf),
      roster: std(0xd9d2c4, { roughness: 0.95 }),
      exhaust: std(0xf0f0ee, { roughness: 0.6 }),
      exhaustDark: std(0x2f3237),
      exhaustBlade: std(0xd5d8dc, { roughness: 0.5 }),
      slab: std(0xbfbcb6, { transparent: true, opacity: 0.85 }),
    };
    for (const [k, c] of Object.entries(FLOOR_COLORS)) this.mats[`floor_${k}`] = std(c, { side: THREE.DoubleSide });
    for (const [k, [c, op]] of Object.entries(FURN_COLORS))
      this.mats[`furn_${k}`] = std(c, op != null ? { transparent: true, opacity: op, roughness: 0.15 } : { roughness: k === 'logam' ? 0.35 : 0.8 });
  }

  // ------------------------------------------------------------ bangun scene

  private disposeContent() {
    this.content.traverse((o) => {
      const g = (o as THREE.Mesh).isMesh ? (o as THREE.Mesh).geometry : null;
      if (g && !g.userData.shared) g.dispose();
    });
    this.content.clear();
  }

  private tag(obj: THREE.Object3D, sel: Selection) {
    obj.userData.sel = sel;
    return obj;
  }

  private box(a: V, dir: V, u0: number, u1: number, off: number, depth: number, z0: number, z1: number, mat: THREE.Material) {
    // Satu geometri kotak satuan dipakai bersama; ukuran lewat skala (tanpa membuat/mengunggah geometri baru).
    const m = new THREE.Mesh(UNIT_BOX, mat);
    m.scale.set(Math.max(0.1, u1 - u0) * M, Math.max(0.1, z1 - z0) * M, Math.max(0.1, depth) * M);
    const c = add(add(a, scale(dir, (u0 + u1) / 2)), scale(left(dir), off));
    m.position.copy(P(c.x, c.y, (z0 + z1) / 2));
    m.rotation.y = Math.atan2(dir.y, dir.x);
    m.userData.baseMat = mat;
    return m;
  }

  private shapeOf(poly: V[], voids: StairVoid[] = []) {
    const s = new THREE.Shape();
    poly.forEach((p, i) => (i ? s.lineTo(p.x * M, p.y * M) : s.moveTo(p.x * M, p.y * M)));
    s.closePath();
    // Void tangga: lubang di lantai/dak.
    for (const h of voids.length ? voidHoles(poly, voids) : []) {
      const path = new THREE.Path();
      h.forEach((p, i) => (i ? path.lineTo(p.x * M, p.y * M) : path.moveTo(p.x * M, p.y * M)));
      path.closePath();
      s.holes.push(path);
    }
    return s;
  }

  rebuild() {
    this.disposeContent();
    const plan = this.store.plan;
    const cutH = CUT_HEIGHT[this.cut];

    // Tanah kavling; tanpa kavling (sandbox) → bidang tanah di sekitar rumah.
    let lot = plan.lot.polygon.map(([x, y]) => ({ x, y }));
    // Tanpa kavling tapi ada jalan: tanah = kotak sekitar rumah saja, supaya jalan yang lebih rendah tidak tertutup.
    if (lot.length < 3 && plan.road) lot = boundaryPolygon(plan) ?? [];
    if (lot.length < 3) {
      const b = this.bounds(plan);
      const r = b.size / 2 + 500;
      lot = [
        { x: b.cx - r, y: b.cy - r },
        { x: b.cx + r, y: b.cy - r },
        { x: b.cx + r, y: b.cy + r },
        { x: b.cx - r, y: b.cy + r },
      ];
    }
    {
      const g = new THREE.ShapeGeometry(this.shapeOf(lot));
      g.rotateX(-Math.PI / 2);
      const m = new THREE.Mesh(g, this.mats.ground);
      m.position.y = -0.03;
      this.content.add(m);
    }

    this.buildRoad(plan);

    // Lantai bangunan: lantai aktif (bisa diseleksi, ikut potong tembok), lantai di bawahnya utuh (dengan dak sebagai
    // lantai di atasnya), lantai di atasnya hanya bila "Lantai atas" dicentang.
    const root = this.content;
    const act = activeIndex(plan);
    this.activeElev = activeElevation(plan);
    this.handles.position.y = this.activeElev * M;
    this.measureGrp.position.y = this.activeElev * M;
    const storeys = allStoreys(plan);
    const voids = storeys.map((s) => stairVoids(s.plan));
    for (const { storey, index, plan: sp } of storeys) {
      if (index > act && !this.showUpper) continue;
      const g = new THREE.Group();
      g.position.y = storey.elevation * M;
      root.add(g);
      this.content = g;
      try {
        const isActive = index === act;
        this.buildStorey(sp, isActive ? cutH : Infinity, isActive ? this.showSlab : true, isActive ? this.cut === 'full' : true, {
          floor: index > 0 ? voids[index - 1] : [],
          slab: index < storeys.length - 1 ? voids[index] : [],
        });
      } finally {
        this.content = root;
      }
      // Lantai lain tidak bisa dipilih (hanya acuan).
      if (index !== act)
        g.traverse((o) => {
          delete o.userData.sel;
          delete o.userData.baseMat;
        });
    }

    if (!this.framed && (plan.nodes.length || plan.furniture.length)) {
      this.frame();
      this.framed = true;
    }
    this.applySelection();
    this.needsRender = true;
  }

  /** Isi satu lantai (lantai ruangan, tembok & bukaan, perabot, dak/kanopi) ke this.content. */
  private buildStorey(plan: Plan, cutH: number, showSlab: boolean, full: boolean, voids: { floor: StairVoid[]; slab: StairVoid[] } = { floor: [], slab: [] }) {
    // Lantai (berlubang di atas tangga lantai bawah)
    const map = edgeWallMap(plan);
    for (const r of plan.rooms) {
      const inner = roomInnerPolygon(plan, r, map);
      if (inner.length < 3) continue;
      const g = new THREE.ShapeGeometry(this.shapeOf(inner, voids.floor));
      g.rotateX(-Math.PI / 2);
      const mat = r.floor ? this.floorMat(r.floor) : (this.mats[`floor_${r.type}`] ?? this.mats.floor_kamar);
      const m = new THREE.Mesh(g, mat);
      m.userData.baseMat = mat;
      m.position.y = r.floorLevel * M + 0.002;
      this.content.add(this.tag(m, { kind: 'room', id: r.id }));
    }

    // Tembok + bukaan
    for (const w of plan.walls) {
      if (w.kind === 'separator') continue;
      let L: WallLayout;
      try {
        L = wallLayout(plan, w);
      } catch {
        continue;
      }
      if (w.kind === 'fence') {
        this.buildFence(L, cutH);
        for (const o of L.ops) this.buildOpening(L, o, cutH);
        continue;
      }
      const grp = new THREE.Group();
      // Cat dinding: sisi kiri/kanan (relatif A→B) ikut ruangan di sisi itu, atau cat luar bila tidak ada ruangan.
      const sides = roomsOfWall(plan, w.id);
      const sideColor = (s: 'left' | 'right') => {
        const r = sides.find((x) => x.side === s)?.room;
        return r ? r.wallColor : plan.settings.exteriorColor;
      };
      const cL = sideColor('left');
      const cR = sideColor('right');
      // BoxGeometry: +Z lokal = sisi kanan tembok, −Z = sisi kiri (lihat box()).
      const faceMats =
        cL || cR
          ? [this.mats.wall, this.mats.wall, this.mats.wall, this.mats.wall, cR ? this.colorMat(cR, 0.9) : this.mats.wall, cL ? this.colorMat(cL, 0.9) : this.mats.wall]
          : null;
      for (const p of L.pieces) {
        const z0 = L.base + p.z0;
        const z1 = L.base + Math.min(p.z1, cutH);
        if (z1 - z0 < 0.5) continue;
        const piece = this.box(L.a, L.dir, p.u0, p.u1, 0, w.thickness, z0, z1, this.mats.wall);
        if (faceMats) {
          (piece as THREE.Mesh<THREE.BufferGeometry, THREE.Material | THREE.Material[]>).material = faceMats;
          piece.userData.baseMat = faceMats;
        }
        grp.add(this.tag(piece, { kind: 'wall', id: w.id }));
      }
      this.content.add(grp);
      for (const o of L.ops) this.buildOpening(L, o, cutH);
    }

    // Perabot
    for (const f of plan.furniture) this.buildFurniture(f, furnitureBase(plan, f));

    // Dak (bila dicentang) dan kanopi bening (selalu, saat tembok penuh).
    if (full) {
      for (const r of plan.rooms) {
        const poly = roomCenterPolygon(plan, r);
        if (poly.length < 3) continue;
        const z = r.floorLevel + r.ceilingHeight;
        if (r.roof === 'kanopi') {
          this.buildCanopy(r.id, poly, z);
          continue;
        }
        if (r.roof !== 'dak' || !showSlab) continue;
        const g = new THREE.ExtrudeGeometry(this.shapeOf(poly, voids.slab), { depth: plan.settings.slabThickness * M, bevelEnabled: false });
        g.rotateX(-Math.PI / 2);
        const m = new THREE.Mesh(g, this.mats.slab);
        m.userData.baseMat = this.mats.slab;
        m.position.y = z * M;
        this.content.add(this.tag(m, { kind: 'room', id: r.id }));
      }
    }
  }

  private buildOpening(L: WallLayout, o: WallLayout['ops'][number], cutH: number) {
    const { op } = o;
    const sel: Selection = { kind: 'opening', id: op.id };
    const t = L.wall.thickness;
    const base = L.base;
    const sill = Math.max(0, op.sill);
    const head = Math.min(L.height, op.head);
    const top = Math.min(head, cutH);
    const add3 = (m: THREE.Mesh) => this.content.add(this.tag(m, sel));
    const F = 5; // lebar kusen
    if (top > sill) {
      const pick = this.box(L.a, L.dir, o.s, o.e, 0, t + 4, base + sill, base + top, this.pickMat);
      delete pick.userData.baseMat; // jangan ikut disorot saat terpilih
      add3(pick);
    }
    if (op.type === 'bukaan') return;
    if (op.type === 'lekukan') {
      // Ceruk: tembok sudah dilubangi penuh → isi lagi sisa tebalnya. Tonjolan: balok di luar muka tembok.
      if (top <= sill) return;
      const r = recessOf(op);
      const sg = op.swing.side === 'left' ? 1 : -1;
      if (r.mode === 'masuk') {
        const rest = t - r.depth;
        if (rest > 0.1) add3(this.box(L.a, L.dir, o.s, o.e, (-sg * r.depth) / 2, rest, base + sill, base + top, this.mats.wall));
      } else {
        add3(this.box(L.a, L.dir, o.s, o.e, sg * (t / 2 + r.depth / 2), r.depth, base + sill, base + top, this.mats.wall));
      }
      return;
    }
    if (op.type === 'ventilasi') {
      // Jalusi: kusen tipis + bilah horizontal tiap ±4 cm.
      if (top <= sill) return;
      const VF = 4;
      add3(this.box(L.a, L.dir, o.s, o.s + VF, 0, t + 1, base + sill, base + top, this.mats.frame));
      add3(this.box(L.a, L.dir, o.e - VF, o.e, 0, t + 1, base + sill, base + top, this.mats.frame));
      add3(this.box(L.a, L.dir, o.s, o.e, 0, t + 1, base + sill, base + Math.min(top, sill + VF), this.mats.frame));
      if (head <= cutH) add3(this.box(L.a, L.dir, o.s, o.e, 0, t + 1, base + head - VF, base + head, this.mats.frame));
      for (let z = sill + VF + 3; z < Math.min(top, head - VF) - 1; z += 4)
        add3(this.box(L.a, L.dir, o.s + VF, o.e - VF, 0, t * 0.55, base + z, base + z + 1.2, this.mats.vent));
      return;
    }
    if (op.type === 'roster') {
      // Kisi blok roster ±20 cm: rusuk tegak & datar setebal tembok + tonjolan kecil di tengah tiap blok.
      if (top <= sill) return;
      const w = o.e - o.s;
      const hh = head - sill;
      const nx = Math.max(1, Math.round(w / 20));
      const ny = Math.max(1, Math.round(hh / 20));
      const R = 3;
      for (let i = 0; i <= nx; i++) {
        const u = o.s + (w * i) / nx;
        add3(this.box(L.a, L.dir, Math.max(o.s, u - R / 2), Math.min(o.e, u + R / 2), 0, t, base + sill, base + top, this.mats.roster));
      }
      for (let j = 0; j <= ny; j++) {
        const z = sill + (hh * j) / ny;
        const z0 = Math.max(sill, z - R / 2);
        const z1 = Math.min(head, z + R / 2);
        if (z0 < top) add3(this.box(L.a, L.dir, o.s, o.e, 0, t, base + z0, base + Math.min(z1, top), this.mats.roster));
      }
      if (nx * ny <= 600)
        for (let i = 0; i < nx; i++)
          for (let j = 0; j < ny; j++) {
            const uc = o.s + (w * (i + 0.5)) / nx;
            const zc = sill + (hh * (j + 0.5)) / ny;
            const k = Math.min(w / nx, hh / ny) * 0.22;
            if (zc + k <= top) add3(this.box(L.a, L.dir, uc - k, uc + k, 0, t * 0.6, base + zc - k, base + zc + k, this.mats.roster));
          }
      return;
    }
    if (op.type === 'glass_block') {
      if (top > sill) add3(this.box(L.a, L.dir, o.s, o.e, 0, Math.min(8, t), base + sill, base + top, this.mats.glassblock));
      return;
    }
    if (op.type === 'exhaust') {
      // Exhaust fan: bingkai putih, kisi gelap, baling-baling 3 bilah + poros.
      if (top <= sill) return;
      const w = o.e - o.s;
      const hh = head - sill;
      const B = Math.max(1.5, Math.min(3, w / 8, hh / 8));
      const d = t + 2;
      add3(this.box(L.a, L.dir, o.s, o.s + B, 0, d, base + sill, base + top, this.mats.exhaust));
      add3(this.box(L.a, L.dir, o.e - B, o.e, 0, d, base + sill, base + top, this.mats.exhaust));
      add3(this.box(L.a, L.dir, o.s + B, o.e - B, 0, d, base + sill, base + Math.min(top, sill + B), this.mats.exhaust));
      if (head <= cutH) add3(this.box(L.a, L.dir, o.s + B, o.e - B, 0, d, base + head - B, base + head, this.mats.exhaust));
      // Kisi gelap sedikit masuk dari kedua muka; bilah & poros sedikit lebih tebal supaya terlihat dari dalam & luar.
      if (Math.min(head - B, top) > sill + B)
        add3(this.box(L.a, L.dir, o.s + B, o.e - B, 0, Math.max(1, t - 2), base + sill + B, base + Math.min(head - B, top), this.mats.exhaustDark));
      if (head <= cutH) {
        const c = add(L.a, scale(L.dir, (o.s + o.e) / 2));
        const zc = base + sill + hh / 2;
        const r = Math.max(2, Math.min(w, hh) / 2 - B - 1);
        const ang = Math.atan2(L.dir.y, L.dir.x);
        const mk = (g: THREE.BufferGeometry, m: THREE.Material) => {
          const mesh = new THREE.Mesh(g, m);
          mesh.position.copy(P(c.x, c.y, zc));
          mesh.rotation.y = ang;
          mesh.userData.baseMat = m;
          add3(mesh);
        };
        const hub = new THREE.CylinderGeometry(r * 0.25 * M, r * 0.25 * M, (t + 3) * M, 20);
        hub.rotateX(Math.PI / 2);
        mk(hub, this.mats.exhaust);
        for (let i = 0; i < 3; i++) {
          const g = new THREE.BoxGeometry(r * 0.9 * M, r * 0.38 * M, t * M);
          g.translate(r * 0.5 * M, 0, 0);
          g.rotateZ((i * 2 * Math.PI) / 3 + 0.3);
          mk(g, this.mats.exhaustBlade);
        }
      }
      return;
    }
    // Kusen: kiri, kanan, atas (+ bawah untuk jendela). Pintu geser kaca: kusen aluminium.
    const fm = op.type === 'pintu_geser' ? this.mats.alu : this.mats.frame;
    if (top > sill) {
      add3(this.box(L.a, L.dir, o.s, o.s + F, 0, t + 1, base + sill, base + top, fm));
      add3(this.box(L.a, L.dir, o.e - F, o.e, 0, t + 1, base + sill, base + top, fm));
    }
    if (head <= cutH) add3(this.box(L.a, L.dir, o.s, o.e, 0, t + 1, base + head - F, base + head, fm));
    if (op.type === 'jendela') {
      if (sill + F <= cutH) add3(this.box(L.a, L.dir, o.s, o.e, 0, t + 1, base + sill, base + sill + F, this.mats.frame));
      if (top - F > sill + F) add3(this.box(L.a, L.dir, o.s + F, o.e - F, 0, 1, base + sill + F, base + top - F, this.mats.glass));
      return;
    }
    const sg = op.swing.side === 'left' ? 1 : -1;
    // Ventilasi atas menyatu (bovenlicht): ambang tengah + jalusi/kaca di atas daun pintu.
    const lh = leafHead(op);
    if (op.transom && lh < head - 0.5) {
      if (lh <= cutH) add3(this.box(L.a, L.dir, o.s + F, o.e - F, 0, t + 1, base + lh - F, base + lh, fm));
      const tz1 = Math.min(head - F, cutH);
      if (tz1 > lh) {
        if (op.transom.kind === 'kaca') add3(this.box(L.a, L.dir, o.s + F, o.e - F, 0, 1, base + lh, base + tz1, this.mats.glass));
        else
          for (let z = lh + 3; z < tz1 - 1; z += 4)
            add3(this.box(L.a, L.dir, o.s + F, o.e - F, 0, t * 0.55, base + z, base + z + 1.2, this.mats.vent));
      }
    }
    if (op.type === 'pintu_geser_biasa' && Math.round(op.leaves) <= 1) {
      // Model barn: satu daun menggantung di muka tembok, rel atas menjulur ke arah geser.
      const w = o.e - o.s;
      const zTop = Math.min(lh + 3, cutH);
      const toA = op.swing.hinge === 'A';
      if (zTop > sill + 1) add3(this.box(L.a, L.dir, o.s - 3, o.e + 3, sg * (t / 2 + 2.5), 3.5, base + sill + 1, base + zTop, this.mats.leaf));
      if (lh + 8 <= cutH)
        add3(this.box(L.a, L.dir, toA ? o.s - w : o.s - 5, toA ? o.e + 5 : o.e + w, sg * (t / 2 + 2), 2, base + lh + 4, base + lh + 8, this.mats.fenceMetal));
      return;
    }
    if (op.type === 'pintu_geser' || op.type === 'pintu_geser_biasa') {
      // Rel bawah + panel di dua jalur, tertutup (saling tumpang sedikit). Kaca: bingkai aluminium; biasa: daun kayu penuh.
      const solid = op.type === 'pintu_geser_biasa';
      if (sill + 2 <= cutH) add3(this.box(L.a, L.dir, o.s + F, o.e - F, 0, t + 1, base + sill, base + sill + 2, solid ? this.mats.frame : this.mats.alu));
      const pTop = Math.min(lh - F, cutH);
      const z0 = sill + 2;
      if (pTop <= z0) return;
      const k = Math.max(2, Math.min(4, Math.round(op.leaves)));
      const inner = o.e - o.s - 2 * F;
      const ov = Math.min(5, inner / k / 4);
      const pw = (inner + (k - 1) * ov) / k;
      const S = 4; // bingkai panel
      const mid = sg * Math.min(t * 0.2, 3);
      for (let i = 0; i < k; i++) {
        const u0 = o.s + F + i * (pw - ov);
        const u1 = u0 + pw;
        const off = mid + (i % 2 ? 2.2 : -2.2);
        const bx = (a: number, b: number, za: number, zb: number, d: number, m: THREE.Material) => {
          const mesh = this.box(L.a, L.dir, a, b, off, d, base + za, base + zb, m);
          add3(mesh);
        };
        if (solid) {
          bx(u0, u1, z0, pTop, 3.5, this.mats.leaf);
          continue;
        }
        bx(u0, u0 + S, z0, pTop, 3, this.mats.alu);
        bx(u1 - S, u1, z0, pTop, 3, this.mats.alu);
        bx(u0 + S, u1 - S, z0, z0 + 6, 3, this.mats.alu);
        if (lh - F <= cutH) bx(u0 + S, u1 - S, pTop - S, pTop, 3, this.mats.alu);
        bx(u0 + S, u1 - S, z0 + 6, pTop - (lh - F <= cutH ? S : 0), 1, this.mats.glass);
      }
      return;
    }
    // Pintu: daun terbuka 90° ke sisi buka.
    const ns = scale(left(L.dir), sg);
    const leafTop = Math.min(lh - F, cutH);
    if (leafTop <= sill) return;
    const w = o.e - o.s - 2 * F;
    const hinges: { u: number; toward: number; lw: number }[] = [];
    const k = op.type === 'pintu_lipat' ? 2 : Math.max(1, Math.min(2, op.leaves));
    if (k >= 2) hinges.push({ u: o.s + F, toward: 1, lw: w / 2 }, { u: o.e - F, toward: -1, lw: w / 2 });
    else if (op.swing.hinge === 'A') hinges.push({ u: o.s + F, toward: 1, lw: w });
    else hinges.push({ u: o.e - F, toward: -1, lw: w });
    for (const hg of hinges) {
      const hp = add(add(L.a, scale(L.dir, hg.u)), scale(ns, t / 2));
      const off = dot(left(ns), scale(L.dir, hg.toward)) > 0 ? 2 : -2;
      add3(this.box(hp, ns, 0, op.type === 'pintu_lipat' ? Math.min(25, hg.lw) : hg.lw, off, 3.5, base + sill, base + leafTop, this.mats.leaf));
    }
  }

  /**
   * Pagar: tiang tiap ±2 m + isi menurut gaya (jeruji besi, bata bawah + jeruji, bilah kayu).
   * Memakai potongan wallLayout, jadi lubang gerbang/bukaan ikut terpotong.
   */
  private buildFence(L: WallLayout, cutH: number) {
    const w = L.wall;
    const spec = w.fence ?? DEFAULT_FENCE;
    const sel: Selection = { kind: 'wall', id: w.id };
    const add3 = (m: THREE.Mesh) => this.content.add(this.tag(m, sel));
    const t = Math.max(4, w.thickness);
    const base = L.base;
    const metal = this.mats.fenceMetal;
    const wood = this.mats.leaf;
    const postMat = spec.style === 'kayu' ? this.mats.frame : spec.style === 'bata_besi' ? this.mats.wall : metal;
    const postW = spec.style === 'besi' ? Math.min(8, t) : t;
    const plinth = spec.style === 'bata_besi' ? Math.max(0, spec.plinth) : 0;
    const top = (z: number) => Math.min(z, cutH);
    for (const p of L.pieces) {
      const z0 = p.z0;
      const z1 = top(p.z1);
      if (z1 - z0 < 0.5) continue;
      const box = (u0: number, u1: number, depth: number, za: number, zb: number, m: THREE.Material) => {
        if (u1 - u0 > 0.1 && zb - za > 0.1) add3(this.box(L.a, L.dir, u0, u1, 0, depth, base + za, base + zb, m));
      };
      // Tembok bawah (bata + besi)
      const zr0 = Math.max(z0, plinth);
      if (plinth > z0) box(p.u0, p.u1, t, z0, Math.min(z1, plinth), this.mats.wall);
      if (z1 - zr0 < 1) continue;
      if (spec.style === 'kayu') {
        for (let z = zr0 + 2; z + 8 <= z1; z += 11) box(p.u0, p.u1, 2.5, z, z + 8, wood);
      } else {
        // Rangka atas/bawah + jeruji tegak tiap ±12 cm
        box(p.u0, p.u1, 3, zr0, Math.min(z1, zr0 + 4), metal);
        if (p.z1 <= cutH) box(p.u0, p.u1, 3, z1 - 4, z1, metal);
        const n = Math.max(1, Math.round((p.u1 - p.u0) / 12));
        for (let i = 1; i < n; i++) {
          const u = p.u0 + ((p.u1 - p.u0) * i) / n;
          box(u - 0.8, u + 0.8, 1.6, zr0 + 4, z1 - (p.z1 <= cutH ? 4 : 0), metal);
        }
      }
    }
    // Tiang: di kedua ujung dan tiap ±2 m (setinggi pagar penuh, kecuali di lubang bukaan)
    const start = -L.extA;
    const end = L.length + L.extB;
    const nPost = Math.max(1, Math.round((end - start) / 200));
    for (let i = 0; i <= nPost; i++) {
      const u = Math.min(end - postW / 2, Math.max(start + postW / 2, start + ((end - start) * i) / nPost));
      if (L.ops.some((o) => u + postW / 2 > o.s && u - postW / 2 < o.e && o.op.sill < 1)) continue;
      const zt = top(L.height + (spec.style === 'besi' ? 0 : 5));
      if (zt > 0) add3(this.box(L.a, L.dir, u - postW / 2, u + postW / 2, 0, t + (spec.style === 'besi' ? 0 : 2), base, base + zt, postMat));
    }
  }

  /** Jalan menurun: aspal, bahu, talud di batas kavling, marka tengah putus-putus. */
  private buildRoad(plan: Plan) {
    const g = roadGeom(plan);
    if (!g) return;
    const quad = (ps: V3[], mat: THREE.Material, dz = 0) => {
      const geo = new THREE.BufferGeometry();
      const v = ps.map((p) => P(p.x, p.y, p.z + dz));
      geo.setFromPoints([v[0], v[1], v[2], v[0], v[2], v[3]]);
      geo.computeVertexNormals();
      const m = new THREE.Mesh(geo, mat);
      this.content.add(m);
    };
    quad(g.road, this.mats.road);
    if (g.shoulder) quad(g.shoulder, this.mats.shoulder);
    if (g.talud) quad(g.talud, this.mats.talud);
    // Marka putus-putus 150/150 cm, lebar 12 cm, sedikit di atas aspal.
    const [c0, c1] = g.center;
    const total = Math.hypot(c1.x - c0.x, c1.y - c0.y);
    for (let s = 0; s + 150 <= total; s += 300) {
      const p = (k: number, o: number): V3 => {
        const x = c0.x + ((c1.x - c0.x) * k) / total + g.n.x * o;
        const y = c0.y + ((c1.y - c0.y) * k) / total + g.n.y * o;
        return { x, y, z: g.zAt({ x, y }) };
      };
      quad([p(s, -6), p(s + 150, -6), p(s + 150, 6), p(s, 6)], this.mats.marka, 0.6);
    }
  }

  private colorMats = new Map<string, THREE.Material>();
  /** Material warna polos (cache per warna & kekasaran). */
  private colorMat(hex: string, roughness = 0.8): THREE.Material {
    const key = `${hex}|${roughness}`;
    let m = this.colorMats.get(key);
    if (!m) {
      m = new THREE.MeshStandardMaterial({ color: new THREE.Color(hex), roughness, metalness: roughness < 0.5 ? 0.25 : 0 });
      this.colorMats.set(key, m);
    }
    return m;
  }

  private floorMats = new Map<string, THREE.Material>();
  /** Material lantai bertekstur (pola ubin/papan/rumput…) — UV denah dalam meter, diulang per ukuran ubin. */
  private floorMat(fl: FloorFinish): THREE.Material {
    const info = floorMaterialInfo(fl.material);
    const tile = fl.tile > 0 ? fl.tile : info.tile > 0 ? info.tile : 100;
    const key = `${fl.material}|${fl.color}|${tile}`;
    let m = this.floorMats.get(key);
    if (!m) {
      const tex = new THREE.CanvasTexture(floorPattern(fl.material, fl.color));
      tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
      tex.colorSpace = THREE.SRGBColorSpace;
      // Pola kayu/vinyl/paving mewakili 4 × 1 / 2 × 1 ubin.
      const [rx, ry] = fl.material === 'kayu' || fl.material === 'vinyl' ? [4, 1] : fl.material === 'paving' ? [2, 1] : [1, 1];
      tex.repeat.set(1 / ((tile * rx) / 100), 1 / ((tile * ry) / 100));
      m = new THREE.MeshStandardMaterial({ map: tex, roughness: fl.material === 'granit' ? 0.35 : 0.85, side: THREE.DoubleSide });
      this.floorMats.set(key, m);
    }
    return m;
  }

  /**
   * Gambar tampilan 3D saat ini sebagai data URL PNG. Dengan `w`/`h` dirender
   * sementara pada ukuran itu (sudut pandang kamera sama, bidang pandang
   * melebar), lalu kanvas dikembalikan. Null bila tidak ada renderer.
   */
  capture(w?: number, h?: number): string | null {
    if (!this.renderer) return null;
    const c = this.renderer.domElement;
    if (!w || !h) {
      if (!c.clientWidth || !c.clientHeight) return null;
      this.renderer.render(this.scene, this.camera);
      return c.toDataURL('image/png');
    }
    const ratio = this.renderer.getPixelRatio();
    try {
      this.renderer.setPixelRatio(1);
      this.renderer.setSize(w, h, false);
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.renderer.render(this.scene, this.camera);
      return c.toDataURL('image/png');
    } finally {
      this.renderer.setPixelRatio(ratio);
      this.resize();
      this.needsRender = true;
    }
  }

  /** Kanopi bening: lembar tembus cahaya + rangka (gording tiap ±1 m searah sisi pendek). */
  private buildCanopy(roomId: string, poly: V[], z: number) {
    const sel: Selection = { kind: 'room', id: roomId };
    const SHEET = 1;
    const g = new THREE.ExtrudeGeometry(this.shapeOf(poly), { depth: SHEET * M, bevelEnabled: false });
    g.rotateX(-Math.PI / 2);
    const sheet = new THREE.Mesh(g, this.mats.canopy);
    sheet.userData.baseMat = this.mats.canopy;
    sheet.position.y = (z + 6) * M;
    sheet.renderOrder = 2;
    this.content.add(this.tag(sheet, sel));
    const xs = poly.map((p) => p.x);
    const ys = poly.map((p) => p.y);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    // Gording sejajar sisi panjang, berjarak ±100 cm.
    const alongX = x1 - x0 >= y1 - y0;
    const lo = alongX ? y0 : x0;
    const hi = alongX ? y1 : x1;
    const n = Math.max(1, Math.round((hi - lo) / 100));
    for (let i = 0; i <= n; i++) {
      const c = lo + ((hi - lo) * i) / n;
      // potong garis dengan poligon → ruas-ruas di dalam
      const ts: number[] = [];
      for (let k = 0; k < poly.length; k++) {
        const a = poly[k];
        const b = poly[(k + 1) % poly.length];
        const ca = alongX ? a.y : a.x;
        const cb = alongX ? b.y : b.x;
        const cc = Math.min(Math.max(c, lo + 0.5), hi - 0.5);
        if ((ca - cc) * (cb - cc) > 0 || ca === cb) continue;
        const t = (cc - ca) / (cb - ca);
        ts.push(alongX ? a.x + (b.x - a.x) * t : a.y + (b.y - a.y) * t);
      }
      ts.sort((p, q) => p - q);
      for (let k = 0; k + 1 < ts.length; k += 2) {
        const cc = Math.min(Math.max(c, lo + 2), hi - 2);
        const a = alongX ? { x: ts[k], y: cc } : { x: cc, y: ts[k] };
        const dir = alongX ? { x: 1, y: 0 } : { x: 0, y: 1 };
        const bar = this.box(a, dir, 0, ts[k + 1] - ts[k], 0, 4, z, z + 6, this.mats.canopyFrame);
        this.content.add(this.tag(bar, sel));
      }
    }
  }

  private buildFurniture(f: Furniture, base: number) {
    const grp = new THREE.Group();
    const sel: Selection = { kind: 'furniture', id: f.id };
    for (const p of furnitureParts(f)) {
      // Warna pilihan menggantikan bahan utama (mis. cat mobil, kain sofa).
      const painted = f.color && p.mat === PAINT_MAT[f.type];
      const mat = painted ? this.colorMat(f.color!, p.mat === 'cat' ? 0.45 : 0.8) : (this.mats[`furn_${p.mat}`] ?? this.mats.furn_kayu);
      if (p.shape === 'prism' && p.pts) {
        // Poligon diekstrusi: bentuk di (x, y denah), diputar supaya ekstrusi jadi tinggi (three Y).
        const g = new THREE.ExtrudeGeometry(new THREE.Shape(p.pts.map(([x, y]) => new THREE.Vector2(x * M, y * M))), {
          depth: (p.max[2] - p.min[2]) * M,
          bevelEnabled: false,
        });
        g.rotateX(-Math.PI / 2);
        const m = new THREE.Mesh(g, mat);
        m.userData.baseMat = mat;
        m.position.y = p.min[2] * M;
        grp.add(this.tag(m, sel));
        continue;
      }
      const sx = (p.max[0] - p.min[0]) * M;
      const sy = (p.max[1] - p.min[1]) * M;
      const sz = (p.max[2] - p.min[2]) * M;
      // Geometri satuan bersama (kotak / silinder per sumbu), ukuran lewat skala mesh.
      const g = p.shape === 'cyl' ? UNIT_CYL[p.axis] : UNIT_BOX;
      const m = new THREE.Mesh(g, mat);
      m.userData.baseMat = mat;
      m.scale.set(Math.max(1e-4, sx), Math.max(1e-4, sz), Math.max(1e-4, sy)); // three X = x denah, Y = z denah, Z = y denah
      m.position.copy(P((p.min[0] + p.max[0]) / 2, (p.min[1] + p.max[1]) / 2, (p.min[2] + p.max[2]) / 2));
      grp.add(this.tag(m, sel));
    }
    grp.position.copy(P(f.x, f.y, base));
    grp.rotation.y = (f.rotation * Math.PI) / 180;
    this.content.add(grp);
  }

  applySelection() {
    const sel = this.store.selection;
    this.content.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || !m.userData.baseMat) return;
      const s = m.userData.sel as Selection;
      const on = !!sel && !!s && this.store.isSelected(s);
      m.material = on ? this.hiMat : m.userData.baseMat;
    });
    this.updateHandles();
    this.updateMeasure();
    this.needsRender = true;
  }

  private updateHandles() {
    this.handles.clear();
    const sel = this.store.selection;
    if (sel?.kind !== 'opening' || this.store.extra.length) return;
    const plan = this.store.plan;
    const op = getOpening(plan, sel.id);
    const w = op && getWall(plan, op.wallId);
    if (!op || !w) return;
    const L = wallLayout(plan, w);
    const o = L.ops.find((x) => x.op.id === op.id);
    if (!o) return;
    const top = Math.min(op.head, L.height);
    const zm = (op.sill + top) / 2;
    const um = (o.s + o.e) / 2;
    const r = Math.max(5, Math.min(9, (o.e - o.s) / 8, (top - op.sill) / 8));
    const spots: [Edge, number, number][] = [
      ['left', o.s, zm],
      ['right', o.e, zm],
      ['top', um, top],
      ['bottom', um, op.sill],
    ];
    for (const [edge, u, z] of spots) {
      const pos = P(L.a.x + L.dir.x * u, L.a.y + L.dir.y * u, L.base + z);
      const ring = new THREE.Mesh(this.handleGeo, this.handleMats.ring);
      ring.scale.setScalar(r * M);
      ring.position.copy(pos);
      ring.renderOrder = 10;
      const dot = new THREE.Mesh(this.handleGeo, this.handleMats.dot);
      dot.scale.setScalar(r * 0.7 * M);
      dot.position.copy(pos);
      dot.renderOrder = 11;
      ring.userData.edge = edge;
      dot.userData.edge = edge;
      this.handles.add(ring, dot);
    }
  }

  private pickHandle(e: { clientX: number; clientY: number }): Edge | null {
    if (!this.handles.children.length) return null;
    const ray = this.raycast(e);
    const hit = ray?.intersectObjects(this.handles.children, false)[0];
    if (hit) return hit.object.userData.edge as Edge;
    // Toleransi layar: pegangan kecil, terutama di HP.
    if (!this.renderer || !ray) return null;
    const rect = this.renderer.domElement.getBoundingClientRect();
    let best: Edge | null = null;
    let bd = 16;
    for (const h of this.handles.children) {
      const v = h.getWorldPosition(new THREE.Vector3()).project(this.camera);
      const sx = rect.left + ((v.x + 1) / 2) * rect.width;
      const sy = rect.top + ((1 - v.y) / 2) * rect.height;
      const d = Math.hypot(sx - e.clientX, sy - e.clientY);
      if (d < bd && v.z < 1) {
        bd = d;
        best = h.userData.edge as Edge;
      }
    }
    return best;
  }

  // ------------------------------------------------------------ kamera

  private bounds(plan: Plan) {
    const xs = plan.nodes.map((n) => n.x);
    const ys = plan.nodes.map((n) => n.y);
    for (const f of plan.furniture) for (const c of furnitureCorners(f)) (xs.push(c.x), ys.push(c.y));
    if (!xs.length) for (const [x, y] of plan.lot.polygon) (xs.push(x), ys.push(y));
    if (!xs.length) xs.push(0, 1000), ys.push(0, 800);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);
    return { cx: (minX + maxX) / 2, cy: (minY + maxY) / 2, size: Math.max(maxX - minX, maxY - minY, 300) };
  }

  frame() {
    const b = this.bounds(this.store.plan);
    const target = P(b.cx, b.cy, 0);
    this.controls.target.copy(target);
    const d = Math.max(b.size, 900);
    this.camera.position.copy(P(b.cx - d * 0.7, b.cy - d * 0.95, d * 1.0));
    this.camera.up.set(0, 1, 0);
    this.controls.update();
    this.needsRender = true;
  }

  setCamMode(mode: CamMode) {
    const prev = this.camMode;
    this.camMode = mode;
    if (!this.renderer) return;
    const plan = this.store.plan;
    const b = this.bounds(plan);
    if (mode === 'walk') {
      this.controls.enabled = false;
      const sel = this.store.selection;
      const room = (sel?.kind === 'room' && plan.rooms.find((r) => r.id === sel.id)) || plan.rooms.find((r) => r.type !== 'luar') || plan.rooms[0];
      const c = room ? centroid(roomInnerPolygon(plan, room)) : { x: b.cx, y: b.cy };
      this.camera.position.copy(P(c.x, c.y, this.activeElev + (room?.floorLevel ?? 0) + EYE));
      this.yaw = 0;
      this.pitch = 0;
      this.camera.rotation.order = 'YXZ';
      this.camera.rotation.set(0, 0, 0);
    } else {
      this.controls.enabled = true;
      if (mode === 'top') {
        this.controls.target.copy(P(b.cx, b.cy, 0));
        this.camera.position.copy(P(b.cx, b.cy - 0.5, Math.max(b.size, 700) * 1.3));
        this.controls.update();
      } else if (prev !== 'orbit') {
        this.frame();
      }
    }
    this.syncBar();
    this.needsRender = true;
    this.onStateChange?.();
  }

  private eyeFloor(x: number, y: number) {
    return this.activeElev + (roomAtPoint(this.store.plan, { x, y })?.floorLevel ?? 0);
  }

  private updateWalk(dt: number) {
    let f = 0;
    let s = 0;
    if (this.keys.has('w') || this.keys.has('arrowup')) f += 1;
    if (this.keys.has('s') || this.keys.has('arrowdown')) f -= 1;
    if (this.keys.has('d') || this.keys.has('arrowright')) s += 1;
    if (this.keys.has('a') || this.keys.has('arrowleft')) s -= 1;
    f += -this.joyVec.y;
    s += this.joyVec.x;
    if (this.keys.has('q')) this.yaw += dt * 1.6;
    if (this.keys.has('e')) this.yaw -= dt * 1.6;
    const speed = (this.keys.has('shift') ? 2.6 : 1.3) * dt; // m/detik
    if (f || s || this.keys.has('q') || this.keys.has('e')) {
      const fwd = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
      const right = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
      this.camera.position.addScaledVector(fwd, f * speed).addScaledVector(right, s * speed);
      const x = this.camera.position.x / M;
      const y = -this.camera.position.z / M;
      this.camera.position.y = (this.eyeFloor(x, y) + EYE) * M;
      this.needsRender = true;
    }
    this.camera.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
  }

  private tick = () => {
    requestAnimationFrame(this.tick);
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    if (!this.visible || !this.renderer) return;
    // Saat menyeret (perubahan sementara), bangun ulang paling sering tiap ±70 ms; sesudahnya langsung.
    if (this.dirty && (!this.store.busy || now - this.lastRebuild > 70)) {
      this.dirty = false;
      this.lastRebuild = now;
      this.rebuild();
    }
    if (this.camMode === 'walk') this.updateWalk(dt);
    if (this.needsRender) {
      this.needsRender = false;
      this.renderer.render(this.scene, this.camera);
      this.placeMeasureLabels();
    }
  };

  private resize() {
    if (!this.renderer) return;
    const w = this.canvasWrap.clientWidth;
    const h = this.canvasWrap.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.needsRender = true;
  }

  // ------------------------------------------------------------ input

  private onKey(e: KeyboardEvent, down: boolean) {
    if (this.camMode !== 'walk' || !this.visible) return;
    const t = e.target as HTMLElement;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT')) return;
    const k = e.key.toLowerCase();
    if (['w', 'a', 's', 'd', 'q', 'e', 'shift', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) {
      if (down) this.keys.add(k);
      else this.keys.delete(k);
      e.preventDefault();
    }
  }

  private raycast(e: { clientX: number; clientY: number }): THREE.Raycaster | null {
    if (!this.renderer) return null;
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, this.camera);
    return ray;
  }

  private pick(e: { clientX: number; clientY: number }): THREE.Intersection | undefined {
    const ray = this.raycast(e);
    if (!ray) return undefined;
    return ray.intersectObjects(this.content.children, true).find((h) => h.object.userData.sel);
  }

  /** Titik pointer pada bidang tegak tembok: u sepanjang as dari A, z dari dasar tembok (cm). */
  private pointOnWall(e: { clientX: number; clientY: number }, L: WallLayout): { u: number; z: number } | null {
    const ray = this.raycast(e);
    if (!ray) return null;
    const normal = new THREE.Vector3(L.n.x, 0, -L.n.y);
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(normal, P(L.a.x, L.a.y, 0));
    const hit = ray.ray.intersectPlane(plane, new THREE.Vector3());
    if (!hit) return null;
    const x = hit.x / M;
    const y = -hit.z / M;
    return { u: (x - L.a.x) * L.dir.x + (y - L.a.y) * L.dir.y, z: hit.y / M - this.activeElev - L.base };
  }

  /** Pintu & bukaan tanpa daun tetap di lantai; jendela, ventilasi, roster, glass block bisa digeser naik-turun. */
  private static movesVertically = movesVertically;

  private onDown(e: PointerEvent) {
    this.downAt = { x: e.clientX, y: e.clientY };
    if (this.isPasting()) return; // klik = tempel (di onUp); seret tetap memutar kamera
    const edge = this.pickHandle(e);
    const curSel = this.store.selection;
    if (edge && curSel?.kind === 'opening') {
      const plan = this.store.plan;
      const op = getOpening(plan, curSel.id);
      const w = op && getWall(plan, op.wallId);
      const q = w ? this.pointOnWall(e, wallLayout(plan, w)) : null;
      if (op && q) {
        const s0 = openingStartFromA(plan, op);
        const ref = { left: [s0, 0], right: [s0 + op.width, 0], top: [0, op.head], bottom: [0, op.sill], move: [0, 0] }[edge];
        this.drag = { edge, id: op.id, grabU: q.u - ref[0], grabZ: q.z - ref[1], vertical: false, sx: e.clientX, sy: e.clientY, moved: false };
        if (this.controls) this.controls.enabled = false;
        (e.target as Element).setPointerCapture(e.pointerId);
        return;
      }
    }
    const hit = this.pick(e);
    const sel = hit?.object.userData.sel as Selection | undefined;
    // Beberapa objek terpilih: pegang salah satunya untuk menggeser semuanya (Shift+klik = tambah/lepas, bukan seret).
    if (!e.shiftKey && (sel?.kind === 'opening' || sel?.kind === 'furniture') && this.store.extra.length && this.store.isSelected(sel)) {
      if (this.beginGroupDrag(e, sel)) return;
    }
    // Hanya bukaan yang sudah terpilih yang bisa diseret; bukaan lain tetap bisa dipakai untuk orbit kamera.
    const cur = this.store.selection;
    if (sel?.kind === 'opening' && cur?.kind === 'opening' && cur.id === sel.id) {
      const plan = this.store.plan;
      const op = getOpening(plan, sel.id);
      const w = op && getWall(plan, op.wallId);
      if (op && w) {
        const q = this.pointOnWall(e, wallLayout(plan, w));
        if (q) {
          this.drag = {
            edge: 'move',
            id: op.id,
            grabU: q.u - openingStartFromA(plan, op),
            grabZ: q.z - op.sill,
            vertical: View3D.movesVertically(op.type),
            sx: e.clientX,
            sy: e.clientY,
            moved: false,
          };
          if (this.controls) this.controls.enabled = false;
          (e.target as Element).setPointerCapture(e.pointerId);
          this.store.select(sel);
          return;
        }
      }
    }
    if (this.camMode === 'walk') {
      this.looking = { x: e.clientX, y: e.clientY };
      (e.target as Element).setPointerCapture(e.pointerId);
    }
  }

  private onMove(e: PointerEvent) {
    if (this.drag) {
      this.dragMove(e);
      return;
    }
    if (this.gdrag) {
      this.groupMove(e);
      return;
    }
    if (!e.buttons && this.renderer) {
      const s = this.pick(e)?.object.userData.sel as Selection | undefined;
      if (JSON.stringify(s ?? null) !== JSON.stringify(this.hover) || e.altKey !== this.altDown) {
        this.hover = s ?? null;
        this.altDown = e.altKey;
        this.updateMeasure();
      }
      const edge = this.pickHandle(e);
      if (edge) {
        this.renderer.domElement.style.cursor = EDGE_CURSOR[edge];
        return;
      }
      const cur = this.store.selection;
      const grabbable =
        (s?.kind === 'opening' && cur?.kind === 'opening' && cur.id === s.id) ||
        ((s?.kind === 'opening' || s?.kind === 'furniture') && this.store.extra.length > 0 && this.store.isSelected(s));
      this.renderer.domElement.style.cursor = grabbable ? 'grab' : s ? 'pointer' : '';
    }
    if (this.camMode === 'walk' && this.looking) {
      const dx = e.clientX - this.looking.x;
      const dy = e.clientY - this.looking.y;
      this.looking = { x: e.clientX, y: e.clientY };
      this.yaw -= dx * 0.005;
      this.pitch = Math.max(-1.3, Math.min(1.3, this.pitch - dy * 0.005));
      this.needsRender = true;
    }
  }

  private dragMove(e: PointerEvent) {
    const g = this.drag!;
    if (!g.moved) {
      if (Math.hypot(e.clientX - g.sx, e.clientY - g.sy) < 4) return;
      g.moved = true;
      this.store.beginTransient();
      if (this.renderer) this.renderer.domElement.style.cursor = g.edge === 'move' ? 'grabbing' : EDGE_CURSOR[g.edge];
    }
    const plan = this.store.plan;
    const op = getOpening(plan, g.id);
    const w0 = op && getWall(plan, op.wallId);
    if (!op || !w0) return;
    if (g.edge !== 'move') {
      this.resizeMove(e, g.edge, op, wallLayout(plan, w0));
      return;
    }
    let w = w0;
    let L = wallLayout(plan, w);
    let q = this.pointOnWall(e, L);
    // Batas = bentang (tembok segaris yang tersambung lewat pemisah dihitung satu).
    let rb = runBounds(plan, wallRun(plan, w));
    // Diseret jauh melewati ujung bentang → pindah ke tembok lain yang ada di bawah pointer.
    if (!q || q.u < rb.lo - 30 || q.u > rb.hi + 30) {
      const ray = this.raycast(e);
      const other = ray
        ?.intersectObjects(this.content.children, true)
        .map((h) => h.object.userData.sel as Selection | undefined)
        .find((s) => s?.kind === 'wall' && s.id !== w0.id);
      const w2 = other ? getWall(plan, other.id) : undefined;
      if (w2 && w2.kind !== 'separator') {
        const L2 = wallLayout(plan, w2);
        const q2 = this.pointOnWall(e, L2);
        if (q2) {
          w = w2;
          L = L2;
          q = q2;
          rb = runBounds(plan, wallRun(plan, w2));
          g.grabU = op.width / 2; // pegang di tengah bukaan di tembok baru
        }
      }
    }
    if (!q) return;
    const s0 = Math.max(rb.lo, Math.min(rb.hi - op.width, Math.round(q.u - g.grabU)));
    const tmp = { ...op, wallId: w.id, swing: { ...op.swing } };
    setOpeningStartFromA(plan, tmp, s0);
    const patch: Partial<typeof op> = { wallId: w.id, offset: tmp.offset };
    if (g.vertical) {
      const h = op.head - op.sill;
      const sill = Math.max(0, Math.min(L.height - h, Math.round(q.z - g.grabZ)));
      patch.sill = sill;
      patch.head = sill + h;
    }
    // Coba di salinan dulu: bila bertumpuk/melewati ujung, posisi terakhir yang valid dipertahankan.
    const trial = JSON.parse(JSON.stringify(plan));
    if (updateOpening(trial, op.id, patch)) {
      if (!g.vertical) return;
      // Bila geser naik-turun membuat bertumpuk, coba geser mendatar saja.
      const flat = { wallId: patch.wallId, offset: patch.offset };
      if (updateOpening(JSON.parse(JSON.stringify(plan)), op.id, flat)) return;
      this.store.updateTransient((p) => void updateOpening(p, op.id, flat));
      return;
    }
    this.store.updateTransient((p) => void updateOpening(p, op.id, patch));
  }

  /** Seret pegangan: kiri/kanan ubah lebar (tepi seberang diam), atas/bawah ubah ambang atas/bawah. */
  private resizeMove(e: PointerEvent, edge: Exclude<Edge, 'move'>, op: Opening, L: WallLayout) {
    const g = this.drag!;
    const q = this.pointOnWall(e, L);
    if (!q) return;
    const MIN = 10;
    const plan = this.store.plan;
    const s = openingStartFromA(plan, op);
    const eU = s + op.width;
    const patch: Partial<Opening> = {};
    if (edge === 'left' || edge === 'right') {
      const w = getWall(plan, op.wallId);
      const { lo, hi } = w ? runBounds(plan, wallRun(plan, w)) : { lo: L.extA, hi: L.length - L.extB };
      const u = Math.round(q.u - g.grabU);
      const ns = edge === 'left' ? Math.max(lo, Math.min(eU - MIN, u)) : s;
      const ne = edge === 'right' ? Math.min(hi, Math.max(s + MIN, u)) : eU;
      const tmp = { ...op, width: ne - ns, swing: { ...op.swing } };
      setOpeningStartFromA(plan, tmp, ns);
      patch.width = tmp.width;
      patch.offset = tmp.offset;
    } else {
      const z = Math.round(q.z - g.grabZ);
      if (edge === 'top') patch.head = Math.min(L.height, Math.max(op.sill + MIN, z));
      else patch.sill = Math.max(0, Math.min(op.head - MIN, z));
    }
    if (updateOpening(JSON.parse(JSON.stringify(plan)), op.id, patch)) return; // bertumpuk → tahan di ukuran valid terakhir
    this.store.updateTransient((p) => void updateOpening(p, op.id, patch));
  }

  private endDrag(cancel = false) {
    const g = this.drag;
    if (!g) return;
    this.drag = null;
    if (this.controls) this.controls.enabled = this.camMode !== 'walk';
    if (this.renderer) this.renderer.domElement.style.cursor = '';
    if (!g.moved) return;
    if (cancel) this.store.cancelTransient();
    else this.store.endTransient(this.onBeforeDragCommit ?? undefined);
  }

  private onUp(e: PointerEvent) {
    if (this.gdrag) {
      const g = this.gdrag;
      this.endGroupDrag();
      this.downAt = null;
      if (g.moved) this.onDragged?.(`${this.store.picked.length} objek digeser bersama.`);
      else this.store.select(g.pick); // ketuk tanpa menggeser = pilih objek itu saja
      return;
    }
    if (this.drag) {
      const { moved, edge } = this.drag;
      this.endDrag();
      this.downAt = null;
      if (moved) {
        const op = getOpening(this.store.plan, this.store.selection?.id ?? '');
        if (op)
          this.onDragged?.(
            edge === 'move'
              ? `${OPENING_TYPES[op.type].label}: ${Math.round(op.offset)} cm dari sudut, ambang ${Math.round(op.sill)}–${Math.round(op.head)} cm`
              : `${OPENING_TYPES[op.type].label}: lebar ${Math.round(op.width)} cm, tinggi ${Math.round(op.head - op.sill)} cm (ambang ${Math.round(op.sill)}–${Math.round(op.head)})`,
          );
      }
      return;
    }
    this.looking = null;
    const d = this.downAt;
    this.downAt = null;
    if (!d || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 5 || !this.renderer) return;
    // Klik → pilih objek
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, this.camera);
    const hits = ray.intersectObjects(this.content.children, true);
    const hit = hits.find((h) => h.object.userData.sel);
    if (this.isPasting()) {
      // Tembok (atau bukaan di tembok) → tempel bukaan di titik itu; selain itu titik di lantai untuk perabot.
      const sel = hit?.object.userData.sel as Selection | undefined;
      let wallId: string | null = null;
      if (sel?.kind === 'wall') wallId = sel.id;
      else if (sel?.kind === 'opening') wallId = getOpening(this.store.plan, sel.id)?.wallId ?? null;
      let pt = hit?.point ?? null;
      if (!wallId || !pt) {
        const ground = ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -this.activeElev * M), new THREE.Vector3());
        if (!wallId) pt = ground ?? pt;
      }
      if (pt) this.onPaste?.(wallId, { x: pt.x / M, y: -pt.z / M });
      return;
    }
    const picked = hit ? (hit.object.userData.sel as Selection) : null;
    if (e.shiftKey && picked) {
      const multi = this.store.toggle(picked);
      const n = this.store.picked.length;
      if (!multi) toast('Pilih banyak hanya untuk pintu/jendela/bukaan dan perabot.', 'warn');
      else if (n === 2) toast(`${n} objek dipilih. Seret salah satunya untuk menggeser bersama · Shift+klik lagi untuk melepas.`, 'ok');
      return;
    }
    this.store.select(picked);
  }

  // ------------------------------------------------------------ geser beberapa objek

  private beginGroupDrag(e: PointerEvent, sel: { kind: 'opening' | 'furniture'; id: string }): boolean {
    const plan = this.store.plan;
    let wall: WallLayout | null = null;
    let from: { x: number; y: number; z: number } | null = null;
    let floorY = 0;
    let vertical = false;
    if (sel.kind === 'opening') {
      const op = getOpening(plan, sel.id);
      const w = op && getWall(plan, op.wallId);
      if (!op || !w) return false;
      wall = wallLayout(plan, w);
      const q = this.pointOnWall(e, wall);
      if (!q) return false;
      from = { x: q.u, y: 0, z: q.z };
      vertical = movesVertically(op.type);
    } else {
      const f = plan.furniture.find((x) => x.id === sel.id);
      if (!f) return false;
      floorY = this.activeElev + furnitureBase(plan, f);
      const p = this.pointOnFloor(e, floorY);
      if (!p) return false;
      from = { x: p.x, y: p.y, z: 0 };
    }
    this.gdrag = {
      pick: sel,
      wall,
      floorY,
      from,
      start: groupStart(plan, this.store.picked),
      last: { d: { x: 0, y: 0 }, dz: 0 },
      vertical,
      sx: e.clientX,
      sy: e.clientY,
      moved: false,
    };
    if (this.controls) this.controls.enabled = false;
    (e.target as Element).setPointerCapture(e.pointerId);
    return true;
  }

  private pointOnFloor(e: { clientX: number; clientY: number }, z: number): V | null {
    const ray = this.raycast(e);
    const hit = ray?.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -z * M), new THREE.Vector3());
    return hit ? { x: hit.x / M, y: -hit.z / M } : null;
  }

  private groupMove(e: PointerEvent) {
    const g = this.gdrag!;
    if (!g.moved) {
      if (Math.hypot(e.clientX - g.sx, e.clientY - g.sy) < 4) return;
      g.moved = true;
      this.store.beginTransient();
      if (this.renderer) this.renderer.domElement.style.cursor = 'grabbing';
    }
    let target: GroupDelta;
    if (g.wall) {
      const q = this.pointOnWall(e, g.wall);
      if (!q) return;
      const du = q.u - g.from.x;
      target = { d: scale(g.wall.dir, du), dz: g.vertical ? q.z - g.from.z : 0 };
    } else {
      const p = this.pointOnFloor(e, g.floorY);
      if (!p) return;
      target = { d: { x: p.x - g.from.x, y: p.y - g.from.y }, dz: 0 };
    }
    const m = clampGroupMove(this.store.plan, g.start, g.last, target);
    g.last = m;
    this.store.updateTransient((p) => void applyGroupMove(p, g.start, m));
  }

  private endGroupDrag(cancel = false) {
    const g = this.gdrag;
    if (!g) return;
    this.gdrag = null;
    if (this.controls) this.controls.enabled = this.camMode !== 'walk';
    if (this.renderer) this.renderer.domElement.style.cursor = '';
    if (!g.moved) return;
    if (cancel) this.store.cancelTransient();
    else this.store.endTransient(this.onBeforeDragCommit ?? undefined);
  }

  // ------------------------------------------------------------ ukur jarak (Alt)

  private setAlt(on: boolean) {
    if (this.altDown === on) return;
    this.altDown = on;
    this.updateMeasure();
  }

  /** Gambar ulang garis jarak antara pilihan utama dan objek di bawah kursor (bila Alt ditahan). */
  private updateMeasure() {
    for (const c of [...this.measureGrp.children]) {
      this.measureGrp.remove(c);
      (c as THREE.LineSegments).geometry?.dispose();
    }
    this.measureEl.replaceChildren();
    this.measureLabels = [];
    this.needsRender = true;
    const a = this.store.selection;
    const b = this.hover;
    if (!this.altDown || !a || !b || this.drag || this.gdrag || (a.kind === b.kind && a.id === b.id)) return;
    const gaps = measure3d(this.store.plan, a, b);
    const cam = { x: this.camera.position.x / M, y: -this.camera.position.z / M };
    const lines: THREE.Vector3[] = [];
    const guides: THREE.Vector3[] = [];
    const at = (p: P3, g: Gap3) => {
      let x = p.x;
      let y = p.y;
      if (g.face) {
        // Geser ke muka tembok yang menghadap kamera.
        const side = (cam.x - p.x) * g.face.n.x + (cam.y - p.y) * g.face.n.y >= 0 ? 1 : -1;
        x += g.face.n.x * g.face.off * side;
        y += g.face.n.y * g.face.off * side;
      }
      return P(x, y, p.z);
    };
    for (const g of gaps) {
      const A = at(g.a, g);
      const B = at(g.b, g);
      lines.push(A, B);
      for (const [p, q] of g.guides) guides.push(at(p, g), at(q, g));
      const el = document.createElement('span');
      el.textContent = `${fmtCm(g.len)} cm`;
      this.measureEl.appendChild(el);
      this.measureLabels.push({ at: A.clone().add(B).multiplyScalar(0.5), el });
    }
    if (lines.length) {
      const seg = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(lines), this.measureMat);
      seg.renderOrder = 20;
      this.measureGrp.add(seg);
    }
    if (guides.length) {
      const seg = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(guides), this.guideMat);
      seg.computeLineDistances();
      seg.renderOrder = 20;
      this.measureGrp.add(seg);
    }
  }

  /** Letakkan label jarak (HTML) di titik tengah tiap garis pada layar. */
  private placeMeasureLabels() {
    if (!this.measureLabels.length || !this.renderer) return;
    const c = this.renderer.domElement;
    const w = c.clientWidth;
    const h = c.clientHeight;
    for (const { at, el } of this.measureLabels) {
      const v = at.clone().add(this.measureGrp.position).project(this.camera);
      const hide = v.z > 1 || v.z < -1;
      el.style.display = hide ? 'none' : '';
      el.style.left = `${((v.x + 1) / 2) * w}px`;
      el.style.top = `${((1 - v.y) / 2) * h}px`;
    }
  }

  private initJoystick() {
    const knob = this.joy.querySelector<HTMLElement>('.joy-knob')!;
    let id: number | null = null;
    const R = 45;
    const set = (e: PointerEvent) => {
      const r = this.joy.getBoundingClientRect();
      let x = e.clientX - (r.left + r.width / 2);
      let y = e.clientY - (r.top + r.height / 2);
      const l = Math.hypot(x, y);
      if (l > R) {
        x = (x / l) * R;
        y = (y / l) * R;
      }
      knob.style.transform = `translate(${x}px, ${y}px)`;
      this.joyVec = { x: x / R, y: y / R };
      this.needsRender = true;
    };
    this.joy.addEventListener('pointerdown', (e) => {
      id = e.pointerId;
      this.joy.setPointerCapture(e.pointerId);
      set(e);
      e.stopPropagation();
    });
    this.joy.addEventListener('pointermove', (e) => {
      if (e.pointerId === id) set(e);
    });
    const end = (e: PointerEvent) => {
      if (e.pointerId !== id) return;
      id = null;
      knob.style.transform = '';
      this.joyVec = { x: 0, y: 0 };
    };
    this.joy.addEventListener('pointerup', end);
    this.joy.addEventListener('pointercancel', end);
  }
}
