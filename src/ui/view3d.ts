// Tampilan 3D (three.js): tembok berlubang bukaan, lantai, dak opsional, orbit/atas/jalan, potong tembok.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { Furniture, Opening, Plan, Selection } from '../model/types';
import type { Store } from '../model/store';
import { V, add, dot, left, scale } from '../geometry/vec';
import { centroid } from '../geometry/polygon';
import { roomAtPoint, roomCenterPolygon, roomInnerPolygon, edgeWallMap } from '../geometry/rooms';
import { WallLayout, updateOpening, wallLayout } from '../geometry/openings';
import { getOpening, getWall, openingStartFromA, setOpeningStartFromA } from '../geometry/walls';
import { OPENING_TYPES } from '../model/plan';
import { FurnMat, furnitureBase, furnitureCorners, furnitureParts } from '../geometry/furniture';

const M = 0.01; // cm → m
/** Koordinat denah (x timur, y utara, z atas; cm) → three.js (Y atas; m). */
const P = (x: number, y: number, z: number) => new THREE.Vector3(x * M, z * M, -y * M);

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
  private framed = false;
  onStateChange: (() => void) | null = null;
  /** Dipanggil setelah bukaan selesai diseret (untuk notifikasi). */
  onDragged: ((msg: string) => void) | null = null;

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
      </div>
      <div class="joy" hidden><div class="joy-knob"></div></div>
      <div class="v3d-help" hidden>Seret untuk melihat sekeliling · WASD/panah untuk jalan</div>`;
    this.canvasWrap = root.querySelector('.v3d-canvas')!;
    this.joy = root.querySelector('.joy')!;
    try {
      this.renderer = new THREE.WebGLRenderer({ antialias: true });
      this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
      this.canvasWrap.appendChild(this.renderer.domElement);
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
        if (!this.drag) el.style.cursor = '';
      });
      el.addEventListener('pointermove', (e) => this.onMove(e));
      el.addEventListener('pointerup', (e) => this.onUp(e));
      el.addEventListener('pointercancel', () => {
        this.looking = null;
        this.endDrag(true);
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
    this.initJoystick();
    window.addEventListener('keydown', (e) => this.onKey(e, true));
    window.addEventListener('keyup', (e) => this.onKey(e, false));
    window.addEventListener('blur', () => this.keys.clear());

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
      canopyFrame: std(0x6f767c, { roughness: 0.5, metalness: 0.3 }),
      glassblock: std(0xcfe8f5, { transparent: true, opacity: 0.6, roughness: 0.3 }),
      vent: std(0xdedede, { transparent: true, opacity: 0.75 }),
      slab: std(0xbfbcb6, { transparent: true, opacity: 0.85 }),
    };
    for (const [k, c] of Object.entries(FLOOR_COLORS)) this.mats[`floor_${k}`] = std(c, { side: THREE.DoubleSide });
    for (const [k, [c, op]] of Object.entries(FURN_COLORS))
      this.mats[`furn_${k}`] = std(c, op != null ? { transparent: true, opacity: op, roughness: 0.15 } : { roughness: k === 'logam' ? 0.35 : 0.8 });
  }

  // ------------------------------------------------------------ bangun scene

  private disposeContent() {
    this.content.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).geometry.dispose();
    });
    this.content.clear();
  }

  private tag(obj: THREE.Object3D, sel: Selection) {
    obj.userData.sel = sel;
    return obj;
  }

  private box(a: V, dir: V, u0: number, u1: number, off: number, depth: number, z0: number, z1: number, mat: THREE.Material) {
    const g = new THREE.BoxGeometry(Math.max(0.1, u1 - u0) * M, Math.max(0.1, z1 - z0) * M, Math.max(0.1, depth) * M);
    const m = new THREE.Mesh(g, mat);
    const c = add(add(a, scale(dir, (u0 + u1) / 2)), scale(left(dir), off));
    m.position.copy(P(c.x, c.y, (z0 + z1) / 2));
    m.rotation.y = Math.atan2(dir.y, dir.x);
    m.userData.baseMat = mat;
    return m;
  }

  private shapeOf(poly: V[]) {
    const s = new THREE.Shape();
    poly.forEach((p, i) => (i ? s.lineTo(p.x * M, p.y * M) : s.moveTo(p.x * M, p.y * M)));
    s.closePath();
    return s;
  }

  rebuild() {
    this.disposeContent();
    const plan = this.store.plan;
    const cutH = CUT_HEIGHT[this.cut];

    // Tanah kavling; tanpa kavling (sandbox) → bidang tanah di sekitar rumah.
    let lot = plan.lot.polygon.map(([x, y]) => ({ x, y }));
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

    // Lantai
    const map = edgeWallMap(plan);
    for (const r of plan.rooms) {
      const inner = roomInnerPolygon(plan, r, map);
      if (inner.length < 3) continue;
      const g = new THREE.ShapeGeometry(this.shapeOf(inner));
      g.rotateX(-Math.PI / 2);
      const mat = this.mats[`floor_${r.type}`] ?? this.mats.floor_kamar;
      const m = new THREE.Mesh(g, mat);
      m.userData.baseMat = mat;
      m.position.y = r.floorLevel * M + 0.002;
      this.content.add(this.tag(m, { kind: 'room', id: r.id }));
    }

    // Tembok + bukaan
    for (const w of plan.walls) {
      if (w.kind !== 'wall') continue;
      let L: WallLayout;
      try {
        L = wallLayout(plan, w);
      } catch {
        continue;
      }
      const grp = new THREE.Group();
      for (const p of L.pieces) {
        const z0 = L.base + p.z0;
        const z1 = L.base + Math.min(p.z1, cutH);
        if (z1 - z0 < 0.5) continue;
        grp.add(this.tag(this.box(L.a, L.dir, p.u0, p.u1, 0, w.thickness, z0, z1, this.mats.wall), { kind: 'wall', id: w.id }));
      }
      this.content.add(grp);
      for (const o of L.ops) this.buildOpening(L, o, cutH);
    }

    // Perabot
    for (const f of plan.furniture) this.buildFurniture(f, furnitureBase(plan, f));

    // Dak (bila dicentang) dan kanopi bening (selalu, saat tembok penuh).
    if (this.cut === 'full') {
      for (const r of plan.rooms) {
        const poly = roomCenterPolygon(plan, r);
        if (poly.length < 3) continue;
        const z = r.floorLevel + r.ceilingHeight;
        if (r.roof === 'kanopi') {
          this.buildCanopy(r.id, poly, z);
          continue;
        }
        if (r.roof !== 'dak' || !this.showSlab) continue;
        const g = new THREE.ExtrudeGeometry(this.shapeOf(poly), { depth: plan.settings.slabThickness * M, bevelEnabled: false });
        g.rotateX(-Math.PI / 2);
        const m = new THREE.Mesh(g, this.mats.slab);
        m.userData.baseMat = this.mats.slab;
        m.position.y = z * M;
        this.content.add(this.tag(m, { kind: 'room', id: r.id }));
      }
    }

    if (!this.framed && (plan.nodes.length || plan.furniture.length)) {
      this.frame();
      this.framed = true;
    }
    this.applySelection();
    this.needsRender = true;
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
    if (op.type === 'ventilasi') {
      if (top > sill) add3(this.box(L.a, L.dir, o.s, o.e, 0, t * 0.6, base + sill, base + top, this.mats.vent));
      return;
    }
    if (op.type === 'glass_block') {
      if (top > sill) add3(this.box(L.a, L.dir, o.s, o.e, 0, Math.min(8, t), base + sill, base + top, this.mats.glassblock));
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
    if (op.type === 'pintu_geser') {
      // Rel bawah + panel kaca berbingkai aluminium di dua jalur, tertutup (saling tumpang sedikit).
      if (sill + 2 <= cutH) add3(this.box(L.a, L.dir, o.s + F, o.e - F, 0, t + 1, base + sill, base + sill + 2, this.mats.alu));
      const pTop = Math.min(head - F, cutH);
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
        bx(u0, u0 + S, z0, pTop, 3, this.mats.alu);
        bx(u1 - S, u1, z0, pTop, 3, this.mats.alu);
        bx(u0 + S, u1 - S, z0, z0 + 6, 3, this.mats.alu);
        if (head - F <= cutH) bx(u0 + S, u1 - S, pTop - S, pTop, 3, this.mats.alu);
        bx(u0 + S, u1 - S, z0 + 6, pTop - (head - F <= cutH ? S : 0), 1, this.mats.glass);
      }
      return;
    }
    // Pintu: daun terbuka 90° ke sisi buka.
    const ns = scale(left(L.dir), sg);
    const leafTop = Math.min(head - F, cutH);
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
      const sx = (p.max[0] - p.min[0]) * M;
      const sy = (p.max[1] - p.min[1]) * M;
      const sz = (p.max[2] - p.min[2]) * M;
      let g: THREE.BufferGeometry;
      if (p.shape === 'cyl') {
        g = new THREE.CylinderGeometry(0.5, 0.5, 1, 28);
        if (p.axis === 'y') g.rotateX(Math.PI / 2); // sumbu silinder ke arah dalam (y denah = Z three)
        g.scale(sx, sz, sy); // three X = x denah, Y = z denah, Z = y denah
      } else {
        g = new THREE.BoxGeometry(sx, sz, sy);
      }
      const mat = this.mats[`furn_${p.mat}`] ?? this.mats.furn_kayu;
      const m = new THREE.Mesh(g, mat);
      m.userData.baseMat = mat;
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
      const on = !!sel && !!s && s.kind === sel.kind && s.id === sel.id;
      m.material = on ? this.hiMat : m.userData.baseMat;
    });
    this.updateHandles();
    this.needsRender = true;
  }

  private updateHandles() {
    this.handles.clear();
    const sel = this.store.selection;
    if (sel?.kind !== 'opening') return;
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
      const v = h.position.clone().project(this.camera);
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
      this.camera.position.copy(P(c.x, c.y, (room?.floorLevel ?? 0) + EYE));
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
    return roomAtPoint(this.store.plan, { x, y })?.floorLevel ?? 0;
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
    if (this.dirty) {
      this.dirty = false;
      this.rebuild();
    }
    if (this.camMode === 'walk') this.updateWalk(dt);
    if (this.needsRender) {
      this.needsRender = false;
      this.renderer.render(this.scene, this.camera);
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
    return { u: (x - L.a.x) * L.dir.x + (y - L.a.y) * L.dir.y, z: hit.y / M - L.base };
  }

  /** Pintu & bukaan tanpa daun tetap di lantai; jendela, ventilasi, glass block bisa digeser naik-turun. */
  private static movesVertically = (type: string) => type === 'jendela' || type === 'ventilasi' || type === 'glass_block';

  private onDown(e: PointerEvent) {
    this.downAt = { x: e.clientX, y: e.clientY };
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
    if (!e.buttons && this.renderer) {
      const edge = this.pickHandle(e);
      if (edge) {
        this.renderer.domElement.style.cursor = EDGE_CURSOR[edge];
        return;
      }
      const s = this.pick(e)?.object.userData.sel as Selection | undefined;
      const cur = this.store.selection;
      const grabbable = s?.kind === 'opening' && cur?.kind === 'opening' && cur.id === s.id;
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
    // Diseret jauh melewati ujung tembok → pindah ke tembok lain yang ada di bawah pointer.
    if (!q || q.u < -L.extA - 30 || q.u > L.length + L.extB + 30) {
      const ray = this.raycast(e);
      const other = ray
        ?.intersectObjects(this.content.children, true)
        .map((h) => h.object.userData.sel as Selection | undefined)
        .find((s) => s?.kind === 'wall' && s.id !== w0.id);
      const w2 = other ? getWall(plan, other.id) : undefined;
      if (w2 && w2.kind === 'wall') {
        const L2 = wallLayout(plan, w2);
        const q2 = this.pointOnWall(e, L2);
        if (q2) {
          w = w2;
          L = L2;
          q = q2;
          g.grabU = op.width / 2; // pegang di tengah bukaan di tembok baru
        }
      }
    }
    if (!q) return;
    const lo = L.extA;
    const hi = L.length - L.extB;
    const s0 = Math.max(lo, Math.min(hi - op.width, Math.round(q.u - g.grabU)));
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
      const lo = L.extA;
      const hi = L.length - L.extB;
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
    else this.store.endTransient();
  }

  private onUp(e: PointerEvent) {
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
    this.store.select(hit ? (hit.object.userData.sel as Selection) : null);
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
