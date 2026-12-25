import './styles.css';
import { Store } from './model/store';
import { emptyPlan, sandboxPlan, OPENING_TYPES, OPENING_TYPE_LIST } from './model/plan';
import { buildSamplePlan } from './model/sample';
import { exportJSON, importJSON } from './model/serialize';
import type { FurnitureType, OpeningType, Plan } from './model/types';
import { MAIN_PROJECT_NAME, Projects, TANJUNGSARI_ID, safeStorage } from './model/projects';
import { Lands, landFromPlan } from './model/lands';
import { FURNITURE, FURNITURE_GROUPS, FURNITURE_TYPE_LIST } from './model/furniture';
import { getFurniture, updateFurniture, normAngle } from './geometry/furniture';
import { type LandChoice, openProjectsDialog, promptName, promptSandbox } from './ui/projectsDialog';
import { openPdfDialog } from './ui/pdfDialog';
import { fromAngle } from './geometry/vec';
import { Editor2D, Tool } from './ui/editor2d';
import { View3D } from './ui/view3d';
import { WalkPanel } from './ui/walkPanel';
import { Panel, deleteSelection } from './ui/panel';
import { esc, promptText, toast } from './ui/dialogs';
import { MCP_KEY, McpBridge } from './mcp/bridge';
import { activeIndex, activeStorey, addStorey, copyWallsFromBelow, storeyPlan, switchStorey } from './model/storeys';
import { icon } from './ui/icons';
import { EmptyState, addQuickRoom, openHelp, promptQuickRoom, promptStoreyAdd } from './ui/guide';
import { getLang, setLang, startDomTranslation, tr } from './i18n/i18n';

const $ = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector<T>(sel)!;

// Bahasa Inggris: terjemahkan teks halaman otomatis (lihat i18n/i18n.ts).
startDomTranslation();
document.querySelectorAll<HTMLElement>('[data-action^="lang-"]').forEach((b) => b.classList.toggle('on', b.dataset.action === `lang-${getLang()}`));

// Ikon untuk semua tombol bertanda data-icon (toolbar, rel alat, menu).
document.querySelectorAll<HTMLElement>('[data-icon]').forEach((el) => el.insertAdjacentHTML('afterbegin', icon(el.dataset.icon!)));

// ---------------------------------------------------------------- proyek

const projects = new Projects(safeStorage());
const lands = new Lands(safeStorage());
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
const panel = new Panel($('#panel'), store, editor, walk, {
  kind: projectKind,
  lands,
  newProjectOnLand: (landId?: string) => void createSandbox(undefined, undefined, landId ?? `proj:${projectId}`),
});
editor.thickness = store.plan.settings.defaultWallThickness;
view3d.onDragged = (msg) => toast(msg, 'ok');
view3d.onBeforeDragCommit = (p) => editor.refitFurniture(p);
view3d.isPasting = () => editor.tool === 'paste';
view3d.onPaste = (wallId, p) => editor.pasteAt(wallId, p);

// Kontrol zoom 2D di kanan bawah (tombol paskan bawaan editor ikut dipindah ke sini).
{
  const v2 = $('#view2d');
  const zoom = document.createElement('div');
  zoom.className = 'zoom2d';
  zoom.innerHTML = `<button type="button" data-z="in" title="Perbesar" aria-label="Perbesar">${icon('plus')}</button>
    <button type="button" data-z="out" title="Perkecil" aria-label="Perkecil">${icon('minus')}</button>`;
  const fitBtn = v2.querySelector<HTMLButtonElement>('.fit2d')!;
  fitBtn.innerHTML = icon('fit');
  fitBtn.title = 'Paskan denah ke layar (F)';
  zoom.appendChild(fitBtn);
  v2.appendChild(zoom);
  zoom.querySelectorAll<HTMLButtonElement>('[data-z]').forEach((b) =>
    b.addEventListener('click', () => {
      const svg = v2.querySelector('svg.plan2d')!;
      editor.zoomAt(svg.clientWidth / 2, svg.clientHeight / 2, b.dataset.z === 'in' ? 1.25 : 0.8);
    }),
  );
}

