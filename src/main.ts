import './styles.css';
import { Store } from './model/store';
import { emptyPlan, sandboxPlan, OPENING_TYPES, OPENING_TYPE_LIST } from './model/plan';
import { buildSamplePlan } from './model/sample';
import { exportJSON, importJSON } from './model/serialize';
import type { FurnitureType, OpeningType, Plan } from './model/types';
import { Projects, TANJUNGSARI_ID, safeStorage } from './model/projects';
import { FURNITURE, FURNITURE_GROUPS, FURNITURE_TYPE_LIST } from './model/furniture';
import { getFurniture, updateFurniture, normAngle } from './geometry/furniture';
import { openProjectsDialog, promptName, promptSandbox } from './ui/projectsDialog';
import { fromAngle } from './geometry/vec';
import { Editor2D, Tool } from './ui/editor2d';
import { View3D } from './ui/view3d';
import { WalkPanel } from './ui/walkPanel';
import { Panel, deleteSelection } from './ui/panel';
import { esc, promptText, toast } from './ui/dialogs';
import { MCP_KEY, McpBridge } from './mcp/bridge';
import { activeStorey, addStorey, switchStorey } from './model/storeys';

const $ = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector<T>(sel)!;

// ---------------------------------------------------------------- proyek

const projects = new Projects(safeStorage());
let projectId = projects.currentId();

const saverFor = (id: string) => (plan: Plan) => {
  const ok = projects.savePlan(id, plan);
  if (ok) projects.touch(id);
  return ok;
};

function loadProjectPlan(id: string): Plan {
  const saved = projects.loadPlan(id);
  if (saved) return saved;
  if (id === TANJUNGSARI_ID) return emptyPlan();
  return sandboxPlan({ name: projects.get(id)?.name ?? 'Sandbox', lot: null });
}

const projectKind = () => projects.get(projectId)?.kind ?? 'tanjungsari';

const store = new Store(loadProjectPlan(projectId), saverFor(projectId));
const editor = new Editor2D($('#view2d'), store);
const view3d = new View3D($('#view3d'), store);
const walk = new WalkPanel(store, editor);
const panel = new Panel($('#panel'), store, editor, walk, { kind: projectKind });
editor.thickness = store.plan.settings.defaultWallThickness;
view3d.onDragged = (msg) => toast(msg, 'ok');
view3d.onBeforeDragCommit = (p) => editor.refitFurniture(p);
view3d.isPasting = () => editor.tool === 'paste';
view3d.onPaste = (wallId, p) => editor.pasteAt(wallId, p);

function syncProjectUI() {
  const info = projects.get(projectId);
  const name = info?.name ?? 'Rumah Tanjungsari';
  $('#projectName').textContent = name;
  document.title = `${name} · Denah 3D`;
  const tanj = projectKind() === 'tanjungsari';
  $('[data-action="load-sample"]').hidden = !tanj;
}

function switchProject(id: string) {
  if (id === projectId) return;
  store.saveNow();
  projectId = id;
  projects.setCurrent(id);
  store.load(loadProjectPlan(id), saverFor(id));
  editor.thickness = store.plan.settings.defaultWallThickness;
  walk.thickness = store.plan.settings.defaultWallThickness;
  setTool('select');
  editor.fit();
  view3d.requestFrame();
  syncProjectUI();
  toast(`Proyek "${projects.get(id)?.name}" dibuka.`, 'ok');
}

async function createSandbox(plan?: Plan, name?: string) {
  let p = plan;
  let n = name;
  if (!p) {
    const o = await promptSandbox({ name: `Sandbox ${projects.list().length}` });
    if (!o) return;
    p = sandboxPlan(o);
    n = o.name;
  }
  store.saveNow();
  p.meta.name = n ?? p.meta.name;
  const info = projects.create(n ?? 'Sandbox', p);
  switchProject(info.id);
}

// ---------------------------------------------------------------- tampilan 2D / 3D / berdampingan

type ViewMode = '2d' | '3d' | 'both';
const narrowMq = window.matchMedia('(max-width: 820px)');
const VIEW_KEY = 'denah3d.view';
let viewMode: ViewMode = ((): ViewMode => {
  try {
    const v = localStorage.getItem(VIEW_KEY);
    if (v === '2d' || v === '3d' || v === 'both') return v;
  } catch {
    /* abaikan */
  }
  return narrowMq.matches ? '2d' : 'both';
})();

