// Panel properti: ringkasan denah, ruangan, tembok, titik, bukaan.
import type { Compass, FenceStyle, FloorMaterial, Furniture, FurnitureType, Opening, OpeningType, Plan, Road, RoofType, Room, RoomType, Wall } from '../model/types';
import { alongOptions, defaultRoad, gradePct, roadGeom } from '../geometry/road';
import type { ProjectKind } from '../model/projects';
import { type Lands, applyLand } from '../model/lands';
import { landSummary, promptName } from './projectsDialog';
import { FURNITURE, FURNITURE_GROUPS, FURNITURE_TYPE_LIST, PAINT_MAT, paramValue, paramVisible } from '../model/furniture';
import { defaultFurnitureName, getFurniture, normAngle, updateFurniture, furnitureBase } from '../geometry/furniture';
import { isSpiral, spiralLayout, stairInfo, stairVoidBox, stairWc } from '../geometry/stairs';
import { activeIndex, activeStorey, addStorey, deleteStorey, switchStorey } from '../model/storeys';
import { FURN_COLORS } from './view3d';

/** Warna bawaan bahan perabot sebagai #rrggbb (untuk pemilih warna). */
function matHex(mat: string): string {
  const c = (FURN_COLORS as Record<string, [number, number?]>)[mat]?.[0] ?? 0x888888;
  return `#${c.toString(16).padStart(6, '0')}`;
}

/** Ringkasan hitungan tangga: jumlah anak tangga, optrede, antrede, dan cek kenyamanan. */
function stairHint(f: Furniture): string {
  const s = stairInfo(f);
  const c = s.comfort;
  const ok = c >= 58 && c <= 66 && s.rise <= 20 && Math.min(...s.treads) >= 22;
  const treads = [...new Set(s.treads.map((t) => fmtCm(t)))].join(' / ');
  const wc = stairWc(f);
  const wcHtml = wc
    ? `<div class="stat"><span>WC kolong</span><b>${fmtCm(wc.x1 - wc.x0)} × ${fmtCm(wc.y1 - wc.y0)} cm</b></div>
       <div class="stat"><span>Tinggi bebas di pintu / terendah</span><b>${fmtCm(wc.headDoor)} / ${fmtCm(wc.headMin)} cm</b></div>
       <p class="hint">${wc.headDoor >= 190 ? '✓' : '⚠'} Pintu WC idealnya ≥ 190 cm (daun pintu ${fmtCm(wc.door.head)} cm). ${
         wc.headMin < 120 ? 'Bagian terendah cukup untuk kloset/rak saja. ' : ''
       }Naikkan jumlah anak tangga sebelum bordes atau tinggi naik supaya kolong lebih tinggi.</p>`
    : Math.round(paramValue('tangga', f.params, 'kolong')) === 2
      ? '<p class="hint">⚠ Kolong terlalu sempit untuk WC (min ±60 × 60 cm, pintu ≥ 40 cm). Perbesar tapak atau lebar jalur.</p>'
      : '';
  const sp = isSpiral(f) ? spiralLayout(f) : null;
  const spHtml = sp
    ? `<div class="stat"><span>Diameter / lebar injakan</span><b>${fmtCm(2 * sp.R)} / ${fmtCm(sp.R - sp.r)} cm</b></div>
       <p class="hint">Spiral: antrede diukur di garis jalan (±${fmtCm(sp.rw)} cm dari tiang). ${
         sp.R < 70 ? '⚠ Diameter di bawah 140 cm terasa sempit; ' : ''
       }Perbesar sudut putar supaya injakan lebih lebar, atau perkecil supaya tangga lebih curam.</p>`
    : '';
  return `${spHtml}<div class="stat"><span>Anak tangga</span><b>${s.total}${s.stepsBeforeLanding != null ? ` (${s.stepsBeforeLanding} + bordes + ${s.total - 1 - s.stepsBeforeLanding})` : ''}</b></div>
    <div class="stat"><span>Tinggi tiap anak tangga (optrede)</span><b>${fmtCm(s.rise)} cm</b></div>
    <div class="stat"><span>Dalam injakan (antrede)</span><b>${treads} cm</b></div>
    ${wcHtml}
    <p class="hint">${ok ? '✓ Nyaman' : '⚠ Kurang nyaman'}: 2 × optrede + antrede = ${fmtCm(c)} cm (ideal 60–65, optrede ≤ 20, antrede ≥ 22).
    Tinggi perabot = tinggi naik (lantai ke lantai atas). Naik dimulai dari titik biru di sisi depan, panah = arah naik. Perbesar tapak atau ubah bordes bila kurang nyaman.</p>`;
}
import type { Store } from '../model/store';
import type { Editor2D } from './editor2d';
import type { WalkPanel } from './walkPanel';
import { DEFAULT_FENCE, DEFAULT_WALL_COLOR, FENCE_HEIGHT, FENCE_STYLES, FLOOR_MATERIALS, OPENING_TYPES, OPENING_TYPE_LIST, ROOF_TYPES, ROOM_TYPES, defaultRoof, floorMaterialInfo, fmtArea, fmtCm } from '../model/plan';
import { V, left, lerp, norm, round2, sub } from '../geometry/vec';
import { perimeter, polygonArea } from '../geometry/polygon';
import { buildingOutline, fitLotToBuilding, outlineArea } from '../geometry/outline';
import { quadDiagonalsCompass, roomAtPoint, roomEdges, roomHasCollinearEdges, roomInnerPolygon, roomSides, roomsOfWall, wallHeightInfo } from '../geometry/rooms';
import { addOpening, canHaveTransom, leafHead, makeOpening, placeOpeningAt, recessOf, stackedWith, updateOpening } from '../geometry/openings';
import {
  deleteNode,
  deleteWall,
  endCompass,
  getNode,
  getOpening,
  getWall,
  moveNode,
  openingStartFromA,
  setOpeningStartFromA,
  splitWallAtPoint,
  wallEnds,
  wallLength,
  wallsAtNode,
  weld,
} from '../geometry/walls';
import { esc, toast } from './dialogs';
import { newId } from '../model/ids';

const numIn = (f: string, v: number | null | undefined, ph = '') =>
  `<input type="number" inputmode="decimal" step="any" data-f="${f}" value="${v == null ? '' : round2(v)}" placeholder="${esc(ph)}" />`;
const field = (label: string, input: string) => `<label class="field"><span>${label}</span>${input}</label>`;
const parseNum = (s: string) => {
  const v = parseFloat(s.replace(',', '.'));
  return Number.isFinite(v) ? v : null;
};

/** Sisi ruangan sebagai mata angin (arah keluar dari ruangan). */
function sideName(a: V, b: V): string {
  const out = left(norm(sub(b, a)));
  const o = { x: -out.x, y: -out.y };
  if (Math.abs(o.x) >= Math.abs(o.y)) return o.x > 0 ? 'timur' : 'barat';
  return o.y > 0 ? 'utara' : 'selatan';
}

export function deleteSelection(store: Store): void {
  const s = store.selection;
  if (!s) return;
  if (store.extra.length) {
    const all = store.picked;
    const ops = new Set(all.filter((x) => x.kind === 'opening').map((x) => x.id));
    const furn = new Set(all.filter((x) => x.kind === 'furniture').map((x) => x.id));
    store.commit((p) => {
      p.openings = p.openings.filter((o) => !ops.has(o.id));
      p.furniture = p.furniture.filter((f) => !furn.has(f.id));
    });
    store.select(null);
    toast(`${all.length} objek dihapus. Ctrl+Z untuk membatalkan.`, 'ok');
    return;
  }
  store.commit((p) => {
    if (s.kind === 'wall') deleteWall(p, s.id);
    else if (s.kind === 'node') deleteNode(p, s.id);
    else if (s.kind === 'opening') p.openings = p.openings.filter((o) => o.id !== s.id);
    else if (s.kind === 'furniture') p.furniture = p.furniture.filter((f) => f.id !== s.id);
    else if (s.kind === 'room') return 'Ruangan terbentuk dari tembok. Hapus temboknya untuk menghapus ruangan.';
  });
  store.select(null);
}

export class Panel {
  private handlers = new Map<string, (v: string, el: HTMLElement) => void>();

  constructor(
    private el: HTMLElement,
    private store: Store,
    private editor: Editor2D,
    private walk: WalkPanel,
    private ctx: { kind: () => ProjectKind; lands?: Lands; newProjectOnLand?: (landId?: string) => void },
  ) {
    // Panel tidak digambar ulang di tiap gerakan seret; sekali lagi saat seret selesai.
    store.subscribe(() => {
      if (!store.busy) this.render();
    });
    el.addEventListener('change', (e) => {
      const t = e.target as HTMLInputElement;
      const f = t.dataset.f;
      if (f && this.handlers.has(f)) this.handlers.get(f)!(t.type === 'checkbox' ? String(t.checked) : t.value, t);
    });
    el.addEventListener('click', (e) => {
      const t = (e.target as HTMLElement).closest<HTMLElement>('[data-a]');
      if (t && this.handlers.has(`click:${t.dataset.a}`)) this.handlers.get(`click:${t.dataset.a}`)!(t.dataset.v ?? '', t);
    });
  }

