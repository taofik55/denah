// Bantuan untuk pengguna awam: dialog "Ruangan dari ukuran", kartu sambutan saat denah kosong, dan petunjuk.
import type { Plan, Room, RoomType } from '../model/types';
import { ROOM_TYPES } from '../model/plan';
import { activeIndex, storeyPlan } from '../model/storeys';
import { addRoomFromInnerPolygon } from '../geometry/edit';
import { modal } from './projectsDialog';
import { esc } from './dialogs';
import { icon } from './icons';

export type RoomSide = 'east' | 'west' | 'north' | 'south' | 'origin';

export interface QuickRoomSpec {
  name: string;
  type: RoomType;
  /** Ukuran sisi dalam (plester ke plester), cm. */
  width: number;
  depth: number;
  thickness: number;
  side: RoomSide;
}

const SIDES: { value: RoomSide; label: string; arrow: string }[] = [
  { value: 'north', label: 'Utara', arrow: '↑' },
  { value: 'west', label: 'Barat', arrow: '←' },
  { value: 'east', label: 'Timur', arrow: '→' },
  { value: 'south', label: 'Selatan', arrow: '↓' },
];

function bounds(plan: Plan): { minX: number; minY: number; maxX: number; maxY: number } | null {
  if (!plan.nodes.length) return null;
  const xs = plan.nodes.map((n) => n.x);
  const ys = plan.nodes.map((n) => n.y);
  return { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) };
}

/**
 * Sudut kiri bawah (barat daya) sisi dalam ruangan baru. Ruangan ditempel ke sisi bangunan yang ada sehingga
 * tembok bersama menyatu; denah kosong mulai dari titik nol (atau sejajar sudut lantai bawah).
 */
export function quickRoomOrigin(plan: Plan, s: Pick<QuickRoomSpec, 'width' | 'depth' | 'thickness' | 'side'>): { x: number; y: number } {
  const h = s.thickness / 2;
  const b = bounds(plan);
  if (!b || s.side === 'origin') {
    const i = activeIndex(plan);
    const below = i > 0 ? bounds(storeyPlan(plan, i - 1)) : null;
    const base = b && s.side === 'origin' ? null : below;
    return base ? { x: base.minX + h, y: base.minY + h } : { x: h, y: h };
  }
  switch (s.side) {
    case 'east':
      return { x: b.maxX + h, y: b.minY + h };
    case 'west':
      return { x: b.minX - h - s.width, y: b.minY + h };
    case 'north':
      return { x: b.minX + h, y: b.maxY + h };
    case 'south':
      return { x: b.minX + h, y: b.minY - h - s.depth };
  }
}

/** Tambah ruangan persegi dari ukuran sisi dalam. Mengembalikan ruangan baru (atau pesan galat). */
export function addQuickRoom(plan: Plan, s: QuickRoomSpec): Room | string {
  if (!(s.width >= 30 && s.depth >= 30)) return 'Lebar dan panjang minimal 30 cm.';
  if (!(s.thickness > 0 && s.thickness <= 60)) return 'Tebal tembok 1–60 cm.';
  const o = quickRoomOrigin(plan, s);
  const inner = [
    { x: o.x, y: o.y },
    { x: o.x + s.width, y: o.y },
    { x: o.x + s.width, y: o.y + s.depth },
    { x: o.x, y: o.y + s.depth },
  ];
  const room = addRoomFromInnerPolygon(plan, inner, s.thickness, { name: s.name, type: s.type, ceilingHeight: plan.settings.defaultCeilingHeight });
  return room ?? 'Ruangan tidak terbentuk. Coba letak lain.';
}

const DEFAULT_NAMES: Partial<Record<RoomType, string>> = {
  kamar: 'Kamar',
  ruang_bersama: 'Ruang tamu',
  dapur_servis: 'Dapur',
  km_wc: 'Kamar mandi',
  tangga: 'Tangga',
  luar: 'Teras',
  sumur_cahaya: 'Taman',
};