function applyView() {
  let m = viewMode;
  if (narrowMq.matches && m === 'both') m = '2d';
  $('#main').dataset.view = m;
  view3d.setVisible(m !== '2d');
  document.querySelectorAll<HTMLButtonElement>('[data-view]').forEach((b) => b.classList.toggle('on', b.dataset.view === m));
  editor.requestRender();
}
document.querySelectorAll<HTMLButtonElement>('[data-view]').forEach((b) =>
  b.addEventListener('click', () => {
    viewMode = b.dataset.view as ViewMode;
    try {
      localStorage.setItem(VIEW_KEY, viewMode);
    } catch {
      /* abaikan */
    }
    applyView();
  }),
);
narrowMq.addEventListener('change', applyView);

$('#panelToggle').addEventListener('click', () => {
  const side = $('#side');
  side.classList.toggle('collapsed');
  $('#panelToggle').textContent = side.classList.contains('collapsed') ? 'Panel ▴' : 'Panel ▾';
});

// ---------------------------------------------------------------- alat & opsi alat

function setTool(t: Tool) {
  editor.setTool(t);
  if (t !== 'walk') {
    editor.walkPreview = null;
    editor.walkStart = null;
  }
  if (narrowMq.matches && t !== 'select') $('#side').classList.remove('collapsed');
  renderToolOpts();
  panel.render();
  syncToolbar();
}

document.querySelectorAll<HTMLButtonElement>('[data-tool]').forEach((b) => b.addEventListener('click', () => setTool(b.dataset.tool as Tool)));