  private on(f: string, fn: (v: string, el: HTMLElement) => void) {
    this.handlers.set(f, fn);
  }
  /** Tangga & lantai atas: tinggi naik yang pas sampai lantai atas + keterangan void di dak. */
  private stairToUpper(f: Furniture): string {
    const plan = this.store.plan;
    const i = activeIndex(plan);
    const up = plan.storeys[i + 1];
    if (!up) return '<p class="hint">Tambah lantai di atas: dak di atas tangga otomatis dilubangi (void, atur di pilihan Void).</p>';
    const rise = Math.round(up.elevation - plan.storeys[i].elevation - furnitureBase(plan, f));
    if (Math.abs(rise - f.height) < 0.5)
      return `<p class="hint">✓ Tangga sampai ke ${esc(up.name)}. Garis biru putus-putus = void (lubang dak); ukurannya diatur di pilihan <b>Void</b>.</p>`;
    return `<p class="hint">⚠ Tinggi naik ${fmtCm(f.height)} cm, sedangkan lantai ke ${esc(up.name)} ${fmtCm(rise)} cm. Garis biru putus-putus = void (lubang dak), atur di pilihan <b>Void</b>.</p>
      <button type="button" data-a="stairfit" data-v="${rise}">Samakan tinggi naik: ${fmtCm(rise)} cm</button>`;
  }

  private click(a: string, fn: (v: string, el: HTMLElement) => void) {
    this.handlers.set(`click:${a}`, fn);
  }

  /** Bagian Kavling tetap terbuka setelah menyimpan/memakai tanah. */
  private landsOpen = false;

  /** Tanah tersimpan: simpan kavling ini, pakai tanah lain, atau mulai proyek baru di atasnya. */
  private landsHtml(hasLot: boolean, sandbox: boolean): string {
    const saved = this.ctx.lands?.list() ?? [];
    const rows = saved
      .map(
        (l) => `<div class="land-row">
          <div><b>${esc(l.name)}</b><span class="muted">${esc(landSummary(l))}</span></div>
          <div class="row">
            ${sandbox ? `<button type="button" data-a="landuse" data-v="${l.id}" title="Ganti kavling & jalan denah ini dengan tanah ini">Pakai</button>` : ''}
            <button type="button" data-a="landnew" data-v="land:${l.id}" title="Buat sandbox baru di tanah ini">Proyek baru</button>
            <button type="button" class="icon danger" data-a="landdel" data-v="${l.id}" aria-label="Hapus tanah ${esc(l.name)}">×</button>
          </div>
        </div>`,
      )
      .join('');
    return `
      ${
        hasLot
          ? `<div class="row">
              <button type="button" class="primary" data-a="landsave" title="Simpan bentuk kavling & jalan untuk dipakai proyek lain">Simpan tanah ini</button>
              <button type="button" data-a="landnew" title="Sandbox baru dengan kavling & jalan yang sama, denah kosong">Proyek baru di tanah ini</button>
            </div>`
          : ''
      }
      ${saved.length ? `<div class="land-list"><p class="hint">Tanah tersimpan (bisa dipilih saat membuat sandbox baru):</p>${rows}</div>` : ''}`;
  }

  private bindLands() {
    const lands = this.ctx.lands;
    this.el.querySelector('details[data-lands]')?.addEventListener('toggle', (e) => (this.landsOpen = (e.target as HTMLDetailsElement).open));
    if (!lands) return;
    this.click('landsave', async () => {
      const plan = this.store.plan;
      const name = await promptName('Simpan tanah', plan.meta.name ? `Tanah ${plan.meta.name}` : 'Tanah');
      if (!name) return;
      const exists = lands.list().some((l) => l.name === name.trim());
      if (exists && !confirm(`Tanah "${name}" sudah ada. Timpa dengan kavling ini?`)) return;
      const l = lands.save(name, plan);
      if (!l) return toast('Gagal menyimpan tanah.', 'error');
      this.landsOpen = true;
      this.render();
      toast(`Tanah "${l.name}" disimpan (${landSummary(l)}). Pilih saat membuat sandbox baru.`, 'ok');
    });
    this.click('landnew', (v) => this.ctx.newProjectOnLand?.(v || undefined));
    this.click('landuse', (id) => {
      const l = lands.get(id);
      if (!l) return;
      this.landsOpen = true;
      this.commit((p) => applyLand(p, l));
      toast(`Kavling diganti dengan "${l.name}". Batalkan dengan Undo.`, 'ok');
    });
    this.click('landdel', (id) => {
      const l = lands.get(id);
      if (!l || !confirm(`Hapus tanah tersimpan "${l.name}"? Proyek yang sudah memakainya tidak berubah.`)) return;
      lands.remove(id);
      this.landsOpen = true;
      this.render();
    });
  }

  private roadHtml(plan: Plan): string {
    const r = plan.road;
    if (!r)
      return `<p class="hint">Tampilkan jalan di depan kavling untuk melihat beda tinggi (jalan menurun) di 2D & 3D.</p>
        <div class="row"><button type="button" data-a="roadon">+ Tampilkan jalan</button></div>`;
    const g = roadGeom(plan);
    const sides = (['barat', 'timur', 'utara', 'selatan'] as Compass[])
      .map((s) => `<button type="button" data-a="roadside" data-v="${s}" class="${s === r.side ? 'on' : ''}">${s}</button>`)
      .join('');
    const downs = alongOptions(r.side)
      .map((s) => `<button type="button" data-a="roaddown" data-v="${s}" class="${s === r.downTo ? 'on' : ''}">ke ${s}</button>`)
      .join('');
    let info = '<p class="hint">Belum ada kavling/denah untuk menempatkan jalan.</p>';
    if (g) {
      const name = (p: V) => {
        const d = sub(p, g.mid);
        return Math.abs(d.x) >= Math.abs(d.y) ? (d.x < 0 ? 'barat' : 'timur') : d.y < 0 ? 'selatan' : 'utara';
      };
      const sgn = (z: number) => `${z > 0 ? '+' : z < 0 ? '−' : '±'}${fmtCm(Math.abs(z))}`;
      const L = Math.hypot(g.b.x - g.a.x, g.b.y - g.a.y);
      info = `<div class="stat"><span>Jalan di depan ujung ${name(g.a)}</span><b>${sgn(g.edgeZ[0])} cm</b></div>
        <div class="stat"><span>Jalan di depan ujung ${name(g.b)}</span><b>${sgn(g.edgeZ[1])} cm</b></div>
        <p class="hint">Relatif lantai dalam (0). Beda ${fmtCm(Math.abs(g.edgeZ[0] - g.edgeZ[1]))} cm sepanjang sisi kavling ${fmtCm(L)} cm.
        Kemiringan ${fmtCm(r.slope)}° = ${fmtCm(gradePct(r.slope))}%. Talud ditampilkan di batas kavling bila jalan lebih rendah.</p>`;
    }
    return `
      <div class="field"><span>Jalan di sisi</span><div class="seg">${sides}</div></div>
      <div class="field"><span>Jalan menurun</span><div class="seg">${downs}</div></div>
      <div class="row">
        ${field('Kemiringan (°)', numIn('roadslope', r.slope))}
        ${field('atau (%)', numIn('roadpct', Math.round(gradePct(r.slope) * 100) / 100))}
      </div>
      ${field('Tinggi jalan di depan tengah kavling (cm, relatif lantai; minus = lebih rendah)', numIn('roadlvl', r.level))}
      <div class="row">
        ${field('Lebar jalan (cm)', numIn('roadw', r.width))}
        ${field('Bahu/selokan (cm)', numIn('roadgap', r.gap))}
      </div>
      ${info}
      <div class="row"><button type="button" class="danger" data-a="roadoff">Sembunyikan jalan</button></div>`;
  }

  private bindRoad(plan: Plan) {
    const setRoad = (patch: Partial<Road>) => this.commit((p) => void (p.road = { ...(p.road ?? defaultRoad()), ...patch }));
    this.click('roadon', () => this.commit((p) => void (p.road = defaultRoad())));
    this.click('roadoff', () => this.commit((p) => void (p.road = null)));
    this.click('roadside', (v) => {
      const side = v as Compass;
      const opts = alongOptions(side);
      setRoad({ side, downTo: opts.includes(plan.road?.downTo ?? opts[0]) ? plan.road!.downTo : opts[0] });
    });
    this.click('roaddown', (v) => setRoad({ downTo: v as Compass }));
    const num = (key: string, fn: (n: number) => Partial<Road> | null) =>
      this.on(key, (v) => {
        const n = parseNum(v);
        if (n == null) return;
        const patch = fn(n);
        if (patch) setRoad(patch);
      });
    num('roadslope', (n) => (n >= 0 && n <= 45 ? { slope: n } : null));
    num('roadpct', (n) => (n >= 0 && n <= 100 ? { slope: Math.round(((Math.atan(n / 100) * 180) / Math.PI) * 100) / 100 } : null));
    num('roadlvl', (n) => ({ level: n }));
    num('roadw', (n) => (n > 0 ? { width: n } : null));
    num('roadgap', (n) => (n >= 0 ? { gap: n } : null));
  }