/** Dialog "Ruangan dari ukuran". */
export function promptQuickRoom(plan: Plan): Promise<QuickRoomSpec | null> {
  const empty = !plan.nodes.length;
  const lastSide = (sessionStorage.getItem('denah3d.qrSide') as RoomSide | null) ?? 'east';
  let side: RoomSide = empty ? 'origin' : lastSide === 'origin' ? 'east' : lastSide;
  const t = plan.settings.defaultWallThickness;
  return new Promise((resolve) => {
    const { wrap, close } = modal(`
      <form class="quick-room">
        <h3>${icon('room')} Ruangan dari ukuran</h3>
        <p class="hint">Isi ukuran <b>bagian dalam</b> ruangan (dari tembok ke tembok, tanpa tebal tembok). Tembok dibuat otomatis.</p>
        <div class="row">
          <label class="field"><span>Jenis</span><select name="type">${ROOM_TYPES.map((r) => `<option value="${r.value}">${esc(r.label)}</option>`).join('')}</select></label>
          <label class="field"><span>Nama</span><input name="name" type="text" value="Kamar" /></label>
        </div>
        <div class="row">
          <label class="field"><span>Lebar (barat–timur), cm</span><input name="w" type="number" inputmode="decimal" step="any" min="30" value="300" required /></label>
          <label class="field"><span>Panjang (selatan–utara), cm</span><input name="d" type="number" inputmode="decimal" step="any" min="30" value="300" required /></label>
        </div>
        <label class="field"><span>Tebal tembok, cm</span><input name="t" type="number" inputmode="decimal" step="any" value="${t}" /></label>
        <div class="field qr-side" ${empty ? 'hidden' : ''}><span>Tempel di sisi bangunan yang sudah ada</span>
          <div class="qr-compass">
            ${SIDES.map((s) => `<button type="button" data-side="${s.value}" class="qr-${s.value}${s.value === side ? ' on' : ''}">${s.arrow} ${s.label}</button>`).join('')}
            <span class="qr-house">${icon('home', 22)}</span>
          </div>
        </div>
        <p class="hint qr-area"></p>
        <div class="row end">
          <button type="button" data-act="cancel">Batal</button>
          <button type="submit" class="primary">${icon('plus', 18)} Buat ruangan</button>
        </div>
      </form>`);
    const form = wrap.querySelector('form')!;
    const f = (n: string) => form.elements.namedItem(n) as HTMLInputElement & HTMLSelectElement;
    const num = (n: string) => parseFloat(f(n).value.replace(',', '.'));
    let nameTouched = false;
    f('name').addEventListener('input', () => (nameTouched = true));
    f('type').addEventListener('change', () => {
      if (!nameTouched) f('name').value = DEFAULT_NAMES[f('type').value as RoomType] ?? 'Ruangan';
    });
    const area = wrap.querySelector<HTMLElement>('.qr-area')!;
    const upd = () => {
      const w = num('w');
      const d = num('d');
      area.textContent = w > 0 && d > 0 ? `Luas dalam ${((w * d) / 10000).toFixed(2)} m² (${(w / 100).toFixed(2)} × ${(d / 100).toFixed(2)} m).` : '';
    };
    form.addEventListener('input', upd);
    upd();
    wrap.querySelectorAll<HTMLButtonElement>('[data-side]').forEach((b) =>
      b.addEventListener('click', () => {
        side = b.dataset.side as RoomSide;
        wrap.querySelectorAll('[data-side]').forEach((x) => x.classList.toggle('on', x === b));
      }),
    );
    let done = false;
    const finish = (r: QuickRoomSpec | null) => {
      if (done) return;
      done = true;
      close();
      resolve(r);
    };
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const w = num('w');
      const d = num('d');
      if (!(w >= 30 && d >= 30)) {
        area.textContent = 'Lebar dan panjang minimal 30 cm.';
        return;
      }
      if (!empty) sessionStorage.setItem('denah3d.qrSide', side);
      finish({
        name: f('name').value.trim() || 'Ruangan',
        type: f('type').value as RoomType,
        width: w,
        depth: d,
        thickness: num('t') > 0 ? num('t') : t,
        side,
      });
    });
    wrap.querySelector('[data-act="cancel"]')!.addEventListener('click', () => finish(null));
    new MutationObserver((_, obs) => {
      if (!wrap.isConnected) {
        obs.disconnect();
        finish(null);
      }
    }).observe(document.body, { childList: true });
    setTimeout(() => f('w').select(), 30);
  });
}