function renderToolOpts() {
  const el = $('#toolopts');
  shownTool = editor.tool;
  switch (editor.tool) {
    case 'select':
      el.innerHTML = `<span class="hint">Ketuk tembok, ruangan, bukaan, perabot, atau titik untuk memilih. Seret titik/perabot untuk menggeser (titik ada magnet lurus). Tembok terpilih: seret badannya untuk menggeser, Shift = lurus saja (tembok di kedua ujung memanjang/memendek). Ketuk angka ukuran untuk mengetik panjang baru. Seret area kosong untuk menggeser denah.</span>
        <label class="chk"><input type="checkbox" data-o="fsnap" ${editor.furnitureSnap ? 'checked' : ''}/> Perabot nempel tembok</label>`;
      el.querySelector<HTMLInputElement>('[data-o="fsnap"]')!.addEventListener('change', (e) => (editor.furnitureSnap = (e.target as HTMLInputElement).checked));
      break;
    case 'wall':
      el.innerHTML = `
        <div class="seg" title="Kunci sudut">
          ${[90, 45, 0].map((a) => `<button type="button" data-angle="${a}" class="${editor.angleMode === a ? 'on' : ''}">${a ? `${a}°` : 'Bebas'}</button>`).join('')}
        </div>
        <label class="mini">Tebal <input type="number" inputmode="decimal" step="any" data-o="thick" value="${editor.thickness}" /></label>
        <div class="seg" title="Jenis tembok baru">
          ${(
            [
              ['wall', 'Tembok'],
              ['fence', 'Pagar'],
              ['separator', 'Pemisah'],
            ] as const
          )
            .map(([k, l]) => `<button type="button" data-wkind="${k}" class="${editor.wallKind === k ? 'on' : ''}">${l}</button>`)
            .join('')}
        </div>
        <span class="divider"></span>
        <label class="mini">Panjang <input type="number" inputmode="decimal" step="any" data-o="len" placeholder="cm" /></label>
        <div class="seg arrows" title="Tambah tembok sepanjang angka ke arah ini">
          <button type="button" data-arrow="90" aria-label="ke utara">↑</button>
          <button type="button" data-arrow="0" aria-label="ke timur">→</button>
          <button type="button" data-arrow="270" aria-label="ke selatan">↓</button>
          <button type="button" data-arrow="180" aria-label="ke barat">←</button>
        </div>
        <button type="button" data-o="finish">Selesai</button>
        <span class="hint" data-o="hint"></span>`;
      el.querySelectorAll<HTMLButtonElement>('[data-angle]').forEach((b) =>
        b.addEventListener('click', () => {
          editor.angleMode = Number(b.dataset.angle);
          renderToolOpts();
        }),
      );
      el.querySelector<HTMLInputElement>('[data-o="thick"]')!.addEventListener('change', (e) => {
        const v = parseFloat((e.target as HTMLInputElement).value);
        if (v > 0) editor.thickness = v;
      });
      el.querySelectorAll<HTMLButtonElement>('[data-wkind]').forEach((b) =>
        b.addEventListener('click', () => {
          editor.wallKind = b.dataset.wkind as typeof editor.wallKind;
          renderToolOpts();
        }),
      );
      {
        const len = el.querySelector<HTMLInputElement>('[data-o="len"]')!;
        const val = () => parseFloat(len.value.replace(',', '.'));
        len.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            editor.addSegmentLength(val());
            len.value = '';
          }
        });
        el.querySelectorAll<HTMLButtonElement>('[data-arrow]').forEach((b) =>
          b.addEventListener('click', () => {
            editor.addSegmentLength(val(), fromAngle(Number(b.dataset.arrow)));
            len.value = '';
          }),
        );
      }
      el.querySelector('[data-o="finish"]')!.addEventListener('click', () => editor.finishDraw());
      updateToolOpts();
      break;
    case 'opening':
      {
        const d = OPENING_TYPES[editor.openingType];
        const w = editor.openingSize.width ?? d.width;
        const h = editor.openingSize.height ?? d.head - d.sill;
        el.innerHTML = `
        <label class="mini">Jenis <select data-o="optype">${OPENING_TYPE_LIST.map((t) => `<option value="${t}" ${t === editor.openingType ? 'selected' : ''}>${OPENING_TYPES[t].label}</option>`).join('')}</select></label>
        <label class="mini">Lebar <input type="number" inputmode="decimal" step="any" data-o="opw" value="${w}" /></label>
        <label class="mini">Tinggi <input type="number" inputmode="decimal" step="any" data-o="oph" value="${h}" /></label>
        <span class="hint">cm. Ketuk tembok untuk memasang. Jarak & ambang diatur di panel; di 3D bukaan terpilih bisa diseret dan diubah ukurannya lewat titik biru.</span>`;
      }
      el.querySelector<HTMLSelectElement>('[data-o="optype"]')!.addEventListener('change', (e) => {
        editor.openingType = (e.target as HTMLSelectElement).value as OpeningType;
        editor.openingSize = {};
        renderToolOpts();
      });
      const sizeIn = (k: 'width' | 'height', sel: string) =>
        el.querySelector<HTMLInputElement>(sel)!.addEventListener('change', (e) => {
          const v = parseFloat((e.target as HTMLInputElement).value.replace(',', '.'));
          editor.openingSize = { ...editor.openingSize, [k]: v > 0 ? v : undefined };
        });
      sizeIn('width', '[data-o="opw"]');
      sizeIn('height', '[data-o="oph"]');
      break;
    case 'paste': {
      const c = editor.clip;
      el.innerHTML = `<span class="hint">Mode tempel: <b>${esc(c?.label ?? '-')}</b>. ${
        c?.kind === 'openings' ? 'Ketuk tembok tempat menempel (posisi bisa digeser lagi).' : 'Ketuk denah tempat menempel.'
      } Bisa berkali-kali.</span>
        <button type="button" data-o="pdone">Selesai (Esc)</button>`;
      el.querySelector('[data-o="pdone"]')!.addEventListener('click', () => setTool('select'));
      break;
    }
    case 'walk':
      el.innerHTML = `<span class="hint">Ketuk denah untuk titik awal (sudut dalam ruangan), lalu isi panjang & belok di panel.</span>`;
      break;
    case 'furniture': {
      const opts = FURNITURE_GROUPS.map((g) => {
        const items = FURNITURE_TYPE_LIST.filter((t) => FURNITURE[t].group === g);
        return `<optgroup label="${g}">${items
          .map((t) => `<option value="${t}" ${t === editor.furnitureType ? 'selected' : ''}>${FURNITURE[t].label} (${FURNITURE[t].w}×${FURNITURE[t].d})</option>`)
          .join('')}</optgroup>`;
      }).join('');
      el.innerHTML = `
        <label class="mini">Jenis <select data-o="ftype">${opts}</select></label>
        <label class="chk"><input type="checkbox" data-o="fsnap" ${editor.furnitureSnap ? 'checked' : ''}/> Nempel tembok</label>
        <span class="hint">Ketuk denah untuk memasang. Ukuran, rotasi, dan detail diatur di panel.</span>`;
      el.querySelector<HTMLSelectElement>('[data-o="ftype"]')!.addEventListener('change', (e) => (editor.furnitureType = (e.target as HTMLSelectElement).value as FurnitureType));
      el.querySelector<HTMLInputElement>('[data-o="fsnap"]')!.addEventListener('change', (e) => (editor.furnitureSnap = (e.target as HTMLInputElement).checked));
      break;
    }
  }
}