  /** Salin pilihan lalu masuk mode tempel (ketuk tembok/denah tujuan). */
  private copyAndPaste() {
    const c = this.editor.copySelection();
    if (!c) return;
    this.editor.setTool('paste');
    toast(`Disalin: ${c.label}. Ketuk ${c.kind === 'openings' ? 'tembok' : 'denah'} tujuan untuk menempel (bisa berkali-kali).`, 'ok');
  }

  private commit(fn: (p: Plan) => void | string | null) {
    const err = this.store.commit(fn);
    if (err) {
      toast(err, 'error');
      this.render();
    }
  }

  render() {
    this.handlers.clear();
    if (this.editor.tool === 'walk') {
      this.walk.render(this.el);
      return;
    }
    const s = this.store.selection;
    const plan = this.store.plan;
    if (this.store.extra.length) return this.renderMulti(plan);
    if (s?.kind === 'room') {
      const r = plan.rooms.find((x) => x.id === s.id);
      if (r) return this.renderRoom(plan, r);
    }
    if (s?.kind === 'wall') {
      const w = getWall(plan, s.id);
      if (w) return this.renderWall(plan, w);
    }
    if (s?.kind === 'node') {
      const n = getNode(plan, s.id);
      if (n) return this.renderNode(plan, n.id);
    }
    if (s?.kind === 'opening') {
      const o = getOpening(plan, s.id);
      if (o) return this.renderOpening(plan, o);
    }
    if (s?.kind === 'furniture') {
      const f = getFurniture(plan, s.id);
      if (f) return this.renderFurniture(plan, f);
    }
    this.renderOverview(plan);
  }

  // ------------------------------------------------------------ banyak pilihan

  private renderMulti(plan: Plan) {
    const rows = this.store.picked
      .map((x, i) => {
        let name = '';
        let info = '';
        if (x.kind === 'opening') {
          const o = getOpening(plan, x.id);
          if (!o) return '';
          name = OPENING_TYPES[o.type].label;
          info = `${fmtCm(o.width)} × ${fmtCm(o.head - o.sill)} cm · ambang ${fmtCm(o.sill)}`;
        } else if (x.kind === 'furniture') {
          const f = getFurniture(plan, x.id);
          if (!f) return '';
          name = f.name;
          info = `${fmtCm(f.width)} × ${fmtCm(f.depth)} cm`;
        }
        return `<div class="multi-row"><button type="button" class="list-item" data-a="mone" data-v="${x.kind}:${x.id}" title="Pilih ini saja"><span>${esc(name)}${i === 0 ? ' <small>(utama)</small>' : ''}</span><small>${info}</small></button>` +
          `<button type="button" class="icon" data-a="moff" data-v="${x.kind}:${x.id}" aria-label="Lepas ${esc(name)} dari pilihan">×</button></div>`;
      })
      .join('');
    this.el.innerHTML = `
      <h2>${this.store.picked.length} objek dipilih</h2>
      <div class="multi-list">${rows}</div>
      <p class="hint">Seret salah satu objek (di 2D atau 3D) untuk menggeser semuanya bersama. Pintu/jendela bergeser sepanjang temboknya masing-masing; di 3D jendela/ventilasi juga bisa naik-turun. Shift+klik untuk menambah/melepas. Tahan Alt sambil mengarahkan kursor untuk melihat jarak dari objek utama.</p>
      <div class="row"><button type="button" data-a="mclear">Lepas pilihan</button><button type="button" class="danger" data-a="mdel">Hapus semua</button></div>`;
    const parse = (v: string) => {
      const [kind, id] = v.split(':');
      return { kind: kind as 'opening' | 'furniture', id };
    };
    this.click('mone', (v) => this.store.select(parse(v)));
    this.click('moff', (v) => this.store.toggle(parse(v)));
    this.click('mclear', () => this.store.select(null));
    this.click('mdel', () => deleteSelection(this.store));
  }

  // ------------------------------------------------------------ ringkasan

