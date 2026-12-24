// Dialog proyek: pilih proyek, buat sandbox baru, ganti nama, hapus.
import type { ProjectInfo } from '../model/projects';
import { fmtArea, fmtCm, type SandboxOptions } from '../model/plan';
import { type LandSource, landArea, landSize } from '../model/lands';
import { esc } from './dialogs';

export function modal(html: string, wide = false): { wrap: HTMLElement; close: () => void } {
  const wrap = document.createElement('div');
  wrap.className = 'modal';
  wrap.innerHTML = `<div class="dialog${wide ? ' wide' : ''}" role="dialog" aria-modal="true">${html}</div>`;
  document.body.appendChild(wrap);
  const close = () => wrap.remove();
  wrap.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') close();
  });
  wrap.addEventListener('pointerdown', (e) => {
    if (e.target === wrap) close();
  });
  return { wrap, close };
}

const fmtDate = (iso: string) => {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('id-ID', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
};

export interface ProjectsDialogActions {
  list: () => ProjectInfo[];
  currentId: () => string;
  open: (id: string) => void;
  createSandbox: () => Promise<void>;
  duplicateCurrent: () => Promise<void>;
  rename: (id: string) => Promise<void>;
  remove: (id: string) => void;
}

export function openProjectsDialog(a: ProjectsDialogActions) {
  const { wrap, close } = modal('', true);
  const box = wrap.querySelector('.dialog')!;
  const render = () => {
    const cur = a.currentId();
    const rows = a
      .list()
      .map(
        (p) => `
        <div class="proj-row${p.id === cur ? ' current' : ''}">
          <div class="proj-info">
            <b>${esc(p.name)}</b>
            <span class="badge ${p.kind}">${p.kind === 'tanjungsari' ? 'Tanjungsari' : 'Sandbox'}</span>
            <span class="muted">${p.id === cur ? 'sedang dibuka' : fmtDate(p.updated)}</span>
          </div>
          <div class="row">
            ${p.id !== cur ? `<button type="button" class="primary" data-pa="open" data-id="${p.id}">Buka</button>` : ''}
            ${p.kind === 'sandbox' ? `<button type="button" data-pa="rename" data-id="${p.id}">Ganti nama</button>` : ''}
            ${p.kind === 'sandbox' ? `<button type="button" class="danger" data-pa="remove" data-id="${p.id}">Hapus</button>` : ''}
          </div>
        </div>`,
      )
      .join('');
    box.innerHTML = `
      <h3>Proyek</h3>
      <p class="hint"><b>Rumah Tanjungsari</b> = denah tetap dengan kavling miring Tanjungsari. <b>Sandbox</b> = denah bebas untuk rumah lain atau coba-coba: ukuran kavling bebas atau tanpa kavling. Semua tersimpan di browser ini.</p>
      <div class="proj-list">${rows}</div>
      <div class="row">
        <button type="button" class="primary" data-pa="new">+ Sandbox baru</button>
        <button type="button" data-pa="dup">Salin denah ini jadi sandbox</button>
      </div>
      <div class="row end"><button type="button" data-pa="close">Tutup</button></div>`;
  };
  render();
  box.addEventListener('click', async (e) => {
    const t = (e.target as HTMLElement).closest<HTMLElement>('[data-pa]');
    if (!t) return;
    const id = t.dataset.id ?? '';
    switch (t.dataset.pa) {
      case 'open':
        a.open(id);
        close();
        break;
      case 'new':
        close();
        await a.createSandbox();
        break;
      case 'dup':
        close();
        await a.duplicateCurrent();
        break;
      case 'rename':
        await a.rename(id);
        render();
        break;
      case 'remove':
        a.remove(id);
        render();
        break;
      case 'close':
        close();
        break;
    }
  });
}

/** Pilihan tanah untuk proyek baru: tanah tersimpan atau kavling proyek lain. */
export interface LandChoice {
  id: string;
  group: string;
  label: string;
  land: LandSource;
}

/** Ringkasan tanah: luas, ukuran kotak, jalan. */
export function landSummary(l: LandSource): string {
  const [w, d] = landSize(l.polygon);
  return `${fmtArea(landArea(l.polygon))} m² · ${fmtCm(w)} × ${fmtCm(d)} cm · ${l.polygon.length} titik${l.road ? ' · dengan jalan' : ''}`;
}

/** Formulir sandbox baru. lands = tanah yang bisa diikuti; selected = id tanah yang dipilih di awal. */
export function promptSandbox(defaults: { name: string; lands?: LandChoice[]; selected?: string }): Promise<SandboxOptions | null> {
  const lands = defaults.lands ?? [];
  const groups = [...new Set(lands.map((l) => l.group))];
  const landSel = groups
    .map((g) => `<optgroup label="${esc(g)}">${lands.filter((l) => l.group === g).map((l) => `<option value="${esc(l.id)}" ${l.id === defaults.selected ? 'selected' : ''}>${esc(l.label)}</option>`).join('')}</optgroup>`)
    .join('');
  const start: 'rect' | 'land' | 'none' = lands.length && defaults.selected ? 'land' : 'rect';
  return new Promise((resolve) => {
    const { wrap, close } = modal(`
      <form>
        <h3>Sandbox baru</h3>
        <label class="field"><span>Nama proyek</span><input name="name" type="text" value="${esc(defaults.name)}" required /></label>
        <div class="field"><span>Kavling</span>
          <div class="seg">
            <button type="button" data-lot="rect" class="${start === 'rect' ? 'on' : ''}">Persegi panjang</button>
            ${lands.length ? `<button type="button" data-lot="land" class="${start === 'land' ? 'on' : ''}">Ikuti tanah</button>` : ''}
            <button type="button" data-lot="none">Tanpa kavling</button>
          </div>
        </div>
        <div data-landrow ${start === 'land' ? '' : 'hidden'}>
          <label class="field"><span>Tanah</span><select name="land">${landSel}</select></label>
          <p class="hint" data-landinfo></p>
        </div>
        <div class="row" data-rect ${start === 'rect' ? '' : 'hidden'}>
          <label class="field"><span>Lebar x (cm)</span><input name="w" type="number" inputmode="decimal" step="any" value="1000" /></label>
          <label class="field"><span>Dalam y (cm)</span><input name="d" type="number" inputmode="decimal" step="any" value="1500" /></label>
        </div>
        <div class="row">
          <label class="field"><span>Tinggi plafon (cm)</span><input name="ceil" type="number" inputmode="decimal" step="any" value="300" /></label>
          <label class="field"><span>Tebal tembok (cm)</span><input name="wt" type="number" inputmode="decimal" step="any" value="15" /></label>
        </div>
        <p class="hint">x = kiri→kanan (barat→timur), y = bawah→atas (selatan→utara). Kavling bisa diubah nanti di panel.</p>
        <div class="row end">
          <button type="button" data-act="cancel">Batal</button>
          <button type="submit" class="primary">Buat</button>
        </div>
      </form>`);
    let lot = start;
    const form = wrap.querySelector('form')!;
    const rectRow = wrap.querySelector<HTMLElement>('[data-rect]')!;
    const landRow = wrap.querySelector<HTMLElement>('[data-landrow]')!;
    const landSelect = form.elements.namedItem('land') as HTMLSelectElement | null;
    const chosen = () => lands.find((l) => l.id === landSelect?.value) ?? null;
    const showInfo = () => {
      const c = chosen();
      wrap.querySelector('[data-landinfo]')!.textContent = c ? `${landSummary(c.land)}. Kavling & jalan disalin; denah mulai kosong.` : '';
    };
    landSelect?.addEventListener('change', showInfo);
    showInfo();
    wrap.querySelectorAll<HTMLButtonElement>('[data-lot]').forEach((b) =>
      b.addEventListener('click', () => {
        lot = b.dataset.lot as typeof lot;
        wrap.querySelectorAll('[data-lot]').forEach((x) => x.classList.toggle('on', x === b));
        rectRow.hidden = lot !== 'rect';
        landRow.hidden = lot !== 'land';
      }),
    );
    let done = false;
    const finish = (r: SandboxOptions | null) => {
      if (done) return;
      done = true;
      close();
      resolve(r);
    };
    const val = (n: string) => parseFloat((form.elements.namedItem(n) as HTMLInputElement).value.replace(',', '.'));
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const name = (form.elements.namedItem('name') as HTMLInputElement).value.trim() || 'Sandbox';
      const w = val('w');
      const d = val('d');
      if (lot === 'rect' && !(w > 0 && d > 0)) return;
      const land = lot === 'land' ? chosen()?.land ?? null : null;
      if (lot === 'land' && !land) return;
      finish({ name, lot: lot === 'rect' ? { width: w, depth: d } : null, land, ceilingHeight: val('ceil'), wallThickness: val('wt') });
    });
    wrap.querySelector('[data-act="cancel"]')!.addEventListener('click', () => finish(null));
    // Modal ditutup lewat Esc / ketuk luar → batal.
    new MutationObserver((_, obs) => {
      if (!wrap.isConnected) {
        obs.disconnect();
        finish(null);
      }
    }).observe(document.body, { childList: true });
    setTimeout(() => (form.elements.namedItem('name') as HTMLInputElement).select(), 30);
  });
}

/** Ganti nama sederhana. */
export function promptName(title: string, value: string): Promise<string | null> {
  return new Promise((resolve) => {
    const { wrap, close } = modal(`
      <form>
        <h3>${esc(title)}</h3>
        <label class="field"><span>Nama</span><input name="name" type="text" value="${esc(value)}" required /></label>
        <div class="row end">
          <button type="button" data-act="cancel">Batal</button>
          <button type="submit" class="primary">Simpan</button>
        </div>
      </form>`);
    const form = wrap.querySelector('form')!;
    const input = form.querySelector('input')!;
    let done = false;
    const finish = (r: string | null) => {
      if (done) return;
      done = true;
      close();
      resolve(r);
    };
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      finish(input.value.trim() || null);
    });
    wrap.querySelector('[data-act="cancel"]')!.addEventListener('click', () => finish(null));
    new MutationObserver((_, obs) => {
      if (!wrap.isConnected) {
        obs.disconnect();
        finish(null);
      }
    }).observe(document.body, { childList: true });
    setTimeout(() => input.select(), 30);
  });
}