function updateToolOpts() {
  const hint = document.querySelector<HTMLElement>('#toolopts [data-o="hint"]');
  if (!hint) return;
  if (!editor.draw) hint.textContent = 'Ketuk titik awal. Lalu ketuk titik berikutnya, atau ketik panjang + Enter / tombol arah.';
  else hint.textContent = `${editor.draw.count} tembok. Ketuk dua kali / Enter kosong / Selesai untuk berhenti, Esc batal.`;
}

let shownTool: Tool | null = null;
editor.onStateChange = () => {
  if (shownTool !== editor.tool) {
    renderToolOpts();
    panel.render();
  }
  updateToolOpts();
  syncToolbar();
};

// ---------------------------------------------------------------- lantai

function renderStoreyTabs() {
  const plan = store.plan;
  const el = $('#storeyTabs');
  const html =
    plan.storeys
      .map((s) => `<button type="button" role="tab" data-storey="${s.id}" class="${s.id === plan.activeStorey ? 'on' : ''}" title="${esc(s.name)} · +${Math.round(s.elevation)} cm">${esc(s.name)}</button>`)
      .join('') + '<button type="button" data-storey-add title="Tambah lantai di atas">+</button>';
  if (el.innerHTML !== html) el.innerHTML = html;
}
$('#storeyTabs').addEventListener('click', (e) => {
  const t = (e.target as HTMLElement).closest<HTMLButtonElement>('button');
  if (!t) return;
  if (t.dataset.storey) {
    if (t.dataset.storey === store.plan.activeStorey) return;
    if (editor.tool === 'wall') editor.finishDraw();
    store.select(null);
    store.commit((p) => switchStorey(p, t.dataset.storey!));
    toast(`${activeStorey(store.plan).name} (+${Math.round(activeStorey(store.plan).elevation)} cm) sedang diedit.`, 'info');
    return;
  }
  if (t.dataset.storeyAdd !== undefined) {
    const copy = confirm('Salin denah tembok lantai teratas ke lantai baru?\n\nOK = salin tembok (lalu ubah seperlunya), Batal = lantai kosong.');
    store.select(null);
    store.commit((p) => switchStorey(p, addStorey(p, { copyWalls: copy })));
    toast(`${activeStorey(store.plan).name} dibuat di +${Math.round(activeStorey(store.plan).elevation)} cm. Atur ketinggiannya di panel Denah → Lantai.`, 'ok', 5000);
  }
});

function syncToolbar() {
  renderStoreyTabs();
  document.querySelectorAll<HTMLButtonElement>('[data-tool]').forEach((b) => b.classList.toggle('on', b.dataset.tool === editor.tool));
  $<HTMLButtonElement>('[data-action="undo"]').disabled = !store.canUndo;
  $<HTMLButtonElement>('[data-action="redo"]').disabled = !store.canRedo;
  const total = store.plan.rooms.length;
  const done = store.plan.rooms.filter((r) => r.measured).length;
  $('#progress').textContent = total ? `${done}/${total} diukur` : '';
}
store.subscribe(() => syncToolbar());

// ---------------------------------------------------------------- menu data

const menu = $('#menu');
$('[data-action="menu"]').addEventListener('click', (e) => {
  e.stopPropagation();
  menu.hidden = !menu.hidden;
});
document.addEventListener('click', (e) => {
  if (!menu.hidden && !(e.target as Element).closest('.menu-wrap')) menu.hidden = true;
});

function fileName() {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  const slug =
    (projects.get(projectId)?.name ?? 'denah')
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'denah';
  return `denah-${slug}-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}.json`;
}