  private renderOverview(plan: Plan) {
    const total = plan.rooms.length;
    const done = plan.rooms.filter((r) => r.measured).length;
    const pct = total ? Math.round((done / total) * 100) : 0;
    const rows = plan.rooms
      .map((r) => {
        const a = polygonArea(roomInnerPolygon(plan, r));
        return `<button type="button" class="list-item ${r.measured ? 'measured' : ''}" data-a="room" data-v="${r.id}">
          <span>${r.measured ? '✓ ' : ''}${esc(r.name)}</span><span class="muted">${fmtArea(a)} m²</span></button>`;
      })
      .join('');
    // Semua proyek bebas mengatur kavling (dulu proyek utama terkunci ke kavling bawaan).
    const sandbox = true;
    const lp = plan.lot.polygon;
    const lot = lp
      .map(
        ([x, y], i) =>
          `<div class="row lot-row"><span class="idx">${i + 1}</span>
          <label class="mini">x <input type="number" inputmode="decimal" step="any" data-f="lotx" data-i="${i}" value="${round2(x)}"/></label>
          <label class="mini">y <input type="number" inputmode="decimal" step="any" data-f="loty" data-i="${i}" value="${round2(y)}"/></label>
          ${sandbox && lp.length > 3 ? `<button type="button" class="icon" data-a="lotdel" data-v="${i}" aria-label="Hapus titik ${i + 1}">×</button>` : ''}</div>`,
      )
      .join('');
    const xs = lp.map((p) => p[0]);
    const ys = lp.map((p) => p[1]);
    const lotW = xs.length ? Math.max(...xs) - Math.min(...xs) : 1000;
    const lotD = ys.length ? Math.max(...ys) - Math.min(...ys) : 800;
    const lotHtml = sandbox
      ? `<p class="hint">${lp.length >= 3 ? `Kavling ${lp.length} titik.` : 'Tanpa kavling: gambar bebas di mana saja.'} Buat persegi panjang cepat, atau ubah titik satu per satu.</p>
        <div class="row">
          ${field('Lebar x (cm)', numIn('lotw', lotW))}
          ${field('Dalam y (cm)', numIn('lotd', lotD))}
        </div>
        <div class="row">
          <button type="button" data-a="lotrect">Pakai persegi panjang</button>
          ${lp.length ? '<button type="button" data-a="lotnone">Tanpa kavling</button>' : ''}
        </div>
        ${lot}
        ${lp.length >= 3 ? '<div class="row"><button type="button" data-a="lotadd">+ Titik kavling</button></div>' : ''}`
      : `<p class="hint">Garis depan miring x = y / 7,5. Ubah titik 2–3 setelah tembok timur diukur.</p>${lot}`;
    // Luas kavling vs tapak bangunan, dan tombol menyesuaikan kavling dengan bangunan.
    const outline = buildingOutline(plan);
    const lotArea = lp.length >= 3 ? polygonArea(lp.map(([x, y]) => ({ x, y }))) : 0;
    const fitHtml = `
      ${lp.length >= 3 ? `<div class="stat"><span>Luas kavling</span><b>${fmtArea(lotArea)} m²</b></div>` : ''}
      ${outline ? `<div class="stat"><span>Luas tapak bangunan (muka luar tembok)</span><b>${fmtArea(outlineArea(outline))} m²</b></div>` : ''}
      ${
        outline
          ? `<p class="hint">Kavling bisa disamakan dengan garis luar bangunan (semua ruangan termasuk teras/carport), ditambah jarak di sekeliling bila perlu.</p>
             <div class="row">${field('Jarak tambahan (cm)', numIn('lotmargin', plan.lot.follow?.margin ?? 0))}</div>
             <label class="check"><input type="checkbox" data-f="lotfollow" ${plan.lot.follow ? 'checked' : ''}/> Ikuti bangunan otomatis (kavling berubah tiap denah diubah)</label>
             ${plan.lot.follow ? '' : '<div class="row"><button type="button" data-a="lotfit">Sesuaikan kavling dengan bangunan</button></div>'}`
          : ''
      }`;
    const furnRows = plan.furniture
      .map((f) => {
        const r = roomAtPoint(plan, f);
        return `<button type="button" class="list-item" data-a="furn" data-v="${f.id}">
          <span>${esc(f.name)}</span><span class="muted">${fmtCm(f.width)}×${fmtCm(f.depth)}${r ? ` · ${esc(r.name)}` : ''}</span></button>`;
      })
      .join('');
    this.el.innerHTML = `
      <h2>Denah</h2>
      <div class="progress-box">
        <div class="bar"><i style="width:${pct}%"></i></div>
        <b>${done} dari ${total}</b> ruangan sudah diukur
      </div>
      <div class="list">${rows || '<p class="hint">Belum ada ruangan. Klik <b>Ruangan</b> di bilah alat untuk membuat ruangan dari ukuran, atau pakai <b>Tembok</b> / <b>Ukur keliling</b>.</p>'}</div>
      <details ${plan.furniture.length ? 'open' : ''}>
        <summary>Perabot (${plan.furniture.length})</summary>
        <div class="list">${furnRows || '<p class="hint">Belum ada. Pakai alat <b>Perabot</b> lalu ketuk denah.</p>'}</div>
      </details>
      <details>
        <summary>Pengaturan</summary>
        ${field('Tinggi plafon default (cm)', numIn('ceil', plan.settings.defaultCeilingHeight))}
        ${field('Tebal dak (cm)', numIn('slab', plan.settings.slabThickness))}
        ${field('Tebal tembok default (cm)', numIn('wt', plan.settings.defaultWallThickness))}
        <div class="row">
          ${field('Cat dinding luar', `<input type="color" data-f="extcolor" value="${plan.settings.exteriorColor ?? DEFAULT_WALL_COLOR}" />`)}
          ${plan.settings.exteriorColor ? '<button type="button" data-a="extreset">Cat bawaan</button>' : ''}
        </div>
        ${field('Catatan denah', `<textarea data-f="notes" rows="3">${esc(plan.meta.notes)}</textarea>`)}
      </details>
      <details ${plan.storeys.length > 1 ? 'open' : ''}>
        <summary>Lantai (${plan.storeys.length})</summary>
        <p class="hint">Lantai yang sedang diedit dipilih lewat tab di toolbar. Ketinggian = permukaan lantai itu relatif lantai 1 (cm). Di 2D, tembok lantai di bawahnya tampil samar sebagai acuan.</p>
        ${plan.storeys
          .map(
            (s, i) => `<div class="row storey-row">
              <input type="text" data-f="stname" data-i="${i}" value="${esc(s.name)}" aria-label="Nama lantai ${i + 1}" />
              <label class="mini">+ <input type="number" inputmode="decimal" step="any" data-f="stelev" data-i="${i}" value="${round2(s.elevation)}" ${i === 0 ? 'disabled' : ''} /> cm</label>
              ${plan.storeys.length > 1 && i > 0 ? `<button type="button" class="icon danger" data-a="stdel" data-v="${s.id}" aria-label="Hapus ${esc(s.name)}">×</button>` : ''}
            </div>`,
          )
          .join('')}
        <div class="row">
          <button type="button" data-a="stadd" data-v="copy">+ Lantai (salin tembok)</button>
          <button type="button" data-a="stadd" data-v="empty">+ Lantai kosong</button>
        </div>
      </details>
      <details ${this.landsOpen ? 'open' : ''} data-lands>
        <summary>Kavling (cm)</summary>
        ${this.landsHtml(lp.length >= 3, sandbox)}
        ${fitHtml}
        ${plan.lot.follow ? '<p class="hint">Titik kavling dihitung otomatis dari bangunan. Matikan <b>Ikuti bangunan otomatis</b> untuk mengubahnya manual.</p>' : lotHtml}
      </details>
      <details ${plan.road ? 'open' : ''}>
        <summary>Jalan (simulasi)</summary>
        ${this.roadHtml(plan)}
      </details>`;
    this.bindRoad(plan);
    this.bindLands();
    this.click('room', (id) => this.store.select({ kind: 'room', id }));
    this.click('furn', (id) => this.store.select({ kind: 'furniture', id }));
    this.click('lotrect', () => {
      const w = parseNum(this.el.querySelector<HTMLInputElement>('[data-f="lotw"]')?.value ?? '');
      const d = parseNum(this.el.querySelector<HTMLInputElement>('[data-f="lotd"]')?.value ?? '');
      if (!(w != null && d != null && w > 0 && d > 0)) return toast('Isi lebar dan dalam kavling.', 'warn');
      const x0 = xs.length ? Math.min(...xs) : 0;
      const y0 = ys.length ? Math.min(...ys) : 0;
      this.commit((p) => {
        p.lot.polygon = [
          [x0, y0],
          [x0 + w, y0],
          [x0 + w, y0 + d],
          [x0, y0 + d],
        ];
      });
    });
    this.click('lotnone', () => this.commit((p) => void (p.lot.polygon = [])));
    this.on('lotfollow', (v) => {
      const m = Math.max(0, parseNum(this.el.querySelector<HTMLInputElement>('[data-f="lotmargin"]')?.value ?? '0') ?? 0);
      this.commit((p) => {
        p.lot.follow = v === 'true' ? { margin: m } : null;
        if (p.lot.follow && !fitLotToBuilding(p, m)) return 'Belum ada ruangan untuk dijadikan acuan kavling.';
      });
    });
    this.on('lotmargin', (v) => {
      const m = parseNum(v);
      if (m == null || m < 0 || !this.store.plan.lot.follow) return;
      this.commit((p) => void (p.lot.follow = { margin: m }));
    });
    this.click('lotfit', () => {
      const m = parseNum(this.el.querySelector<HTMLInputElement>('[data-f="lotmargin"]')?.value ?? '0') ?? 0;
      const poly = buildingOutline(this.store.plan, Math.max(0, m));
      if (!poly) return toast('Belum ada ruangan untuk dijadikan acuan kavling.', 'warn');
      this.commit((p) => void (p.lot.polygon = poly.map((q) => [round2(q.x), round2(q.y)] as [number, number])));
      toast(`Kavling disesuaikan: ${poly.length} titik, ${fmtArea(polygonArea(poly))} m². Batalkan dengan Undo.`, 'ok');
    });
    this.click('lotdel', (v) => this.commit((p) => void p.lot.polygon.splice(Number(v), 1)));
    this.click('lotadd', () =>
      this.commit((p) => {
        const a = p.lot.polygon[p.lot.polygon.length - 1];
        const b = p.lot.polygon[0];
        p.lot.polygon.push([round2((a[0] + b[0]) / 2), round2((a[1] + b[1]) / 2)]);
      }),
    );
    this.on('ceil', (v) => this.commit((p) => void (p.settings.defaultCeilingHeight = parseNum(v) ?? p.settings.defaultCeilingHeight)));
    this.on('slab', (v) => this.commit((p) => void (p.settings.slabThickness = parseNum(v) ?? p.settings.slabThickness)));
    this.on('stname', (v, el) => {
      const i = Number(el.dataset.i);
      if (v.trim()) this.commit((p) => void (p.storeys[i].name = v.trim()));
    });
    this.on('stelev', (v, el) => {
      const i = Number(el.dataset.i);
      const n = parseNum(v);
      if (n != null && i > 0) this.commit((p) => void (p.storeys[i].elevation = n));
    });
    this.click('stdel', (id) => {
      const s = plan.storeys.find((x) => x.id === id);
      if (!s || !confirm(`Hapus ${s.name} beserta semua isinya? Bisa di-undo.`)) return;
      this.store.select(null);
      this.commit((p) => deleteStorey(p, id));
    });
    this.click('stadd', (v) => {
      this.store.select(null);
      this.commit((p) => switchStorey(p, addStorey(p, { copyWalls: v === 'copy' })));
      toast(`${activeStorey(this.store.plan).name} dibuat dan sedang diedit.`, 'ok');
    });
    this.on('extcolor', (v) => this.commit((p) => void (p.settings.exteriorColor = v)));
    this.click('extreset', () => this.commit((p) => void delete p.settings.exteriorColor));
    this.on('wt', (v) => {
      this.commit((p) => void (p.settings.defaultWallThickness = parseNum(v) ?? p.settings.defaultWallThickness));
      this.editor.thickness = this.store.plan.settings.defaultWallThickness;
    });
    this.on('notes', (v) => this.commit((p) => void (p.meta.notes = v)));
    const lotSet = (axis: 0 | 1) => (v: string, el: HTMLElement) => {
      const i = Number(el.dataset.i);
      const n = parseNum(v);
      if (n == null) return;
      this.commit((p) => void (p.lot.polygon[i][axis] = n));
    };
    this.on('lotx', lotSet(0));
    this.on('loty', lotSet(1));
  }

  // ------------------------------------------------------------ ruangan