/** Pilihan saat menambah lantai: salin tembok lantai teratas atau mulai kosong. */
export function promptStoreyAdd(topName: string): Promise<'copy' | 'empty' | null> {
  return new Promise((resolve) => {
    const { wrap, close } = modal(`
      <h3>${icon('layers')} Tambah lantai</h3>
      <p class="hint">Lantai baru diletakkan di atas ${esc(topName)}. Ketinggiannya bisa diatur nanti di panel Denah → Lantai.</p>
      <div class="empty-actions">
        <button type="button" data-v="copy" class="primary">${icon('copy', 26)}<span><b>Salin tembok ${esc(topName)}</b><small>Mulai dari denah lantai bawah, lalu ubah seperlunya.</small></span></button>
        <button type="button" data-v="empty">${icon('plus', 26)}<span><b>Lantai kosong</b><small>Lantai bawah tampil samar sebagai panduan.</small></span></button>
      </div>
      <div class="row end"><button type="button" data-v="">Batal</button></div>`);
    let done = false;
    const finish = (r: 'copy' | 'empty' | null) => {
      if (done) return;
      done = true;
      close();
      resolve(r);
    };
    wrap.querySelectorAll<HTMLButtonElement>('[data-v]').forEach((b) => b.addEventListener('click', () => finish((b.dataset.v || null) as 'copy' | 'empty' | null)));
    new MutationObserver((_, obs) => {
      if (!wrap.isConnected) {
        obs.disconnect();
        finish(null);
      }
    }).observe(document.body, { childList: true });
    wrap.querySelector<HTMLButtonElement>('[data-v="copy"]')!.focus();
  });
}

// ---------------------------------------------------------------- kartu sambutan

export interface EmptyStateActions {
  quickRoom: () => void;
  drawWalls: () => void;
  measure: () => void;
  sample: (() => void) | null;
  copyBelow: (() => void) | null;
  help: () => void;
}

/** Kartu sambutan di atas denah 2D saat lantai aktif masih kosong. */
export class EmptyState {
  private el: HTMLElement;
  private key = '';
  dismissed = false;