function loadPlan(text: string) {
  try {
    const plan = importJSON(text);
    store.replace(plan);
    editor.fit();
    view3d.requestFrame();
    toast(`Denah dimuat: ${plan.rooms.length} ruangan.`, 'ok');
  } catch (e) {
    toast(e instanceof Error ? e.message : String(e), 'error', 6000);
  }
}

// ---------------------------------------------------------------- Claude (MCP)

const mcp = new McpBridge({
  store,
  editor,
  view3d,
  projectName: () => projects.get(projectId)?.name ?? 'Rumah Tanjungsari',
  onStatus: (s) => {
    const chip = $('#mcpChip');
    chip.hidden = s === 'off';
    chip.textContent = s === 'on' ? '● Claude' : '○ Claude…';
    chip.classList.toggle('on', s === 'on');
    chip.title = s === 'on' ? 'Claude (MCP) tersambung' : 'Menunggu server MCP (ws://127.0.0.1:4180)…';
    $('#mcpToggle').textContent = s === 'off' ? 'Sambungkan ke Claude (MCP)' : 'Putuskan Claude (MCP)';
  },
});
{
  let on = new URLSearchParams(location.search).has('mcp');
  try {
    on = on || localStorage.getItem(MCP_KEY) === '1';
  } catch {
    /* simpanan terblokir */
  }
  if (on) mcp.setEnabled(true);
}
$('#mcpChip').addEventListener('click', () => {
  if (mcp.status !== 'on') toast('Menunggu server MCP. Pastikan Claude Code/Desktop sudah memuat server "denah3d".', 'info', 5000);
});