  private renderRoom(plan: Plan, r: Room) {
    const inner = roomInnerPolygon(plan, r);
    const area = polygonArea(inner);
    const sides = roomSides(plan, r);
    // Sisi segaris yang digabung: diagonal dihitung dari sudut sungguhan (4 sisi = segi empat).
    const diag = quadDiagonalsCompass(sides.length === 4 ? sides.map((s) => s.innerA) : inner);
    const canMerge = roomHasCollinearEdges(plan, r);
    const md = r.measuredDiagonals ?? [null, null];
    const typeOpts = ROOM_TYPES.map((t) => `<option value="${t.value}" ${t.value === r.type ? 'selected' : ''}>${t.label}</option>`).join('');
    const edgeRows = sides
      .filter((s) => s.wallIds.length)
      .map(
        (s) =>
          `<button type="button" class="list-item" data-a="edge" data-v="${s.wallIds[0]}">
            <span>Sisi ${sideName(s.innerA, s.innerB)}${s.edges.length > 1 ? ` <span class="muted">(${s.edges.map((e) => fmtCm(e.length)).join(' + ')})</span>` : ''}</span><span><b>${fmtCm(s.length)}</b> cm ✎</span></button>`,
      )
      .join('');
    const splitHtml = canMerge
      ? `<div class="field"><span>Sisi segaris (terpotong sambungan tembok)</span>
          <div class="seg">
            <button type="button" data-a="split" data-v="0" class="${r.splitSides ? '' : 'on'}">Gabung</button>
            <button type="button" data-a="split" data-v="1" class="${r.splitSides ? 'on' : ''}">Pisah per tembok</button>
          </div></div>`
      : '';
    const diagHtml = diag
      ? `<div class="field"><span>Diagonal (cm) — hitungan vs ukur</span>
          <div class="row">
            <label class="mini">BD→TL <input type="number" inputmode="decimal" step="any" data-f="d0" value="${md[0] ?? ''}" placeholder="${fmtCm(diag[0])}"/></label>
            <label class="mini">TG→BL <input type="number" inputmode="decimal" step="any" data-f="d1" value="${md[1] ?? ''}" placeholder="${fmtCm(diag[1])}"/></label>
          </div>
          <p class="hint">Hitungan: ${fmtCm(diag[0])} dan ${fmtCm(diag[1])}${
            md[0] != null || md[1] != null
              ? ` · selisih: ${md[0] != null ? fmtCm(md[0] - diag[0]) : '–'} / ${md[1] != null ? fmtCm(md[1] - diag[1]) : '–'} cm`
              : ''
          }</p></div>`
      : '';
    this.el.innerHTML = `
      <h2>Ruangan</h2>
      ${field('Nama', `<input type="text" data-f="name" value="${esc(r.name)}" />`)}
      ${field('Jenis', `<select data-f="type">${typeOpts}</select>`)}
      <div class="stat"><span>Luas bersih</span><b>${fmtArea(area)} m²</b></div>
      <div class="stat"><span>Keliling dalam</span><b>${fmtCm(perimeter(inner))} cm</b></div>
      ${field(r.roof === 'kanopi' ? 'Tinggi kanopi (cm)' : 'Tinggi plafon (cm)', numIn('ceil', r.ceilingHeight))}
      <div class="field"><span>Atap / penutup atas</span>
        <div class="seg">${ROOF_TYPES.map((t) => `<button type="button" data-a="roof" data-v="${t.value}" class="${t.value === r.roof ? 'on' : ''}">${t.label}</button>`).join('')}</div>
      </div>
      ${r.roof === 'kanopi' ? '<p class="hint">Kanopi bening (polikarbonat/kaca) dipasang setinggi angka di atas. Untuk sebagian ruangan saja: pisahkan dulu dengan alat Tembok → Pemisah (tanpa tembok), lalu atur atap bagian itu.</p>' : ''}
      ${field('Level lantai (cm, relatif lantai dalam)', numIn('floor', r.floorLevel))}
      <h3>Lantai & cat</h3>
      ${field(
        'Lantai',
        `<select data-f="floormat"><option value="">Bawaan (warna jenis ruangan)</option>${FLOOR_MATERIALS.map(
          (m) => `<option value="${m.value}" ${r.floor?.material === m.value ? 'selected' : ''}>${m.label}</option>`,
        ).join('')}</select>`,
      )}
      ${
        r.floor
          ? `<div class="row">
              ${field('Warna lantai', `<input type="color" data-f="floorcolor" value="${r.floor.color}" />`)}
              ${floorMaterialInfo(r.floor.material).tile > 0 ? field('Ukuran ubin/papan (cm)', numIn('floortile', r.floor.tile)) : ''}
            </div>`
          : ''
      }
      <div class="row">
        ${field('Cat dinding dalam', `<input type="color" data-f="wallcolor" value="${r.wallColor ?? DEFAULT_WALL_COLOR}" />`)}
        ${r.wallColor ? '<button type="button" data-a="wallcolorreset">Cat bawaan</button>' : ''}
      </div>
      <label class="check big"><input type="checkbox" data-f="measured" ${r.measured ? 'checked' : ''}/> Sudah diukur</label>
      <h3>Ukuran sisi dalam</h3>
      <p class="hint">Ketuk untuk mengetik panjang baru (plester ke plester).</p>
      ${splitHtml}
      <div class="list">${edgeRows}</div>
      ${diagHtml}
      ${field('Catatan', `<textarea data-f="notes" rows="3">${esc(r.notes)}</textarea>`)}
      <div class="row"><button type="button" data-a="close">Selesai</button></div>`;
    const set = (patch: Partial<Room>) => this.commit((p) => void Object.assign(p.rooms.find((x) => x.id === r.id)!, patch));
    this.on('name', (v) => set({ name: v.trim() || r.name }));
    this.on('type', (v) => {
      const t = v as RoomType;
      // Atap ikut jenis baru bila belum diubah manual.
      set(r.roof === defaultRoof(r.type) ? { type: t, roof: defaultRoof(t) } : { type: t });
    });
    this.click('roof', (v) => set({ roof: v as RoofType }));
    this.on('floormat', (v) => {
      if (!v) return this.commit((p) => void delete p.rooms.find((x) => x.id === r.id)!.floor);
      const info = floorMaterialInfo(v as FloorMaterial);
      // Ganti bahan: warna & ukuran ikut bawaan bahan baru.
      set({ floor: { material: info.value, color: info.color, tile: info.tile } });
    });
    this.on('floorcolor', (v) => r.floor && set({ floor: { ...r.floor, color: v } }));
    this.on('floortile', (v) => {
      const n = parseNum(v);
      if (r.floor && n != null && n >= 5) set({ floor: { ...r.floor, tile: n } });
    });
    this.on('wallcolor', (v) => set({ wallColor: v }));
    this.click('wallcolorreset', () => this.commit((p) => void delete p.rooms.find((x) => x.id === r.id)!.wallColor));
    this.on('ceil', (v) => {
      const n = parseNum(v);
      if (n != null && n > 0) set({ ceilingHeight: n });
    });
    this.on('floor', (v) => {
      const n = parseNum(v);
      if (n != null) set({ floorLevel: n });
    });
    this.on('measured', (v) => set({ measured: v === 'true' }));
    this.on('notes', (v) => set({ notes: v }));
    const setDiag = (i: 0 | 1) => (v: string) => {
      const cur: [number | null, number | null] = [...(r.measuredDiagonals ?? [null, null])] as [number | null, number | null];
      cur[i] = parseNum(v);
      set({ measuredDiagonals: cur[0] == null && cur[1] == null ? null : cur });
    };
    this.on('d0', setDiag(0));
    this.on('d1', setDiag(1));
    this.click('edge', (wallId) => void this.editor.editSideLength(wallId, r.id));
    this.click('split', (v) => set({ splitSides: v === '1' }));
    this.click('close', () => this.store.select(null));
  }

  // ------------------------------------------------------------ tembok

