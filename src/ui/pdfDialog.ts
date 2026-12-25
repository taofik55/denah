// Dialog "Ekspor PDF (gambar kerja)": atur isi gambar, lihat pratinjau per lembar, unduh PDF untuk tukang.
import type { Plan } from '../model/types';
import { type BlueprintOptions, type BlueprintShow, PAPERS, SCALES, buildBlueprint, defaultBlueprintOptions } from '../export/blueprint';
import { type ImageData, pageToSvg } from '../export/draw';
import { pdfDocument } from '../export/pdf';
import { modal } from './projectsDialog';
import { esc, toast } from './dialogs';
import { icon } from './icons';
import { tr } from '../i18n/i18n';

const KEY = 'denah3d.pdfOptions';

const SHOW_GROUPS: { title: string; items: [keyof BlueprintShow, string][] }[] = [
  {
    title: 'Ruangan',
    items: [
      ['roomNames', 'Nama ruangan'],
      ['roomSizes', 'Ukuran ruangan (P × L)'],
      ['roomAreas', 'Luas (m²)'],
      ['floorInfo', 'Level & penutup lantai'],
    ],
  },
  {
    title: 'Garis ukuran',
    items: [
      ['dimsRoom', 'Ukuran dalam tiap sisi ruangan'],
      ['dimsOverall', 'Rantai ukuran luar (as tembok & total)'],
      ['dimsWall', 'Panjang tembok lepas / pagar'],
    ],
  },
  {
    title: 'Pintu & jendela',
    items: [
      ['openingTags', 'Kode kusen (P1, J1, …)'],
      ['doorSwing', 'Arah bukaan pintu'],
    ],
  },
  {
    title: 'Isi denah',
    items: [
      ['stairs', 'Tangga'],
      ['voids', 'Void tangga (lantai atas)'],
      ['furniture', 'Perabot'],
      ['furnitureLabels', 'Nama perabot'],
    ],
  },
  {
    title: 'Lahan & penunjuk',
    items: [
      ['lot', 'Batas kavling'],
      ['lotDims', 'Ukuran sisi kavling'],
      ['road', 'Jalan'],
      ['grid', 'Grid 1 m'],
      ['north', 'Arah utara'],
      ['scaleBar', 'Skala garis'],
    ],
  },
];

type Preset = { label: string; hint: string; apply: (o: BlueprintOptions) => void };
const PRESETS: Preset[] = [
  {
    label: 'Untuk tukang',
    hint: 'Lengkap: semua ukuran, kode kusen, daftar ruangan & kusen, tanpa perabot, hitam-putih.',
    apply: (o) => {
      Object.assign(o.show, {
        roomNames: true, roomSizes: true, roomAreas: true, floorInfo: true, dimsRoom: true, dimsOverall: true, dimsWall: true,
        openingTags: true, doorSwing: true, stairs: true, voids: true, furniture: false, furnitureLabels: false, lot: true, lotDims: true, north: true, scaleBar: true,
      });
      o.color = false;
      o.pages = { rooms: true, openings: true, view3d: false };
    },
  },
  {
    label: 'Denah saja',
    hint: 'Ringkas: nama, luas, ukuran luar. Tanpa daftar.',
    apply: (o) => {
      Object.assign(o.show, {
        roomNames: true, roomSizes: false, roomAreas: true, floorInfo: false, dimsRoom: false, dimsOverall: true, dimsWall: false,
        openingTags: false, doorSwing: true, furniture: false, furnitureLabels: false, grid: false,
      });
      o.pages = { rooms: false, openings: false, view3d: false };
    },
  },
  {
    label: 'Presentasi',
    hint: 'Berwarna dengan perabot dan gambar 3D, untuk keluarga/pemilik.',
    apply: (o) => {
      Object.assign(o.show, { roomNames: true, roomAreas: true, roomSizes: true, furniture: true, furnitureLabels: false, dimsRoom: false, dimsOverall: true, openingTags: false });
      o.color = true;
      o.pages = { rooms: true, openings: false, view3d: true };
    },
  },
];

function loadSaved(plan: Plan): BlueprintOptions {
  const o = defaultBlueprintOptions(plan);
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (s && typeof s === 'object') {
      for (const k of ['paper', 'orientation', 'scale', 'unit', 'color', 'author'] as const) if (k in s) (o as unknown as Record<string, unknown>)[k] = s[k];
      if (s.show) Object.assign(o.show, s.show);
      if (s.pages) Object.assign(o.pages, s.pages);
    }
  } catch {
    /* abaikan */
  }
  if (!PAPERS[o.paper]) o.paper = 'A3';
  return o;
}

function save(o: BlueprintOptions) {
  try {
    const { paper, orientation, scale, unit, color, author, show, pages } = o;
    localStorage.setItem(KEY, JSON.stringify({ paper, orientation, scale, unit, color, author, show, pages }));
  } catch {
    /* abaikan */
  }
}