function syncProjectUI() {
  const info = projects.get(projectId);
  const name = info?.name ?? MAIN_PROJECT_NAME;
  $('#projectName').textContent = name;
  document.title = `${name} · Denah 3D`;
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

/** Tanah yang bisa diikuti proyek baru: tanah tersimpan + kavling tiap proyek (yang punya kavling). */
function landChoices(): LandChoice[] {
  const out: LandChoice[] = lands.list().map((l) => ({ id: `land:${l.id}`, group: 'Tanah tersimpan', label: l.name, land: { polygon: l.polygon, road: l.road } }));
  for (const info of projects.list()) {
    const plan = info.id === projectId ? store.plan : projects.loadPlan(info.id);
    const land = plan && landFromPlan(plan);
    if (land) out.push({ id: `proj:${info.id}`, group: 'Kavling proyek', label: `${info.name}${info.id === projectId ? ' (sedang dibuka)' : ''}`, land });
  }
  return out;
}

/** Sandbox baru. landId = tanah yang dipilih di awal ("land:…" / "proj:…"); bawaan = kavling proyek yang sedang dibuka. */
async function createSandbox(plan?: Plan, name?: string, landId?: string) {
  let p = plan;
  let n = name;
  if (!p) {
    const choices = landChoices();
    const want = landId ?? `proj:${projectId}`;
    const selected = choices.find((c) => c.id === want)?.id ?? choices[0]?.id;
    const o = await promptSandbox({ name: `Sandbox ${projects.list().length}`, lands: choices, selected });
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
  syncEmptyState();
}

document.querySelectorAll<HTMLButtonElement>('[data-tool]').forEach((b) => b.addEventListener('click', () => setTool(b.dataset.tool as Tool)));

function renderToolOpts() {
  const el = $('#toolopts');
  shownTool = editor.tool;
  switch (editor.tool) {
    case 'select':
      el.innerHTML = `<span class="hint"><b>Ketuk</b> benda untuk memilih & melihat detailnya · <b>seret</b> untuk memindah (Shift = lurus) · <b>ketuk angka</b> ukuran untuk mengubah panjang · seret area kosong untuk menggeser denah.</span>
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
        <button type="button" class="primary finish-btn" data-o="finish" title="Selesai menggambar & kembali ke Pilih (Esc / klik kanan)">${icon('check', 16)}Selesai</button>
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
      el.querySelector('[data-o="finish"]')!.addEventListener('click', () => editor.doneDrawing());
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
        <span class="hint">cm · <b>Ketuk tembok</b> untuk memasang. Posisi & ambang diatur di panel.</span>`;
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
      el.innerHTML = `<span class="hint"><b>Ketuk sudut dalam ruangan</b> sebagai titik awal, lalu isi panjang tiap sisi & arah belok di panel.</span>`;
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
        <span class="hint"><b>Ketuk denah</b> untuk memasang · R = putar · ukuran & warna di panel.</span>`;
      el.querySelector<HTMLSelectElement>('[data-o="ftype"]')!.addEventListener('change', (e) => (editor.furnitureType = (e.target as HTMLSelectElement).value as FurnitureType));
      el.querySelector<HTMLInputElement>('[data-o="fsnap"]')!.addEventListener('change', (e) => (editor.furnitureSnap = (e.target as HTMLInputElement).checked));
      break;
    }
  }
}

function updateToolOpts() {
  const hint = document.querySelector<HTMLElement>('#toolopts [data-o="hint"]');
  if (!hint) return;
  if (!editor.draw) hint.textContent = 'Ketuk titik awal di denah · Selesai / Esc = kembali ke Pilih.';
  else
    hint.textContent = `${editor.draw.count} tembok · ketuk titik berikutnya atau ketik panjang + Enter · ketuk dua kali = putus & mulai tembok baru · Selesai / Esc / klik kanan = selesai.`;
}

let shownTool: Tool | null = null;
editor.onExitTool = () => setTool('select');
editor.onStateChange = () => {
  if (shownTool !== editor.tool) {
    renderToolOpts();
    panel.render();
  }
  updateToolOpts();
  syncToolbar();
  syncEmptyState();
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
  el.classList.toggle('single', plan.storeys.length < 2);
}
$('#storeyTabs').addEventListener('click', async (e) => {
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
    const pick = await promptStoreyAdd(store.plan.storeys[store.plan.storeys.length - 1].name);
    if (!pick) return;
    if (editor.tool === 'wall') editor.finishDraw();
    store.select(null);
    store.commit((p) => switchStorey(p, addStorey(p, { copyWalls: pick === 'copy' })));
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
store.subscribe(() => {
  syncToolbar();
  syncEmptyState();
});

// ---------------------------------------------------------------- kartu sambutan (denah kosong)

const emptyState = new EmptyState($('#view2d'), {
  quickRoom: () => void actions['quick-room'](),
  drawWalls: () => setTool('wall'),
  measure: () => setTool('walk'),
  sample: () => actions['load-sample'](),
  copyBelow: () => {
    store.commit((p) => void copyWallsFromBelow(p));
    editor.fit();
    toast('Tembok lantai bawah disalin. Ubah atau hapus seperlunya.', 'ok');
  },
  help: () => openHelp(),
});
function syncEmptyState() {
  const p = store.plan;
  const empty = !p.nodes.length && !p.furniture.length;
  emptyState.update(empty && editor.tool === 'select', {
    storeyName: activeStorey(p).name,
    upper: activeIndex(p) > 0,
    hasSample: activeIndex(p) === 0,
  });
}

// ---------------------------------------------------------------- menu data

const menu = $('#menu');
$('[data-action="menu"]').addEventListener('click', (e) => {
  e.stopPropagation();
  menu.hidden = !menu.hidden;
  if (!menu.hidden) menu.style.top = `${Math.round((e.currentTarget as HTMLElement).getBoundingClientRect().bottom + 6)}px`;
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
  projectName: () => projects.get(projectId)?.name ?? MAIN_PROJECT_NAME,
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
  'quick-room': async () => {
    if (editor.tool === 'wall') editor.finishDraw();
    const spec = await promptQuickRoom(store.plan);
    if (!spec) return;
    let id = '';
    const err = store.commit((p) => {
      const r = addQuickRoom(p, spec);
      if (typeof r === 'string') return r;
      id = r.id;
    });
    if (err) {
      toast(err, 'error', 5000);
      return;
    }
    if (editor.tool !== 'select') setTool('select');
    if (id) store.select({ kind: 'room', id });
    editor.fit();
    toast(`${spec.name} ${spec.width}×${spec.depth} cm dibuat. Pasang pintu & jendela lewat alat Pintu & jendela.`, 'ok', 5000);
  },
  'export-pdf': () => openPdfDialog(store.plan, { capture3d: () => view3d.capture(1800, 1100) }),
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
    if (store.plan.nodes.length && !confirm('Ganti denah sekarang dengan rumah contoh? Bisa di-undo.')) return;
    store.replace(buildSamplePlan());
    editor.fit();
    view3d.requestFrame();
    toast('Rumah contoh dimuat. Silakan diubah sesukanya.', 'ok', 5000);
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
  help: () => openHelp(),
  home: () => {
    store.saveNow();
    location.href = './';
  },
  'lang-id': () => {
    store.saveNow();
    setLang('id');
  },
  'lang-en': () => {
    store.saveNow();
    setLang('en');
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
  if (k === 'n') {
    void actions['quick-room']();
    return;
  }
  if (k === 'f') {
    editor.fit();
    return;
  }
  if (e.key === '?') {
    openHelp();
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
syncEmptyState();
// Datang dari halaman awal: ?project=id (buka proyek), ?new=1 (proyek baru), ?sample=1 (rumah contoh).
{
  const q = new URLSearchParams(location.search);
  const want = q.get('project');
  if (want && projects.get(want)) switchProject(want);
  if (q.has('sample')) {
    const KEY = 'denah3d.sampleProject.v2'; // v2 = rumah contoh fiktif dua lantai
    let id: string | null = null;
    try {
      id = localStorage.getItem(KEY);
    } catch {
      id = null;
    }
    if (!id || !projects.get(id)) {
      store.saveNow();
      const plan = buildSamplePlan();
      id = projects.create(tr('Rumah contoh'), plan).id;
      try {
        localStorage.setItem(KEY, id);
      } catch {
        /* abaikan */
      }
    }
    switchProject(id);
  }
  if (q.has('new')) {
    // Pengguna baru: proyek utama masih kosong → langsung pakai itu (kartu sambutan muncul). Selain itu: sandbox baru.
    const main = projects.loadPlan(TANJUNGSARI_ID);
    const empty = !main || main.storeys.every((_s, i) => !storeyPlan(main, i).nodes.length);
    if (empty) switchProject(TANJUNGSARI_ID);
    else void createSandbox();
  }
  if (want || q.has('sample') || q.has('new')) {
    q.delete('project');
    q.delete('sample');
    q.delete('new');
    const rest = q.toString();
    history.replaceState(null, '', location.pathname + (rest ? `?${rest}` : '') + location.hash);
  }
}
// HP: denah kosong → tutup panel agar kartu sambutan & denah punya ruang.
if (narrowMq.matches && !store.plan.nodes.length) {
  $('#side').classList.add('collapsed');
  $('#panelToggle').textContent = 'Panel ▴';
}