  private renderWall(plan: Plan, w: Wall) {
    const L = wallLength(plan, w);
    const sides = roomsOfWall(plan, w.id);
    const hi = wallHeightInfo(plan, w);
    const ops = plan.openings.filter((o) => o.wallId === w.id);
    const sideRows = sides
      .map(({ room }) => {
        const e = roomEdges(plan, room).find((x) => x.wallId === w.id);
        return e
          ? `<button type="button" class="list-item" data-a="edge" data-v="${room.id}"><span>Sisi dalam ${esc(room.name)}</span><span><b>${fmtCm(e.length)}</b> cm ✎</span></button>`
          : '';
      })
      .join('');
    const opRows = ops
      .map((o) => `<button type="button" class="list-item" data-a="op" data-v="${o.id}"><span>${OPENING_TYPES[o.type].label}</span><span class="muted">${fmtCm(o.width)} cm</span></button>`)
      .join('');
    // isWall = punya badan (tembok atau pagar); pemisah tidak.
    const isWall = w.kind !== 'separator';
    const isFence = w.kind === 'fence';
    const fs = w.fence ?? DEFAULT_FENCE;
    const fenceHtml = isFence
      ? `<div class="field"><span>Gaya pagar</span><div class="seg">${FENCE_STYLES.map(
          (s) => `<button type="button" data-a="fstyle" data-v="${s.value}" class="${s.value === fs.style ? 'on' : ''}">${s.label}</button>`,
        ).join('')}</div></div>
        ${fs.style === 'bata_besi' ? field('Tinggi tembok bawah (cm)', numIn('plinth', fs.plinth)) : ''}`
      : '';
    this.el.innerHTML = `
      <h2>${isFence ? 'Pagar' : isWall ? 'Tembok' : 'Pemisah ruang'}</h2>
      <div class="seg">
        <button type="button" data-a="kind" data-v="wall" class="${w.kind === 'wall' ? 'on' : ''}">Tembok</button>
        <button type="button" data-a="kind" data-v="fence" class="${isFence ? 'on' : ''}">Pagar</button>
        <button type="button" data-a="kind" data-v="separator" class="${!isWall ? 'on' : ''}">Pemisah (tanpa tembok)</button>
      </div>
      ${fenceHtml}
      <div class="list">
        <button type="button" class="list-item" data-a="edge" data-v=""><span>Panjang as (${endCompass(plan, w, 'A')}–${endCompass(plan, w, 'B')})</span><span><b>${fmtCm(L)}</b> cm ✎</span></button>
        ${sideRows}
      </div>
      ${isWall ? field('Tebal (cm)', numIn('thick', w.thickness)) : ''}
      ${isWall ? field(isFence ? `Tinggi (cm) — kosong = ${FENCE_HEIGHT}` : 'Tinggi (cm) — kosong = ikut plafon', numIn('height', w.height, `otomatis (${Math.round(hi.height)})`)) : ''}
      ${
        isWall
          ? `<h3>Bukaan</h3><div class="list">${opRows || '<p class="hint">Belum ada.</p>'}</div>
             <div class="chips">${OPENING_TYPE_LIST.map((t) => `<button type="button" data-a="addop" data-v="${t}">+ ${OPENING_TYPES[t].label}</button>`).join('')}</div>`
          : ''
      }
      ${field('Catatan', `<textarea data-f="notes" rows="2">${esc(w.notes)}</textarea>`)}
      <div class="row">
        <button type="button" data-a="split">Pecah tembok</button>
        <button type="button" class="danger" data-a="del">Hapus</button>
      </div>`;
    const set = (patch: Partial<Wall>) => this.commit((p) => void Object.assign(getWall(p, w.id)!, patch));
    this.click('kind', (v) => {
      if (v === 'separator') set({ kind: 'separator', thickness: 0, fence: undefined });
      else if (v === 'fence') set({ kind: 'fence', thickness: w.thickness || 10, fence: { ...(w.fence ?? DEFAULT_FENCE) } });
      else set({ kind: 'wall', thickness: w.thickness || plan.settings.defaultWallThickness, fence: undefined });
    });
    this.click('fstyle', (v) => set({ fence: { ...fs, style: v as FenceStyle } }));
    this.on('plinth', (v) => {
      const n = parseNum(v);
      if (n != null && n >= 0) set({ fence: { ...fs, plinth: n } });
    });
    this.on('thick', (v) => {
      const n = parseNum(v);
      if (n != null && n > 0) set({ thickness: n });
    });
    this.on('height', (v) => {
      const n = parseNum(v);
      set({ height: n != null && n > 0 ? n : null });
    });
    this.on('notes', (v) => set({ notes: v }));
    this.click('edge', (roomId) => void this.editor.editWallLength(w.id, roomId || null));
    this.click('op', (id) => this.store.select({ kind: 'opening', id }));
    this.click('addop', (t) => {
      const [a, b] = wallEnds(plan, w);
      let id = '';
      this.commit((p) => {
        const r = placeOpeningAt(p, w.id, lerp(a, b, 0.5), t as OpeningType);
        if (r.error) return r.error;
        id = r.op!.id;
      });
      if (id) this.store.select({ kind: 'opening', id });
    });
    this.click('split', () => {
      const [a, b] = wallEnds(plan, w);
      let nid: string | undefined;
      this.commit((p) => {
        nid = splitWallAtPoint(p, w.id, lerp(a, b, 0.5));
        if (!nid) return 'Tembok terlalu pendek untuk dipecah.';
      });
      if (nid) this.store.select({ kind: 'node', id: nid });
    });
    this.click('del', () => {
      this.commit((p) => deleteWall(p, w.id));
      this.store.select(null);
    });
  }

  // ------------------------------------------------------------ titik

  private renderNode(plan: Plan, id: string) {
    const n = getNode(plan, id)!;
    const deg = wallsAtNode(plan, id).length;
    this.el.innerHTML = `
      <h2>Titik</h2>
      <div class="row">
        ${field('x (cm)', numIn('x', n.x))}
        ${field('y (cm)', numIn('y', n.y))}
      </div>
      <p class="hint">${deg} tembok tersambung. Seret titik di denah untuk menggeser.${deg === 2 ? ' Menghapus titik di tengah tembok lurus akan menggabungkan temboknya.' : ''}</p>
      <div class="row"><button type="button" class="danger" data-a="del">Hapus titik</button></div>`;
    const move = (axis: 'x' | 'y') => (v: string) => {
      const val = parseNum(v);
      if (val == null) return;
      this.commit((p) => {
        const q = getNode(p, id)!;
        moveNode(p, id, axis === 'x' ? { x: val, y: q.y } : { x: q.x, y: val });
        weld(p, 1);
      });
    };
    this.on('x', move('x'));
    this.on('y', move('y'));
    this.click('del', () => {
      this.commit((p) => deleteNode(p, id));
      this.store.select(null);
    });
  }

  // ------------------------------------------------------------ bukaan