/** PNG data URL → JPEG (latar putih) untuk disisipkan ke PDF. */
async function toJpeg(png: string): Promise<ImageData | null> {
  const img = new Image();
  img.src = png;
  try {
    await img.decode();
  } catch {
    return null;
  }
  const max = 2000;
  const r = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(img.naturalWidth * r));
  c.height = Math.max(1, Math.round(img.naturalHeight * r));
  const g = c.getContext('2d')!;
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, c.width, c.height);
  g.drawImage(img, 0, 0, c.width, c.height);
  const dataUrl = c.toDataURL('image/jpeg', 0.9);
  const bin = atob(dataUrl.split(',')[1]);
  const jpeg = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) jpeg[i] = bin.charCodeAt(i);
  return { jpeg, pw: c.width, ph: c.height, dataUrl };
}

const safeName = (s: string) => s.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'denah';

export function openPdfDialog(plan: Plan, ctx: { capture3d: () => string | null }) {
  const o = loadSaved(plan);
  const storeyBoxes = plan.storeys
    .map((s, i) => `<label class="chk"><input type="checkbox" data-storey="${i}" ${o.storeys.includes(i) ? 'checked' : ''}/> ${esc(s.name)}</label>`)
    .join('');
  const showHtml = SHOW_GROUPS.map(
    (g) => `<fieldset><legend>${esc(g.title)}</legend>${g.items
      .map(([k, l]) => `<label class="chk"><input type="checkbox" data-show="${k}" ${o.show[k] ? 'checked' : ''}/> ${esc(l)}</label>`)
      .join('')}</fieldset>`,
  ).join('');
  const sel = (name: string, opts: [string | number, string][], v: string | number) =>
    `<select data-o="${name}">${opts.map(([val, l]) => `<option value="${val}" ${String(val) === String(v) ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
  const { wrap, close } = modal(
    `<div class="pdf-dlg">
      <div class="pdf-head"><h3>${icon('download', 18)} Ekspor PDF — gambar kerja</h3><button type="button" class="icon-btn" data-act="close" aria-label="Tutup">${icon('close', 18)}</button></div>
      <div class="pdf-body">
        <div class="pdf-opts">
          <div class="field"><span>Mulai dari contoh</span><div class="seg pdf-presets">${PRESETS.map((p, i) => `<button type="button" data-preset="${i}" title="${esc(p.hint)}">${esc(p.label)}</button>`).join('')}</div></div>
          <div class="row">
            <label class="field"><span>Kertas</span>${sel('paper', Object.keys(PAPERS).map((k) => [k, k]), o.paper)}</label>
            <label class="field"><span>Orientasi</span>${sel('orientation', [['auto', 'Otomatis'], ['landscape', 'Mendatar'], ['portrait', 'Tegak']], o.orientation)}</label>
          </div>
          <div class="row">
            <label class="field"><span>Skala</span>${sel('scale', [[0, 'Otomatis (pas kertas)'], ...SCALES.filter((s) => s >= 20 && s <= 500).map((s): [number, string] => [s, `1 : ${s}`])], o.scale)}</label>
            <label class="field"><span>Satuan ukuran</span>${sel('unit', [['cm', 'cm (sentimeter)'], ['m', 'm (meter)'], ['mm', 'mm (milimeter)']], o.unit)}</label>
          </div>
          <label class="field"><span>Warna</span>${sel('color', [['0', 'Hitam-putih (hemat tinta, fotokopi jelas)'], ['1', 'Berwarna (warna lantai ruangan)']], o.color ? '1' : '0')}</label>
          <fieldset><legend>Lantai yang dicetak</legend>${storeyBoxes}</fieldset>
          ${showHtml}
          <fieldset><legend>Lembar tambahan</legend>
            <label class="chk"><input type="checkbox" data-page="rooms" ${o.pages.rooms ? 'checked' : ''}/> Daftar ruangan & luas (KDB/KLB)</label>
            <label class="chk"><input type="checkbox" data-page="openings" ${o.pages.openings ? 'checked' : ''}/> Daftar kusen pintu/jendela + tampak</label>
            <label class="chk"><input type="checkbox" data-page="view3d" ${o.pages.view3d ? 'checked' : ''}/> Gambar 3D (tampilan 3D saat ini)</label>
          </fieldset>
          <fieldset><legend>Kop gambar</legend>
            <label class="field"><span>Judul proyek</span><input type="text" data-o="title" value="${esc(o.title)}"/></label>
            <div class="row">
              <label class="field"><span>Pemilik</span><input type="text" data-o="owner" value="${esc(o.owner)}" placeholder="Nama pemilik rumah"/></label>
              <label class="field"><span>Digambar oleh</span><input type="text" data-o="author" value="${esc(o.author)}"/></label>
            </div>
            <label class="field"><span>Tanggal</span><input type="text" data-o="date" value="${esc(o.date)}"/></label>
            <label class="field"><span>Catatan untuk tukang</span><textarea data-o="notes" rows="3" placeholder="Mis. pondasi batu kali, kolom 15×15, keramik 60×60…">${esc(o.notes)}</textarea></label>
          </fieldset>
        </div>
        <div class="pdf-preview">
          <div class="pdf-nav">
            <button type="button" data-nav="-1" aria-label="Lembar sebelumnya">‹</button>
            <span data-pageinfo></span>
            <button type="button" data-nav="1" aria-label="Lembar berikutnya">›</button>
          </div>
          <div class="pdf-warn" data-warn hidden></div>
          <div class="pdf-sheet" data-sheet></div>
        </div>
      </div>
      <div class="row end pdf-foot">
        <span class="hint" data-summary></span>
        <button type="button" data-act="cancel">Batal</button>
        <button type="button" class="primary" data-act="download">${icon('download', 16)} Unduh PDF</button>
      </div>
    </div>`,
    true,
  );
  wrap.querySelector('.dialog')!.classList.add('pdf');
  let image: ImageData | null = null;
  let pageIx = 0;
  let timer = 0;
  let bp = buildBlueprint(plan, o, image);

  const render = () => {
    bp = buildBlueprint(plan, o, image);
    pageIx = Math.min(pageIx, bp.pages.length - 1);
    const pg = bp.pages[pageIx];
    wrap.querySelector('[data-sheet]')!.innerHTML = pg ? pageToSvg(pg) : '';
    wrap.querySelector('[data-pageinfo]')!.textContent = pg ? `Lembar ${pageIx + 1} / ${bp.pages.length} · ${pg.title}` : 'Tidak ada lembar';
    const warn = wrap.querySelector<HTMLElement>('[data-warn]')!;
    warn.hidden = !bp.warnings.length;
    warn.textContent = bp.warnings.join(' ');
    wrap.querySelector('[data-summary]')!.textContent = `${bp.pages.length} lembar · ${o.paper} ${bp.landscape ? 'mendatar' : 'tegak'} · skala 1:${bp.scale}`;
  };
  const later = () => {
    clearTimeout(timer);
    timer = window.setTimeout(render, 120);
  };
  const syncInputs = () => {
    wrap.querySelectorAll<HTMLInputElement>('[data-show]').forEach((el) => (el.checked = o.show[el.dataset.show as keyof BlueprintShow]));
    wrap.querySelectorAll<HTMLInputElement>('[data-page]').forEach((el) => (el.checked = o.pages[el.dataset.page as keyof BlueprintOptions['pages']]));
    wrap.querySelector<HTMLSelectElement>('[data-o="color"]')!.value = o.color ? '1' : '0';
  };
  const ensureImage = async () => {
    if (!o.pages.view3d || image) return;
    const png = ctx.capture3d();
    image = png ? await toJpeg(png) : null;
  };

  wrap.addEventListener('input', (e) => {
    const t = e.target as HTMLInputElement;
    const k = t.dataset.o;
    if (k === 'title' || k === 'owner' || k === 'author' || k === 'date' || k === 'notes') {
      o[k] = t.value;
      later();
    }
  });
  wrap.addEventListener('change', async (e) => {
    const t = e.target as HTMLInputElement;
    if (t.dataset.show) o.show[t.dataset.show as keyof BlueprintShow] = t.checked;
    else if (t.dataset.page) {
      o.pages[t.dataset.page as keyof BlueprintOptions['pages']] = t.checked;
      await ensureImage();
    } else if (t.dataset.storey != null) {
      const i = Number(t.dataset.storey);
      o.storeys = t.checked ? [...new Set([...o.storeys, i])].sort((a, b) => a - b) : o.storeys.filter((x) => x !== i);
    } else if (t.dataset.o === 'paper') o.paper = t.value as BlueprintOptions['paper'];
    else if (t.dataset.o === 'orientation') o.orientation = t.value as BlueprintOptions['orientation'];
    else if (t.dataset.o === 'scale') o.scale = Number(t.value);
    else if (t.dataset.o === 'unit') o.unit = t.value as BlueprintOptions['unit'];
    else if (t.dataset.o === 'color') o.color = t.value === '1';
    else return;
    save(o);
    render();
  });
  wrap.addEventListener('click', async (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('button');
    if (!b) return;
    if (b.dataset.preset != null) {
      PRESETS[Number(b.dataset.preset)].apply(o);
      syncInputs();
      await ensureImage();
      save(o);
      render();
      toast(PRESETS[Number(b.dataset.preset)].hint, 'info');
    } else if (b.dataset.nav) {
      pageIx = Math.max(0, Math.min(bp.pages.length - 1, pageIx + Number(b.dataset.nav)));
      render();
    } else if (b.dataset.act === 'close' || b.dataset.act === 'cancel') close();
    else if (b.dataset.act === 'download') {
      render();
      if (!bp.pages.length) return toast('Tidak ada lembar untuk dicetak.', 'warn');
      const bytes = pdfDocument(bp.pages, { title: o.title, author: o.author });
      const blob = new Blob([bytes], { type: 'application/pdf' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = tr(`${safeName(o.title)} - gambar kerja.pdf`);
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      save(o);
      toast(`PDF ${bp.pages.length} lembar diunduh. Cetak dengan skala 100% (ukuran asli) supaya skala 1:${bp.scale} tepat.`, 'ok', 6000);
    }
  });
  void ensureImage().then(render);
  render();
}