  constructor(root: HTMLElement, private actions: EmptyStateActions) {
    this.el = document.createElement('div');
    this.el.className = 'empty-state';
    this.el.hidden = true;
    root.appendChild(this.el);
    this.el.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-es]');
      if (!b) return;
      const a = b.dataset.es!;
      if (a === 'close') {
        this.dismissed = true;
        this.el.hidden = true;
        return;
      }
      const fn = { room: actions.quickRoom, wall: actions.drawWalls, measure: actions.measure, sample: actions.sample, below: actions.copyBelow, help: actions.help }[a];
      fn?.();
    });
  }

  update(show: boolean, ctx: { storeyName: string; upper: boolean; hasSample: boolean }) {
    if (!show) {
      this.el.hidden = true;
      this.dismissed = false;
      return;
    }
    if (this.dismissed) return;
    const key = `${ctx.storeyName}|${ctx.upper}|${ctx.hasSample}`;
    if (key !== this.key) {
      this.key = key;
      const item = (k: string, ic: string, title: string, sub: string, primary = false) =>
        `<button type="button" data-es="${k}" class="${primary ? 'primary' : ''}">${icon(ic, 26)}<span><b>${title}</b><small>${sub}</small></span></button>`;
      this.el.innerHTML = `<div class="empty-card" role="dialog" aria-label="Mulai">
        <h2>${ctx.upper ? `${esc(ctx.storeyName)} masih kosong` : 'Mulai menggambar denah'}</h2>
        <p>${ctx.upper ? 'Lantai bawah tampil samar sebagai panduan. Pilih cara mulai:' : 'Pilih cara paling mudah untuk Anda:'}</p>
        <div class="empty-actions">
          ${item('room', 'room', 'Ruangan dari ukuran', 'Ketik lebar × panjang, tembok dibuat otomatis. Paling mudah.', true)}
          ${ctx.upper && this.actions.copyBelow ? item('below', 'layers', 'Salin tembok lantai bawah', 'Mulai dari denah lantai bawah, lalu ubah seperlunya.') : ''}
          ${item('measure', 'ruler', 'Ukur keliling', 'Punya meteran? Masukkan panjang tiap sisi sambil berjalan keliling.')}
          ${item('wall', 'wall', 'Gambar tembok', 'Ketuk titik ke titik di denah, bebas bentuk.')}
          ${ctx.hasSample && this.actions.sample ? item('sample', 'home', 'Muat rumah contoh', 'Rumah satu lantai siap pakai untuk dicoba-coba.') : ''}
        </div>
        <div class="empty-foot">
          <button type="button" data-es="help">${icon('book', 18)} Petunjuk</button>
          <button type="button" data-es="close">Tutup</button>
        </div>
      </div>`;
    }
    this.el.hidden = false;
  }
}

// ---------------------------------------------------------------- petunjuk

const K = (...keys: string[]) => keys.map((k) => `<kbd>${k}</kbd>`).join(' + ');