  private renderOpening(plan: Plan, o: Opening) {
    const w = getWall(plan, o.wallId)!;
    const cA = endCompass(plan, w, 'A');
    const cB = endCompass(plan, w, 'B');
    const sides = roomsOfWall(plan, w.id);
    const sideName = (s: 'left' | 'right') => sides.find((x) => x.side === s)?.room.name ?? 'luar';
    const walls = plan.walls
      .filter((x) => x.kind !== 'separator')
      .map((x) => {
        const names = roomsOfWall(plan, x.id).map((q) => q.room.name).join(' | ') || 'tanpa ruangan';
        return `<option value="${x.id}" ${x.id === w.id ? 'selected' : ''}>${esc(names)} · ${fmtCm(wallLength(plan, x))} cm</option>`;
      })
      .join('');
    const typeOpts = OPENING_TYPE_LIST.map((t) => `<option value="${t}" ${t === o.type ? 'selected' : ''}>${OPENING_TYPES[t].label}</option>`).join('');
    const hasLeaf = o.type === 'pintu' || o.type === 'pintu_lipat' || o.type === 'jendela' || o.type === 'pintu_geser' || o.type === 'pintu_geser_biasa';
    const sliding = o.type === 'pintu_geser' || o.type === 'pintu_geser_biasa';
    const barn = o.type === 'pintu_geser_biasa' && Math.round(o.leaves) <= 1;
    const stack = stackedWith(plan, o);
    const wallH = wallHeightInfo(plan, w).height;
    const canVentAbove = !o.transom && o.type !== 'ventilasi' && o.type !== 'roster' && o.type !== 'glass_block' && o.type !== 'lekukan' && o.type !== 'exhaust' && o.head < wallH - 1 && !stack.some((x) => x.sill >= o.head - 0.01);
    const rc = o.type === 'lekukan' ? recessOf(o) : null;
    const recessHtml = rc
      ? `<div class="field"><span>Bentuk</span>
          <div class="seg">
            <button type="button" data-a="rmode" data-v="masuk" class="${rc.mode === 'masuk' ? 'on' : ''}">Masuk (ceruk)</button>
            <button type="button" data-a="rmode" data-v="menonjol" class="${rc.mode === 'menonjol' ? 'on' : ''}">Menonjol</button>
          </div></div>
        ${field(`Kedalaman (cm)${rc.mode === 'masuk' ? ` — maks ${fmtCm(w.thickness - 1)}` : ''}`, numIn('rdepth', rc.depth))}
        <div class="field"><span>Di muka tembok</span>
          <div class="seg">
            <button type="button" data-a="side" data-v="left" class="${o.swing.side === 'left' ? 'on' : ''}">${esc(sideName('left'))}</button>
            <button type="button" data-a="side" data-v="right" class="${o.swing.side === 'right' ? 'on' : ''}">${esc(sideName('right'))}</button>
          </div></div>`
      : '';
    const tr = o.transom;
    const transomHtml = canHaveTransom(o.type)
      ? `<div class="field"><span>Ventilasi atas (menyatu di kusen pintu)</span>
          <div class="seg">
            <button type="button" data-a="transom" data-v="none" class="${tr ? '' : 'on'}">Tanpa</button>
            <button type="button" data-a="transom" data-v="jalusi" class="${tr?.kind === 'jalusi' ? 'on' : ''}">Jalusi</button>
            <button type="button" data-a="transom" data-v="kaca" class="${tr?.kind === 'kaca' ? 'on' : ''}">Kaca mati</button>
          </div></div>
        ${tr ? `${field('Tinggi ventilasi atas (cm)', numIn('theight', tr.height))}<p class="hint">Daun pintu ${fmtCm(leafHead(o) - o.sill)} cm (ambang ${fmtCm(o.sill)}–${fmtCm(leafHead(o))}), ventilasi ${fmtCm(leafHead(o))}–${fmtCm(o.head)} cm.</p>` : ''}`
      : '';
    const stackHtml = stack.length
      ? `<div class="field"><span>Bertumpuk dengan</span><div class="list">${stack
          .map((x) => `<button type="button" class="list-item" data-a="op" data-v="${x.id}"><span>${OPENING_TYPES[x.type].label}</span><span class="muted">${fmtCm(x.sill)}–${fmtCm(x.head)} cm</span></button>`)
          .join('')}</div></div>`
      : '';
    this.el.innerHTML = `
      <h2>${OPENING_TYPES[o.type].label}</h2>
      ${field('Jenis', `<select data-f="type">${typeOpts}</select>`)}
      ${field('Tembok', `<select data-f="wall">${walls}</select>`)}
      <div class="field"><span>Jarak diukur dari sudut</span>
        <div class="seg">
          <button type="button" data-a="from" data-v="A" class="${o.offsetFrom === 'A' ? 'on' : ''}">ujung ${cA}</button>
          <button type="button" data-a="from" data-v="B" class="${o.offsetFrom === 'B' ? 'on' : ''}">ujung ${cB}</button>
        </div>
      </div>
      ${field('Jarak dari sudut plester (cm)', numIn('offset', o.offset))}
      <div class="row">
        ${field('Lebar (cm)', numIn('width', o.width))}
        ${field('Tinggi (cm)', numIn('opheight', o.head - o.sill))}
      </div>
      <div class="row">
        ${field('Ambang bawah (cm)', numIn('sill', o.sill))}
        ${field('Ambang atas (cm)', numIn('head', o.head))}
      </div>
      <p class="hint">Ambang diukur dari lantai. Ubah tinggi → ambang atas ikut; ubah ambang bawah → tinggi tetap. Tinggi tembok ${fmtCm(wallH)} cm. Bukaan lain boleh di atas/bawahnya selama tingginya tidak beririsan. Di 3D: seret bukaan terpilih, atau titik birunya untuk ubah lebar/tinggi.</p>
      ${stackHtml}
      ${canVentAbove ? `<div class="row"><button type="button" data-a="ventabove">+ Ventilasi di atasnya</button></div>` : ''}
      ${recessHtml}
      ${transomHtml}
      ${hasLeaf ? field(o.type === 'pintu_geser' ? 'Jumlah panel kaca (2–4)' : o.type === 'pintu_geser_biasa' ? 'Jumlah daun (1 = menggantung di muka tembok, 2–4 = dua rel)' : 'Jumlah daun', numIn('leaves', o.leaves)) : ''}
      ${
        hasLeaf && o.type !== 'jendela'
          ? `<div class="field"><span>${barn ? 'Daun menggantung di muka' : sliding ? 'Rel lebih dekat ke' : 'Arah buka'}</span>
              <div class="seg">
                <button type="button" data-a="side" data-v="left" class="${o.swing.side === 'left' ? 'on' : ''}">${sliding ? '' : 'ke '}${esc(sideName('left'))}</button>
                <button type="button" data-a="side" data-v="right" class="${o.swing.side === 'right' ? 'on' : ''}">${sliding ? '' : 'ke '}${esc(sideName('right'))}</button>
              </div></div>
             ${sliding && !barn ? '' : `<div class="field"><span>${barn ? 'Dibuka dengan menggeser ke' : 'Engsel'}</span>
              <div class="seg">
                <button type="button" data-a="hinge" data-v="A" class="${o.swing.hinge === 'A' ? 'on' : ''}">${barn ? '' : 'dekat '}ujung ${cA}</button>
                <button type="button" data-a="hinge" data-v="B" class="${o.swing.hinge === 'B' ? 'on' : ''}">${barn ? '' : 'dekat '}ujung ${cB}</button>
              </div></div>`}`
          : ''
      }
      ${field('Catatan', `<textarea data-f="notes" rows="2">${esc(o.notes)}</textarea>`)}
      <div class="row">
        <button type="button" data-a="wallsel">Ke tembok</button>
        <button type="button" data-a="copy" title="Salin bukaan ini${stack.length ? ' beserta yang bertumpuk' : ''}, lalu ketuk tembok tujuan (Ctrl+C / Ctrl+V)">Salin & tempel</button>
        <button type="button" class="danger" data-a="del">Hapus</button>
      </div>`;
    // Lekukan menonjol jadi penghalang perabot: setelah berubah, dorong keluar perabot yang tertembus.
    const upd = (patch: Partial<Opening>) =>
      this.commit((p) => {
        const err = updateOpening(p, o.id, patch);
        if (!err && (o.type === 'lekukan' || patch.type === 'lekukan')) this.editor.refitFurniture(p);
        return err;
      });
    this.on('type', (v) => {
      const d = OPENING_TYPES[v as OpeningType];
      upd({
        type: v as OpeningType,
        sill: d.sill,
        head: Math.min(d.head, wallHeightInfo(plan, w).height),
        leaves: d.leaves,
        recess: v === 'lekukan' ? { ...recessOf(o) } : undefined,
        transom: undefined,
      });
    });
    this.on('wall', (v) => upd({ wallId: v }));
    this.click('from', (v) => {
      if (v === o.offsetFrom) return;
      this.commit((p) => {
        const op = getOpening(p, o.id)!;
        const s = openingStartFromA(p, op);
        op.offsetFrom = v as 'A' | 'B';
        setOpeningStartFromA(p, op, s);
      });
    });
    const numSet = (k: 'offset' | 'width' | 'sill' | 'head' | 'leaves') => (v: string) => {
      const n = parseNum(v);
      if (n == null) return this.render();
      upd({ [k]: k === 'leaves' ? Math.max(0, Math.round(n)) : n } as Partial<Opening>);
    };
    (['offset', 'width', 'head', 'leaves'] as const).forEach((k) => this.on(k, numSet(k)));
    // Ambang bawah: tinggi bukaan dipertahankan (bukaan naik-turun utuh).
    this.on('sill', (v) => {
      const n = parseNum(v);
      if (n == null) return this.render();
      upd({ sill: n, head: n + (o.head - o.sill) });
    });
    this.on('opheight', (v) => {
      const n = parseNum(v);
      if (n == null || n <= 0) return this.render();
      upd({ head: o.sill + n });
    });
    this.click('side', (v) => upd({ swing: { ...o.swing, side: v as 'left' | 'right' } }));
    this.click('hinge', (v) => upd({ swing: { ...o.swing, hinge: v as 'A' | 'B' } }));
    this.click('transom', (v) => {
      if (v === 'none') {
        if (o.transom) upd({ transom: undefined, head: leafHead(o) });
      } else if (o.transom) upd({ transom: { ...o.transom, kind: v as 'jalusi' | 'kaca' } });
      else {
        // Ventilasi 30 cm ditambahkan di atas daun; bila tembok kurang tinggi, daun yang memendek.
        const head = Math.min(wallH, o.head + 30);
        upd({ transom: { height: 30, kind: v as 'jalusi' | 'kaca' }, head });
      }
    });
    this.on('theight', (v) => {
      const n = parseNum(v);
      if (n != null && o.transom) upd({ transom: { ...o.transom, height: n }, head: leafHead(o) + n });
    });
    this.click('rmode', (v) => upd({ recess: { ...recessOf(o), mode: v as 'masuk' | 'menonjol' } }));
    this.on('rdepth', (v) => {
      const n = parseNum(v);
      if (n != null) upd({ recess: { ...recessOf(o), depth: n } });
    });
    this.on('notes', (v) => upd({ notes: v }));
    this.click('wallsel', () => this.store.select({ kind: 'wall', id: w.id }));
    this.click('copy', () => this.copyAndPaste());
    this.click('op', (id) => this.store.select({ kind: 'opening', id }));
    this.click('ventabove', () => {
      let id = '';
      this.commit((p) => {
        const v = makeOpening('ventilasi', o.wallId, {
          offsetFrom: o.offsetFrom,
          offset: o.offset,
          width: o.width,
          sill: o.head,
          head: Math.min(wallH, o.head + OPENING_TYPES.ventilasi.head - OPENING_TYPES.ventilasi.sill),
        });
        const err = addOpening(p, v);
        if (err) return err;
        id = v.id;
      });
      if (id) {
        this.store.select({ kind: 'opening', id });
        toast('Ventilasi dipasang di atas bukaan. Atur lebar & tingginya di panel.', 'ok');
      }
    });
    this.click('del', () => {
      this.commit((p) => void (p.openings = p.openings.filter((x) => x.id !== o.id)));
      this.store.select(null);
    });
  }

