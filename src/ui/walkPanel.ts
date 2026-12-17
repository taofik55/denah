// Panel "Ukur jalan keliling": input berurutan panjang + belok, cek penutupan & diagonal, lalu buat ruangan.
import type { Room, RoomType } from '../model/types';
import type { Store } from '../model/store';
import type { Editor2D } from './editor2d';
import { ROOM_TYPES, fmtCm } from '../model/plan';
import type { V } from '../geometry/vec';
import { WalkSeg, closureError, distributeClosure, quadDiagonals, suggestQuadAngles, walkPoints } from '../geometry/walk';
import { addRoomFromInnerPolygon } from '../geometry/edit';
import { esc, toast } from './dialogs';

interface Row {
  length: string;
  dir: 'R' | 'L';
  angle: string;
}

const HEADINGS: { v: number; label: string }[] = [
  { v: 90, label: 'Utara ↑' },
  { v: 0, label: 'Timur →' },
  { v: 270, label: 'Selatan ↓' },
  { v: 180, label: 'Barat ←' },
];

const num = (s: string) => {
  const v = parseFloat(String(s).replace(',', '.'));
  return Number.isFinite(v) ? v : NaN;
};

export class WalkPanel {
  start: V | null = null;
  heading = 90;
  thickness = 10;
  rows: Row[] = Array.from({ length: 4 }, () => ({ length: '', dir: 'R' as const, angle: '90' }));
  d13 = '';
  d24 = '';
  name = '';
  type: RoomType = 'kamar';
  private el: HTMLElement | null = null;

  constructor(private store: Store, private editor: Editor2D) {
    editor.onWalkPick = (p) => {
      this.start = p;
      if (this.el) this.render(this.el);
    };
  }

  private segs(): WalkSeg[] {
    const out: WalkSeg[] = [];
    for (const r of this.rows) {
      const L = num(r.length);
      if (!(L > 0)) break;
      const a = num(r.angle);
      out.push({ length: L, turn: (r.dir === 'R' ? 1 : -1) * (Number.isFinite(a) ? a : 90) });
    }
    return out;
  }

  private points(): V[] | null {
    if (!this.start) return null;
    return walkPoints(this.start, this.heading, this.segs());
  }

  private updatePreview() {
    this.editor.walkStart = this.start;
    this.editor.walkPreview = this.points();
    this.editor.requestRender();
  }

  render(el: HTMLElement) {
    this.el = el;
    const typeOpts = ROOM_TYPES.map((t) => `<option value="${t.value}" ${t.value === this.type ? 'selected' : ''}>${t.label}</option>`).join('');
    const rows = this.rows
      .map(
        (r, i) => `
        <div class="walk-row">
          <span class="idx">${i + 1}→${i + 2 > this.rows.length ? 1 : i + 2}</span>
          <input type="number" inputmode="decimal" step="any" placeholder="cm" data-row="${i}" data-k="length" value="${esc(r.length)}" aria-label="Panjang tembok ${i + 1}" />
          <div class="seg small">
            <button type="button" data-row="${i}" data-dir="R" class="${r.dir === 'R' ? 'on' : ''}" title="Belok kanan">Ka</button>
            <button type="button" data-row="${i}" data-dir="L" class="${r.dir === 'L' ? 'on' : ''}" title="Belok kiri">Ki</button>
          </div>
          <input type="number" inputmode="decimal" step="any" class="angle" data-row="${i}" data-k="angle" value="${esc(r.angle)}" aria-label="Sudut belok ${i + 1}" />
          <span class="deg">°</span>
        </div>`,
      )
      .join('');
    el.innerHTML = `
      <h2>Ukur jalan keliling</h2>
      <p class="hint">Ukur sisi dalam (plester ke plester) berurutan sambil berjalan mengelilingi ruangan. Default: belok kanan 90° (searah jarum jam).</p>
      <div class="field">
        <span>Titik awal (sudut dalam)</span>
        <div class="row">
          <label class="mini">x <input type="number" inputmode="decimal" step="any" data-start="x" value="${this.start ? this.start.x : ''}" /></label>
          <label class="mini">y <input type="number" inputmode="decimal" step="any" data-start="y" value="${this.start ? this.start.y : ''}" /></label>
        </div>
        <p class="hint">Ketuk denah untuk memilih. Titik menempel ke sudut dalam ruangan dan sudut di seberang tembok (untuk ruangan sebelah).</p>
      </div>
      <div class="field"><span>Arah tembok pertama</span>
        <div class="seg">${HEADINGS.map((h) => `<button type="button" data-heading="${h.v}" class="${h.v === this.heading ? 'on' : ''}">${h.label}</button>`).join('')}</div>
      </div>
      <label class="field"><span>Tebal tembok (cm)</span><input type="number" inputmode="decimal" step="any" data-thick value="${this.thickness}" /></label>
      <div class="walk-head"><span>Sisi</span><span>Panjang</span><span>Belok</span><span>Sudut</span></div>
      ${rows}
      <div class="row">
        <button type="button" data-act="addrow">+ Tambah sisi</button>
        <button type="button" data-act="delrow" ${this.rows.length <= 3 ? 'disabled' : ''}>− Hapus sisi</button>
      </div>
      <div class="walk-calc"></div>
      <label class="field"><span>Nama ruangan</span><input type="text" data-name value="${esc(this.name)}" placeholder="mis. Room 2" /></label>
      <label class="field"><span>Jenis</span><select data-type>${typeOpts}</select></label>
      <div class="row">
        <button type="button" class="primary" data-act="create">Buat ruangan</button>
        <button type="button" data-act="reset">Kosongkan</button>
      </div>`;
    this.bind(el);
    this.renderCalc();
    this.updatePreview();
  }

