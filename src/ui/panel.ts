// Panel properti: ringkasan denah, ruangan, tembok, titik, bukaan.
import type { Furniture, FurnitureType, Opening, OpeningType, Plan, RoofType, Room, RoomType, Wall } from '../model/types';
import type { ProjectKind } from '../model/projects';
import { FURNITURE, FURNITURE_GROUPS, FURNITURE_TYPE_LIST, paramValue } from '../model/furniture';
import { defaultFurnitureName, getFurniture, normAngle, updateFurniture } from '../geometry/furniture';
import type { Store } from '../model/store';
import type { Editor2D } from './editor2d';
import type { WalkPanel } from './walkPanel';
import { OPENING_TYPES, OPENING_TYPE_LIST, ROOF_TYPES, ROOM_TYPES, defaultRoof, fmtArea, fmtCm } from '../model/plan';
import { V, left, lerp, norm, round2, sub } from '../geometry/vec';
import { perimeter, polygonArea } from '../geometry/polygon';
import { quadDiagonalsCompass, roomAtPoint, roomEdges, roomInnerPolygon, roomsOfWall, wallHeightInfo } from '../geometry/rooms';
import { addOpening, makeOpening, placeOpeningAt, stackedWith, updateOpening } from '../geometry/openings';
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
    private ctx: { kind: () => ProjectKind },
  ) {
    store.subscribe(() => this.render());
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
  private click(a: string, fn: (v: string, el: HTMLElement) => void) {
    this.handlers.set(`click:${a}`, fn);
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
    const sandbox = this.ctx.kind() === 'sandbox';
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
      <div class="list">${rows || '<p class="hint">Belum ada ruangan. Gambar tembok, pakai <b>Ukur keliling</b>, atau muat denah lama dari menu <b>Data</b>.</p>'}</div>
      <details ${plan.furniture.length ? 'open' : ''}>
        <summary>Perabot (${plan.furniture.length})</summary>
        <div class="list">${furnRows || '<p class="hint">Belum ada. Pakai alat <b>Perabot</b> lalu ketuk denah.</p>'}</div>
      </details>
      <details>
        <summary>Pengaturan</summary>
        ${field('Tinggi plafon default (cm)', numIn('ceil', plan.settings.defaultCeilingHeight))}
        ${field('Tebal dak (cm)', numIn('slab', plan.settings.slabThickness))}
        ${field('Tebal tembok default (cm)', numIn('wt', plan.settings.defaultWallThickness))}
        ${field('Catatan denah', `<textarea data-f="notes" rows="3">${esc(plan.meta.notes)}</textarea>`)}
      </details>
      <details>
        <summary>Kavling (cm)</summary>
        ${lotHtml}
      </details>`;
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
    const edges = roomEdges(plan, r);
    const diag = quadDiagonalsCompass(inner);
    const md = r.measuredDiagonals ?? [null, null];
    const typeOpts = ROOM_TYPES.map((t) => `<option value="${t.value}" ${t.value === r.type ? 'selected' : ''}>${t.label}</option>`).join('');
    const edgeRows = edges
      .filter((e) => e.wallId)
      .map(
        (e) =>
          `<button type="button" class="list-item" data-a="edge" data-v="${e.wallId}">
            <span>Sisi ${sideName(e.innerA, e.innerB)}</span><span><b>${fmtCm(e.length)}</b> cm ✎</span></button>`,
      )
      .join('');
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
      <label class="check big"><input type="checkbox" data-f="measured" ${r.measured ? 'checked' : ''}/> Sudah diukur</label>
      <h3>Ukuran sisi dalam</h3>
      <p class="hint">Ketuk untuk mengetik panjang baru (plester ke plester).</p>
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
    this.click('edge', (wallId) => void this.editor.editWallLength(wallId, r.id));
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
    const isWall = w.kind === 'wall';
    this.el.innerHTML = `
      <h2>${isWall ? 'Tembok' : 'Pemisah ruang'}</h2>
      <div class="seg">
        <button type="button" data-a="kind" data-v="wall" class="${isWall ? 'on' : ''}">Tembok</button>
        <button type="button" data-a="kind" data-v="separator" class="${!isWall ? 'on' : ''}">Pemisah (tanpa tembok)</button>
      </div>
      <div class="list">
        <button type="button" class="list-item" data-a="edge" data-v=""><span>Panjang as (${endCompass(plan, w, 'A')}–${endCompass(plan, w, 'B')})</span><span><b>${fmtCm(L)}</b> cm ✎</span></button>
        ${sideRows}
      </div>
      ${isWall ? field('Tebal (cm)', numIn('thick', w.thickness)) : ''}
      ${isWall ? field('Tinggi (cm) — kosong = ikut plafon', numIn('height', w.height, `otomatis (${Math.round(hi.height)})`)) : ''}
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
    this.click('kind', (v) => set(v === 'wall' ? { kind: 'wall', thickness: w.thickness || plan.settings.defaultWallThickness } : { kind: 'separator', thickness: 0 }));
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
      .filter((x) => x.kind === 'wall')
      .map((x) => {
        const names = roomsOfWall(plan, x.id).map((q) => q.room.name).join(' | ') || 'tanpa ruangan';
        return `<option value="${x.id}" ${x.id === w.id ? 'selected' : ''}>${esc(names)} · ${fmtCm(wallLength(plan, x))} cm</option>`;
      })
      .join('');
    const typeOpts = OPENING_TYPE_LIST.map((t) => `<option value="${t}" ${t === o.type ? 'selected' : ''}>${OPENING_TYPES[t].label}</option>`).join('');
    const hasLeaf = o.type === 'pintu' || o.type === 'pintu_lipat' || o.type === 'jendela' || o.type === 'pintu_geser';
    const sliding = o.type === 'pintu_geser';
    const stack = stackedWith(plan, o);
    const wallH = wallHeightInfo(plan, w).height;
    const canVentAbove = o.type !== 'ventilasi' && o.type !== 'glass_block' && o.head < wallH - 1 && !stack.some((x) => x.sill >= o.head - 0.01);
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
      ${hasLeaf ? field(sliding ? 'Jumlah panel kaca (2–4)' : 'Jumlah daun', numIn('leaves', o.leaves)) : ''}
      ${
        hasLeaf && o.type !== 'jendela'
          ? `<div class="field"><span>${sliding ? 'Rel lebih dekat ke' : 'Arah buka'}</span>
              <div class="seg">
                <button type="button" data-a="side" data-v="left" class="${o.swing.side === 'left' ? 'on' : ''}">${sliding ? '' : 'ke '}${esc(sideName('left'))}</button>
                <button type="button" data-a="side" data-v="right" class="${o.swing.side === 'right' ? 'on' : ''}">${sliding ? '' : 'ke '}${esc(sideName('right'))}</button>
              </div></div>
             ${sliding ? '' : `<div class="field"><span>Engsel</span>
              <div class="seg">
                <button type="button" data-a="hinge" data-v="A" class="${o.swing.hinge === 'A' ? 'on' : ''}">dekat ujung ${cA}</button>
                <button type="button" data-a="hinge" data-v="B" class="${o.swing.hinge === 'B' ? 'on' : ''}">dekat ujung ${cB}</button>
              </div></div>`}`
          : ''
      }
      ${field('Catatan', `<textarea data-f="notes" rows="2">${esc(o.notes)}</textarea>`)}
      <div class="row">
        <button type="button" data-a="wallsel">Ke tembok</button>
        <button type="button" class="danger" data-a="del">Hapus</button>
      </div>`;
    const upd = (patch: Partial<Opening>) => this.commit((p) => updateOpening(p, o.id, patch));
    this.on('type', (v) => {
      const d = OPENING_TYPES[v as OpeningType];
      upd({ type: v as OpeningType, sill: d.sill, head: Math.min(d.head, wallHeightInfo(plan, w).height), leaves: d.leaves });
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
    this.on('notes', (v) => upd({ notes: v }));
    this.click('wallsel', () => this.store.select({ kind: 'wall', id: w.id }));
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
          .map((p, i) => `<button type="button" data-a="preset" data-v="${i}" class="${p.w === f.width && p.d === f.depth && (p.h == null || p.h === f.height) ? 'on' : ''}">${esc(p.label)}</button>`)
          .join('')}</div>`
      : '';
    const params = def.params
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
      <p class="hint">${room ? `Di ${esc(room.name)}.` : 'Di luar ruangan.'} Lebar = sisi depan, dalam = depan ke belakang. Segitiga kecil menandai sisi depan. Tombol R memutar 90°.</p>
      ${field('Catatan', `<textarea data-f="fnotes" rows="2">${esc(f.notes)}</textarea>`)}
      <div class="row">
        <button type="button" data-a="dup">Gandakan</button>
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
        upd({ params: { [q.key]: n } });
      });
    }
    this.click('preset', (v) => {
      const p = def.presets![Number(v)];
      upd({ width: p.w, depth: p.d, ...(p.h != null ? { height: p.h } : {}) });
    });
    this.click('mirror', (v) => upd({ mirror: v === '1' }));
    this.click('rot', (v) => upd({ rotation: normAngle(f.rotation + Number(v)) }));
    this.on('fnotes', (v) => upd({ notes: v }));
    this.click('dup', () => {
      const copy: Furniture = { ...JSON.parse(JSON.stringify(f)), id: newId('f'), x: f.x + 20, y: f.y - 20 };
      this.commit((p) => void p.furniture.push(copy));
      this.store.select({ kind: 'furniture', id: copy.id });
    });
    this.click('fdel', () => {
      this.commit((p) => void (p.furniture = p.furniture.filter((x) => x.id !== f.id)));
      this.store.select(null);
    });
    this.click('close', () => this.store.select(null));
  }
}