  // ------------------------------------------------------------ perabot

  private renderFurniture(plan: Plan, f: Furniture) {
    const def = FURNITURE[f.type];
    const room = roomAtPoint(plan, f);
    const typeOpts = FURNITURE_GROUPS.map((g) => {
      const items = FURNITURE_TYPE_LIST.filter((t) => FURNITURE[t].group === g);
      return items.length
        ? `<optgroup label="${esc(g)}">${items.map((t) => `<option value="${t}" ${t === f.type ? 'selected' : ''}>${esc(FURNITURE[t].label)}</option>`).join('')}</optgroup>`
        : '';
    }).join('');
    const presets = def.presets?.length
      ? `<div class="chips">${def.presets
          .map((p, i) => `<button type="button" data-a="preset" data-v="${i}" class="${p.w === f.width && p.d === f.depth && (p.h == null || p.h === f.height) && Object.entries(p.params ?? {}).every(([k, x]) => paramValue(f.type, f.params, k) === x) ? 'on' : ''}">${esc(p.label)}</button>`)
          .join('')}</div>`
      : '';
    const params = def.params
      .filter((q) => paramVisible(f.type, f.params, q))
      .map((q) => {
        const v = paramValue(f.type, f.params, q.key);
        if (q.options)
          return field(
            esc(q.label),
            `<select data-f="p:${q.key}">${q.options.map((o) => `<option value="${o.v}" ${o.v === v ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}</select>`,
          );
        return field(`${esc(q.label)}${q.unit === 'cm' ? ' (cm)' : ''}`, numIn(`p:${q.key}`, v));
      })
      .join('');
    const mirror = def.mirrorLabels
      ? `<div class="seg">
          <button type="button" data-a="mirror" data-v="0" class="${!f.mirror ? 'on' : ''}">${esc(def.mirrorLabels[0])}</button>
          <button type="button" data-a="mirror" data-v="1" class="${f.mirror ? 'on' : ''}">${esc(def.mirrorLabels[1])}</button>
        </div>`
      : '';
    this.el.innerHTML = `
      <h2>${esc(def.label)}</h2>
      ${field('Jenis', `<select data-f="ftype">${typeOpts}</select>`)}
      ${field('Nama', `<input type="text" data-f="fname" value="${esc(f.name)}" />`)}
      <h3>Ukuran (cm)</h3>
      ${presets}
      <div class="row three">
        ${field('Lebar', numIn('fw', f.width))}
        ${field('Dalam', numIn('fd', f.depth))}
        ${field('Tinggi', numIn('fh', f.height))}
      </div>
      ${field('Tinggi dari lantai (cm)', numIn('felev', f.elevation))}
      ${params}
      ${mirror}
      <h3>Posisi</h3>
      <div class="row">
        ${field('x tengah (cm)', numIn('fx', f.x))}
        ${field('y tengah (cm)', numIn('fy', f.y))}
      </div>
      <div class="field"><span>Rotasi (°)</span>
        <div class="row">
          <button type="button" data-a="rot" data-v="90" aria-label="Putar 90° berlawanan jarum jam">⟲ 90°</button>
          ${numIn('frot', f.rotation)}
          <button type="button" data-a="rot" data-v="-90" aria-label="Putar 90° searah jarum jam">⟳ 90°</button>
        </div>
      </div>
      ${f.type === 'tangga' ? stairHint(f) + this.stairToUpper(f) : ''}
      <p class="hint">${room ? `Di ${esc(room.name)}.` : 'Di luar ruangan.'} Lebar = sisi depan, dalam = depan ke belakang. Segitiga kecil menandai sisi depan. Tombol R memutar 90°.</p>
      ${
        PAINT_MAT[f.type]
          ? `<div class="row">${field('Warna', `<input type="color" data-f="fcolor" value="${f.color ?? matHex(PAINT_MAT[f.type])}" />`)}${
              f.color ? '<button type="button" data-a="fcolorreset">Warna bawaan</button>' : ''
            }</div>`
          : ''
      }
      ${field('Catatan', `<textarea data-f="fnotes" rows="2">${esc(f.notes)}</textarea>`)}
      <div class="row">
        <button type="button" data-a="dup">Gandakan</button>
        <button type="button" data-a="copy" title="Salin, lalu ketuk denah tujuan (Ctrl+C / Ctrl+V)">Salin & tempel</button>
        <button type="button" class="danger" data-a="fdel">Hapus</button>
        <button type="button" data-a="close">Selesai</button>
      </div>`;
    const upd = (patch: Partial<Furniture>) =>
      this.commit((p) => {
        const err = updateFurniture(p, f.id, patch);
        if (err) return err;
        // Posisi yang diketik manual dihormati; perubahan ukuran/rotasi didorong keluar dari tembok.
        if (!('x' in patch || 'y' in patch)) this.editor.fitFurniture(p, f.id);
      });
    this.on('ftype', (v) => {
      const t = v as FurnitureType;
      const nd = FURNITURE[t];
      this.commit((p) => {
        const q = getFurniture(p, f.id)!;
        const params: Record<string, number> = {};
        for (const d of nd.params) params[d.key] = d.def;
        Object.assign(q, {
          type: t,
          name: q.name === defaultFurnitureName(q.type, q.params) ? defaultFurnitureName(t, params) : q.name,
          width: nd.w,
          depth: nd.d,
          height: nd.h,
          elevation: nd.elevation ?? 0,
          mirror: false,
          params,
        });
        this.editor.fitFurniture(p, f.id);
      });
    });
    this.on('fname', (v) => upd({ name: v.trim() || f.name }));
    const num = (k: 'width' | 'depth' | 'height' | 'elevation' | 'x' | 'y' | 'rotation') => (v: string) => {
      const n = parseNum(v);
      if (n == null) return this.render();
      upd({ [k]: n } as Partial<Furniture>);
    };
    this.on('fw', num('width'));
    this.on('fd', num('depth'));
    this.on('fh', num('height'));
    this.on('felev', num('elevation'));
    this.on('fx', num('x'));
    this.on('fy', num('y'));
    this.on('frot', num('rotation'));
    for (const q of def.params) {
      this.on(`p:${q.key}`, (v) => {
        const n = parseNum(v);
        if (n == null) return this.render();
        // Void "atur sendiri": mulai dari kotak void otomatis supaya tinggal dikecilkan/digeser.
        if (f.type === 'tangga' && q.key === 'void' && n === 2) {
          const box = stairVoidBox({ ...f, params: { ...f.params, void: 0 } }, this.store.plan.settings.slabThickness);
          if (box) {
            const [x0, x1, y0, y1] = box; // bingkai lokal sebelum cermin, sama seperti void persegi
            const rd = (x: number) => Math.round(x);
            return upd({ params: { void: 2, voidW: rd(x1 - x0), voidD: rd(y1 - y0), voidX: rd((x0 + x1) / 2), voidY: rd(f.depth / 2 - y1) } });
          }
        }
        // Spiral: tapak jadi bujur sangkar (diameter = sisi terpendek).
        if (f.type === 'tangga' && q.key === 'bentuk' && n === 3 && f.width !== f.depth) {
          const s = Math.min(f.width, f.depth);
          return upd({ width: s, depth: s, params: { bentuk: 3 } });
        }
        upd({ params: { [q.key]: n } });
      });
    }
    this.click('preset', (v) => {
      const p = def.presets![Number(v)];
      upd({ width: p.w, depth: p.d, ...(p.h != null ? { height: p.h } : {}), ...(p.params ? { params: p.params } : {}) });
    });
    this.click('mirror', (v) => upd({ mirror: v === '1' }));
    this.click('rot', (v) => upd({ rotation: normAngle(f.rotation + Number(v)) }));
    this.on('fnotes', (v) => upd({ notes: v }));
    this.on('fcolor', (v) => upd({ color: v }));
    this.click('fcolorreset', () => this.commit((p) => void delete getFurniture(p, f.id)!.color));
    this.click('stairfit', (v) => upd({ height: Number(v) }));
    this.click('dup', () => {
      const copy: Furniture = { ...JSON.parse(JSON.stringify(f)), id: newId('f'), x: f.x + 20, y: f.y - 20 };
      this.commit((p) => void p.furniture.push(copy));
      this.store.select({ kind: 'furniture', id: copy.id });
    });
    this.click('copy', () => this.copyAndPaste());
    this.click('fdel', () => {
      this.commit((p) => void (p.furniture = p.furniture.filter((x) => x.id !== f.id)));
      this.store.select(null);
    });
    this.click('close', () => this.store.select(null));
  }
}