  private bind(el: HTMLElement) {
    el.querySelectorAll<HTMLInputElement>('input[data-row]').forEach((inp) =>
      inp.addEventListener('input', () => {
        const r = this.rows[Number(inp.dataset.row)];
        if (inp.dataset.k === 'length') r.length = inp.value;
        else r.angle = inp.value;
        this.renderCalc();
        this.updatePreview();
      }),
    );
    el.querySelectorAll<HTMLButtonElement>('button[data-dir]').forEach((b) =>
      b.addEventListener('click', () => {
        this.rows[Number(b.dataset.row)].dir = b.dataset.dir as 'R' | 'L';
        this.render(el);
      }),
    );
    el.querySelectorAll<HTMLButtonElement>('button[data-heading]').forEach((b) =>
      b.addEventListener('click', () => {
        this.heading = Number(b.dataset.heading);
        this.render(el);
      }),
    );
    el.querySelectorAll<HTMLInputElement>('input[data-start]').forEach((inp) =>
      inp.addEventListener('change', () => {
        const x = num((el.querySelector('[data-start="x"]') as HTMLInputElement).value);
        const y = num((el.querySelector('[data-start="y"]') as HTMLInputElement).value);
        this.start = Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null;
        this.renderCalc();
        this.updatePreview();
      }),
    );
    el.querySelector<HTMLInputElement>('[data-thick]')!.addEventListener('change', (e) => {
      const v = num((e.target as HTMLInputElement).value);
      if (v >= 0) this.thickness = v;
    });
    el.querySelector<HTMLInputElement>('[data-name]')!.addEventListener('input', (e) => (this.name = (e.target as HTMLInputElement).value));
    el.querySelector<HTMLSelectElement>('[data-type]')!.addEventListener('change', (e) => (this.type = (e.target as HTMLSelectElement).value as RoomType));
    el.querySelector('[data-act="addrow"]')!.addEventListener('click', () => {
      this.rows.push({ length: '', dir: this.rows[this.rows.length - 1]?.dir ?? 'R', angle: '90' });
      this.render(el);
    });
    el.querySelector('[data-act="delrow"]')!.addEventListener('click', () => {
      if (this.rows.length > 3) this.rows.pop();
      this.render(el);
    });
    el.querySelector('[data-act="reset"]')!.addEventListener('click', () => {
      this.rows = Array.from({ length: 4 }, () => ({ length: '', dir: 'R' as const, angle: '90' }));
      this.d13 = '';
      this.d24 = '';
      this.name = '';
      this.render(el);
    });
    el.querySelector('[data-act="create"]')!.addEventListener('click', () => this.create());
  }