export function openHelp() {
  const sec = (ic: string, title: string, body: string) => `<h4>${icon(ic, 18)} ${title}</h4>${body}`;
  const { wrap } = modal(
    `<h3>Petunjuk</h3>
    <div class="help-body">
      ${sec(
        'sparkle',
        'Mulai cepat',
        `<ol class="help-steps">
          <li>Klik <b>Ruangan</b> di bilah kiri, isi lebar × panjang bagian dalam. Ulangi dan tempel di sisi timur/barat/utara/selatan untuk ruangan berikutnya.</li>
          <li>Klik <b>Pintu & jendela</b>, pilih jenis, lalu ketuk tembok.</li>
          <li>Klik <b>Perabot</b>, pilih barang (kasur, sofa, mobil, tangga…), lalu ketuk denah.</li>
          <li>Lihat hasilnya di <b>3D</b>. Semua tersimpan otomatis di browser ini.</li>
        </ol>`,
      )}
      ${sec(
        'pointer',
        'Memilih & mengubah',
        `<ul>
          <li>Ketuk benda untuk memilih; detailnya muncul di panel kanan (di HP: panel bawah).</li>
          <li>Seret titik sudut, perabot, atau bukaan untuk memindah. Ada magnet agar tetap lurus; tahan <kbd>Shift</kbd> untuk mengunci arah.</li>
          <li>Ketuk angka ukuran di denah untuk mengetik panjang baru.</li>
          <li><kbd>Shift</kbd> + klik pintu/jendela/perabot untuk memilih beberapa sekaligus (2D & 3D), lalu seret salah satunya untuk menggeser semuanya.</li>
          <li>Pilih satu benda, tahan <kbd>Alt</kbd>, arahkan kursor ke benda lain: jaraknya muncul (2D & 3D).</li>
          <li>Tembok terpilih: seret badannya untuk menggeser, tembok di ujungnya ikut memanjang/memendek.</li>
          <li>Salah? Tombol <b>Urungkan</b> di atas (${K('Ctrl', 'Z')}).</li>
        </ul>`,
      )}
      ${sec(
        'wall',
        'Tembok, pagar & pemisah',
        `<ul>
          <li>Alat Tembok: ketuk titik ke titik, atau ketik panjang (cm) lalu <kbd>Enter</kbd> / tombol arah. Ketuk dua kali untuk berhenti.</li>
          <li>Pagar dan Pemisah (batas ruangan tanpa tembok) dipilih di bilah opsi alat.</li>
          <li>Ukur keliling: untuk mencatat hasil meteran sisi demi sisi; panel menunjukkan selisih agar ruangan tertutup rapi.</li>
          <li>Tembok terpilih bisa diberi <b>Lekukan</b> (ceruk/tonjolan) dan cat.</li>
        </ul>`,
      )}
      ${sec(
        'layers',
        'Lantai 2',
        `<ul>
          <li>Tab <b>Lt 1 / Lt 2</b> di atas memilih lantai yang sedang diedit. Tombol <b>+</b> menambah lantai.</li>
          <li>Lantai bawah tampil samar di 2D sebagai panduan; ujung temboknya bisa dipakai menempel.</li>
        </ul>`,
      )}
      ${sec(
        'cube',
        'Tampilan 3D',
        `<ul>
          <li>Seret untuk memutar, roda mouse / cubit untuk zoom. Mode <b>Jalan</b>: ${K('W')} ${K('A')} ${K('S')} ${K('D')} atau panah, <kbd>Q</kbd>/<kbd>E</kbd> putar.</li>
          <li>Bukaan di 3D bisa diseret; titik biru mengubah lebar/tinggi.</li>
        </ul>`,
      )}
      ${sec(
        'folder',
        'Proyek & simpan',
        `<ul>
          <li>Tombol nama proyek (kiri atas): ganti proyek atau buat <b>Sandbox</b> untuk rumah lain.</li>
          <li><b>Menu → Simpan ke file</b> untuk cadangan (JSON, bisa dibuka lagi / diimpor ke Blender).</li>
        </ul>`,
      )}
      ${sec(
        'keyboard',
        'Pintasan keyboard',
        `<table class="kbd-table">
          <tr><td><kbd>V</kbd></td><td>Pilih</td><td><kbd>N</kbd></td><td>Ruangan dari ukuran</td></tr>
          <tr><td><kbd>T</kbd></td><td>Tembok</td><td><kbd>B</kbd></td><td>Pintu & jendela</td></tr>
          <tr><td><kbd>P</kbd></td><td>Perabot</td><td><kbd>U</kbd></td><td>Ukur keliling</td></tr>
          <tr><td>${K('Ctrl', 'Z')}</td><td>Urungkan</td><td>${K('Ctrl', 'Y')}</td><td>Ulangi</td></tr>
          <tr><td>${K('Ctrl', 'C')}</td><td>Salin bukaan/perabot</td><td>${K('Ctrl', 'V')}</td><td>Tempel (ketuk tujuan)</td></tr>
          <tr><td><kbd>R</kbd></td><td>Putar perabot 90°</td><td><kbd>Del</kbd></td><td>Hapus pilihan</td></tr>
          <tr><td><kbd>Esc</kbd></td><td>Selesai / batal</td><td><kbd>F</kbd></td><td>Paskan tampilan</td></tr>
          <tr><td><kbd>Spasi</kbd> + seret</td><td>Geser denah</td><td><kbd>?</kbd></td><td>Petunjuk ini</td></tr>
          <tr><td><kbd>Shift</kbd> + klik</td><td>Pilih banyak</td><td><kbd>Alt</kbd> + arahkan</td><td>Lihat jarak</td></tr>
        </table>`,
      )}
      <p class="hint">Arah: x = barat→timur, y = selatan→utara. Satuan input cm, file ekspor meter.</p>
    </div>
    <div class="row end"><button type="button" class="primary" data-act="ok">Mengerti</button></div>`,
    true,
  );
  wrap.querySelector<HTMLButtonElement>('[data-act="ok"]')!.addEventListener('click', () => wrap.remove());
  wrap.querySelector<HTMLButtonElement>('[data-act="ok"]')!.focus();
}