const actions: Record<string, () => void | Promise<void>> = {
  mcp: () => {
    const on = !mcp.isEnabled;
    mcp.setEnabled(on);
    if (on) toast('Menyambung ke server MCP lokal (ws://127.0.0.1:4180)…', 'info');
  },
  projects: () =>
    openProjectsDialog({
      list: () => projects.list(),
      currentId: () => projectId,
      open: (id) => switchProject(id),
      createSandbox: () => createSandbox(),
      duplicateCurrent: async () => {
        const cur = projects.get(projectId)?.name ?? 'Denah';
        const name = await promptName('Salin jadi sandbox', `${cur} (salinan)`);
        if (!name) return;
        const copy: Plan = JSON.parse(JSON.stringify(store.plan));
        await createSandbox(copy, name);
      },
      rename: async (id) => {
        const info = projects.get(id);
        if (!info) return;
        const name = await promptName('Ganti nama proyek', info.name);
        if (!name) return;
        projects.rename(id, name);
        if (id === projectId) store.commit((p) => void (p.meta.name = name));
        syncProjectUI();
      },
      remove: (id) => {
        const info = projects.get(id);
        if (!info || !confirm(`Hapus proyek "${info.name}" beserta seluruh denahnya? Tidak bisa di-undo. Ekspor JSON dulu bila perlu.`)) return;
        if (id === projectId) {
          switchProject(TANJUNGSARI_ID);
        }
        projects.remove(id);
        toast(`Proyek "${info.name}" dihapus.`, 'ok');
      },
    }),
  undo: () => store.undo(),
  redo: () => store.redo(),
  'export-file': () => {
    const blob = new Blob([exportJSON(store.plan)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = fileName();
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    toast('File JSON diunduh.', 'ok');
  },
  'export-copy': async () => {
    const text = exportJSON(store.plan);
    try {
      await navigator.clipboard.writeText(text);
      toast('JSON disalin ke clipboard.', 'ok');
    } catch {
      await promptText({ title: 'Salin JSON', hint: 'Clipboard tidak bisa diakses. Pilih semua teks lalu salin manual.', value: text, readonly: true });
    }
  },
  'import-file': () => $<HTMLInputElement>('#fileInput').click(),
  'import-paste': async () => {
    const text = await promptText({ title: 'Tempel JSON', hint: 'Tempel isi file ekspor (meter) atau data simpanan (cm).', okLabel: 'Impor' });
    if (text) loadPlan(text);
  },
  'load-sample': () => {
    if (store.plan.nodes.length && !confirm('Ganti denah sekarang dengan denah lama (perkiraan)? Bisa di-undo.')) return;
    store.replace(buildSamplePlan());
    editor.fit();
    view3d.requestFrame();
    toast('Denah lama (perkiraan) dimuat. Ganti dengan hasil ukur satu per satu.', 'ok', 5000);
  },
  fit: () => editor.fit(),
  'new-plan': () => {
    if (!confirm('Kosongkan denah proyek ini? Kavling & pengaturan tetap. Bisa dikembalikan dengan Undo.')) return;
    const cur = store.plan;
    const fresh = projectKind() === 'tanjungsari' ? emptyPlan() : sandboxPlan({ name: cur.meta.name, lot: null });
    fresh.lot = JSON.parse(JSON.stringify(cur.lot));
    fresh.settings = { ...cur.settings };
    fresh.meta.name = cur.meta.name;
    store.replace(fresh);
    editor.fit();
  },
  help: async () => {
    await promptText({
      title: 'Petunjuk singkat',
      readonly: true,
      value: [
        'ALAT',
        '• Pilih (V): ketuk untuk memilih, seret titik untuk menggeser, ketuk angka ukuran untuk mengubah panjang.',
        '• Seret titik / bulatan ujung tembok: bebas x dan y, tapi magnet menahan di garis tembok & sumbu x/y (tarik jauh dari garis untuk lepas, Shift = kunci). Saat tertahan, nempel ke tembok lain/sejajar sudut lain.',
        '• Tembok terpilih: seret badannya untuk menggeser. Shift = hanya tegak lurus tembok (mis. tembok barat hanya maju-mundur sumbu x), tembok di kedua ujung ikut memanjang/memendek.',
        '• Tembok (T): ketuk titik ke titik. Ketik panjang (cm) + Enter, atau isi Panjang lalu tombol arah. Ketuk dua kali / Selesai untuk berhenti.',
        '• Bukaan (B): pilih jenis, lalu ketuk tembok.',
        '• Ukur keliling (U): ketuk sudut awal, isi panjang + belok berurutan, cek selisih & diagonal, lalu Buat ruangan.',
        '• Perabot (P): pilih jenis, ketuk denah. Seret untuk memindah (menempel ke tembok), R = putar 90°. Ukuran & detail di panel.',
        '• Zona lantai (Perabot → Lantai & taman): rumput sintetis, koral, deck, dll. Mis. strip 1 m di dapur: dalam 100 cm, nempel tembok.',
        '• Jalan (simulasi): panel Denah → Jalan. Pilih sisi, arah turun, kemiringan (° atau %), tinggi jalan relatif lantai.',
        '• Lantai 2: tab Lantai di toolbar (+ = tambah, bisa salin tembok). Alat bekerja di lantai aktif; 3D menumpuk lantai, centang Lantai atas untuk lantai di atasnya.',
        '• Tangga: Perabot → Tangga (lurus / L / U). Atur tapak, tinggi naik, lebar jalur, bordes, pegangan di panel; panel menghitung optrede & antrede.',
        '• Salin & tempel: pilih bukaan/perabot → Ctrl+C → Ctrl+V → ketuk tembok/denah tujuan (berkali-kali, Esc selesai). Jendela + ventilasi di atasnya ikut tersalin.',
        '• Pagar: di alat Tembok pilih Pagar, atau ubah tembok di panel (gaya besi / bata + besi / kayu, tinggi bawaan 150 cm). Bisa diberi gerbang lewat bukaan.',
        '• Pintu: Ventilasi atas (Jalusi/Kaca mati) menyatu di kusen, atur di panel pintu. Exhaust fan ada di jenis bukaan.',
        '• Lekukan: pilih tembok → + Lekukan (ceruk/tonjolan). Atur lebar, tinggi, ambang, kedalaman, masuk/menonjol, dan muka tembok di panel.',
        '• Atap ruangan di panel ruangan: Dak / Terbuka / Kanopi bening. Sebagian ruangan: pisahkan dulu dengan Pemisah.',
        '',
        'PROYEK',
        '• Tombol nama proyek (kiri atas): ganti proyek, buat Sandbox baru (kavling bebas / tanpa kavling), atau salin denah jadi sandbox.',
        '• Rumah Tanjungsari tetap ada dan tidak bisa dihapus.',
        '',
        'KEYBOARD',
        '• Ctrl+Z / Ctrl+Y: undo / redo · Delete: hapus pilihan · Esc: selesai/batal',
        '• Spasi + seret atau tombol tengah mouse: geser denah · roda mouse: zoom',
        '• 3D mode Jalan: WASD / panah, Shift = cepat, Q/E = putar, seret = lihat sekeliling',
        '• 3D: ketuk bukaan untuk memilih, lalu seret untuk menggeser (jendela/ventilasi/roster juga naik-turun, bisa pindah tembok). Titik biru kiri/kanan = lebar, atas/bawah = tinggi.',
        '',
        'KOORDINAT',
        '• x = barat→timur (depan→belakang), y = selatan→utara, z = tinggi. Satuan input cm, ekspor meter.',
        '',
        'Data tersimpan otomatis di browser ini. Ekspor JSON secara berkala sebagai cadangan.',
      ].join('\n'),
    });
  },
};

document.querySelectorAll<HTMLButtonElement>('[data-action]').forEach((b) => {
  const act = b.dataset.action!;
  if (act === 'menu') return;
  b.addEventListener('click', () => {
    menu.hidden = true;
    void actions[act]?.();
  });
});

$<HTMLInputElement>('#fileInput').addEventListener('change', async (e) => {
  const input = e.target as HTMLInputElement;
  const f = input.files?.[0];
  if (f) loadPlan(await f.text());
  input.value = '';
});

// ---------------------------------------------------------------- keyboard

const isTyping = (t: EventTarget | null) => {
  const el = t as HTMLElement | null;
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable);
};

window.addEventListener('keydown', (e) => {
  if (document.querySelector('.modal')) return;
  if (isTyping(e.target)) return;
  if (e.key === ' ') {
    editor.spaceDown = true;
    e.preventDefault();
    return;
  }
  const k = e.key.toLowerCase();
  if ((e.ctrlKey || e.metaKey) && k === 'z') {
    e.preventDefault();
    if (e.shiftKey) store.redo();
    else store.undo();
    return;
  }
  if ((e.ctrlKey || e.metaKey) && k === 'y') {
    e.preventDefault();
    store.redo();
    return;
  }
  if ((e.ctrlKey || e.metaKey) && k === 'c') {
    const c = editor.copySelection();
    if (c) {
      e.preventDefault();
      toast(`Disalin: ${c.label}. Ctrl+V lalu ketuk ${c.kind === 'openings' ? 'tembok' : 'denah'} untuk menempel.`, 'ok');
    }
    return;
  }
  if ((e.ctrlKey || e.metaKey) && k === 'v') {
    e.preventDefault();
    if (editor.clip) setTool('paste');
    else toast('Belum ada yang disalin. Pilih bukaan/perabot lalu Ctrl+C.', 'warn');
    return;
  }
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (editor.handleKey(e)) {
    e.preventDefault();
    return;
  }
  if (e.key === 'Delete' || e.key === 'Backspace') {
    e.preventDefault();
    deleteSelection(store);
    return;
  }
  if (e.key === 'Escape') {
    if (editor.tool !== 'select') setTool('select');
    else store.select(null);
    return;
  }
  const walking3d = view3d.camMode === 'walk' && $('#main').dataset.view !== '2d';
  if (walking3d) return;
  if (k === 'r' && store.selection?.kind === 'furniture') {
    const id = store.selection.id;
    const f = getFurniture(store.plan, id);
    if (f)
      store.commit((p) => {
        const err = updateFurniture(p, id, { rotation: normAngle(f.rotation + (e.shiftKey ? -90 : 90)) });
        if (err) return err;
        editor.fitFurniture(p, id);
      });
    return;
  }
  const map: Record<string, Tool> = { v: 'select', t: 'wall', b: 'opening', u: 'walk', p: 'furniture' };
  if (map[k]) setTool(map[k]);
});
window.addEventListener('keyup', (e) => {
  if (e.key === ' ') editor.spaceDown = false;
});

window.addEventListener('beforeunload', () => store.saveNow());
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') store.saveNow();
});

// ---------------------------------------------------------------- mulai

applyView();
setTool('select');
syncProjectUI();
if (!store.plan.nodes.length) {
  toast(
    projectKind() === 'tanjungsari'
      ? 'Denah kosong. Gambar tembok, pakai Ukur keliling, atau menu Data → Muat denah lama. Untuk rumah lain: tombol proyek → Sandbox baru.'
      : 'Sandbox kosong. Gambar tembok atau pakai Ukur keliling, lalu pasang perabot.',
    'info',
    7000,
  );
}