  private renderCalc() {
    const box = this.el?.querySelector('.walk-calc');
    if (!box) return;
    const segs = this.segs();
    const pts = this.start ? walkPoints(this.start, this.heading, segs) : walkPoints({ x: 0, y: 0 }, this.heading, segs);
    let html = '';
    if (segs.length >= 3) {
      const err = closureError(pts);
      const ok = err <= 2;
      html += `<div class="calc ${ok ? 'ok' : 'warn'}">Selisih penutupan: <b>${fmtCm(err)} cm</b> ${ok ? '✓' : '⚠ lebih dari 2 cm — cek ulang ukuran atau sudut'}</div>`;
    } else {
      html += `<div class="calc">Isi minimal 3 sisi.</div>`;
    }
    if (segs.length === 4 && this.rows.length === 4) {
      const calc = quadDiagonals(pts)!;
      const d13 = num(this.d13);
      const d24 = num(this.d24);
      const diff = (m: number, c: number) => (Number.isFinite(m) ? ` · selisih <b>${fmtCm(m - c)}</b>` : '');
      html += `
        <div class="field"><span>Diagonal hasil ukur (cm)</span>
          <div class="row">
            <label class="mini">1→3 <input type="number" inputmode="decimal" step="any" data-diag="13" value="${esc(this.d13)}" /></label>
            <label class="mini">2→4 <input type="number" inputmode="decimal" step="any" data-diag="24" value="${esc(this.d24)}" /></label>
          </div>
          <p class="hint">Hitungan: 1→3 = ${fmtCm(calc[0])}${diff(d13, calc[0])}; 2→4 = ${fmtCm(calc[1])}${diff(d24, calc[1])}</p>
        </div>`;
      const ang = suggestQuadAngles(
        segs.map((s) => s.length),
        Number.isFinite(d13) ? d13 : null,
        Number.isFinite(d24) ? d24 : null,
      );
      if (ang.some((a) => a != null)) {
        const off = ang.some((a) => a != null && Math.abs(a - 90) > 0.3);
        html += `<div class="calc ${off ? 'warn' : 'ok'}">Sudut dalam dari diagonal: ${ang
          .map((a, i) => `titik ${i + 1}: ${a == null ? '–' : `${fmtCm(a)}°`}`)
          .join(' · ')}${off ? '<br/>Ruangan tidak siku.' : ' — siku ✓'}</div>`;
        if (off) html += `<button type="button" data-act="apply">Terapkan koreksi sudut</button>`;
      }
    }
    box.innerHTML = html;
    box.querySelectorAll<HTMLInputElement>('[data-diag]').forEach((inp) =>
      inp.addEventListener('change', () => {
        if (inp.dataset.diag === '13') this.d13 = inp.value;
        else this.d24 = inp.value;
        this.renderCalc();
      }),
    );
    box.querySelector('[data-act="apply"]')?.addEventListener('click', () => this.applyAngles());
  }

  private applyAngles() {
    const segs = this.segs();
    const ang = suggestQuadAngles(
      segs.map((s) => s.length),
      Number.isFinite(num(this.d13)) ? num(this.d13) : null,
      Number.isFinite(num(this.d24)) ? num(this.d24) : null,
    );
    // Belok setelah sisi i terjadi di titik i+2 (indeks ang[i+1]).
    for (let i = 0; i < 3; i++) {
      const a = ang[i + 1];
      if (a != null) this.rows[i].angle = String(Math.round((180 - a) * 100) / 100);
    }
    toast('Sudut belok diperbarui dari diagonal.', 'ok');
    if (this.el) this.render(this.el);
  }

  private create() {
    if (!this.start) {
      toast('Pilih titik awal dulu (ketuk denah atau isi x, y).', 'warn');
      return;
    }
    const segs = this.segs();
    if (segs.length < 3) {
      toast('Isi minimal 3 sisi.', 'warn');
      return;
    }
    const pts = walkPoints(this.start, this.heading, segs);
    const err = closureError(pts);
    if (err > 2 && !confirm(`Selisih penutupan ${fmtCm(err)} cm (lebih dari 2 cm).\nTetap buat ruangan? Selisih akan dibagi rata ke semua sudut.`)) return;
    const closed = distributeClosure(pts);
    let diags: [number | null, number | null] | null = null;
    const d13 = num(this.d13);
    const d24 = num(this.d24);
    if (closed.length === 4 && (Number.isFinite(d13) || Number.isFinite(d24))) {
      // Simpan sebagai [barat daya→timur laut, tenggara→barat laut].
      const sw = closed.reduce((b, p, i) => (p.x + p.y < closed[b].x + closed[b].y ? i : b), 0);
      const a13 = Number.isFinite(d13) ? d13 : null;
      const a24 = Number.isFinite(d24) ? d24 : null;
      diags = sw % 2 === 0 ? [a13, a24] : [a24, a13];
    }
    let roomId = '';
    const e = this.store.commit((plan) => {
      const props: Partial<Room> = { type: this.type, measured: true, measuredDiagonals: diags };
      if (this.name.trim()) props.name = this.name.trim();
      const r = addRoomFromInnerPolygon(plan, closed, this.thickness, props);
      if (!r) return 'Gagal membuat ruangan dari ukuran ini.';
      roomId = r.id;
    });
    if (e) {
      toast(e, 'error');
      return;
    }
    toast('Ruangan dibuat dan ditandai "Sudah diukur".', 'ok');
    this.rows = Array.from({ length: 4 }, () => ({ length: '', dir: 'R' as const, angle: '90' }));
    this.d13 = '';
    this.d24 = '';
    this.name = '';
    this.start = null;
    this.editor.walkPreview = null;
    this.editor.walkStart = null;
    this.editor.setTool('select');
    this.store.select({ kind: 'room', id: roomId });
  }
}
