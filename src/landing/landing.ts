// Halaman awal: penjelasan aplikasi, fitur, Blender & AI, daftar proyek tersimpan. Ringan (tanpa three.js);
// editor ada di app.html.
import './landing.css';
import { L, getLang, setLang, tr, type Lang } from '../i18n/i18n';
import { Projects, safeStorage } from '../model/projects';
import { FURNITURE_TYPE_LIST } from '../model/furniture';
import { OPENING_TYPE_LIST } from '../model/plan';
import { storeyPlan } from '../model/storeys';
import { icon } from '../ui/icons';

const lang = getLang();
document.documentElement.lang = lang;
document.title = L('Denah 3D — rancang rumah 2D & 3D di browser', 'Denah 3D — design your house in 2D & 3D in the browser');

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const img = (name: string) => `img/${name}-${lang}.jpg`;

// ---------------------------------------------------------------- proyek tersimpan

interface Recent {
  id: string;
  name: string;
  updated: string;
  rooms: number;
  floors: number;
}

function recentProjects(): Recent[] {
  const pr = new Projects(safeStorage());
  const out: Recent[] = [];
  for (const p of pr.list()) {
    const plan = pr.loadPlan(p.id);
    if (!plan) continue;
    const rooms = plan.storeys.reduce((n, _s, i) => n + storeyPlan(plan, i).rooms.length, 0);
    if (!plan.nodes.length && !rooms) continue;
    out.push({ id: p.id, name: p.name, updated: p.updated || plan.meta.updated, rooms, floors: plan.storeys.length });
  }
  return out.sort((a, b) => (b.updated || '').localeCompare(a.updated || ''));
}

const fmtDate = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString(lang === 'en' ? 'en-GB' : 'id-ID', { day: 'numeric', month: 'short', year: 'numeric' });
};

// ---------------------------------------------------------------- isi

const FEATURES: { icon: string; title: string; text: string }[] = [
  {
    icon: 'room',
    title: L('Denah dengan ukuran asli', 'Plans to real dimensions'),
    text: L(
      'Ketik lebar × panjang ruangan, tembok terbentuk sendiri. Atau gambar tembok titik ke titik dengan magnet lurus, lalu ketuk angka untuk mengubah panjang.',
      'Type a room’s width × length and the walls appear. Or draw walls point to point with a straightening magnet, then tap a number to change a length.',
    ),
  },
  {
    icon: 'ruler',
    title: L('Ukur rumah yang sudah ada', 'Measure an existing house'),
    text: L(
      'Punya meteran? Mode ukur keliling mencatat sisi demi sisi, menghitung selisih penutupan, dan mengecek kesikuan dari diagonal.',
      'Got a tape measure? Walk-around mode records side after side, computes the closing error and checks squareness from the diagonals.',
    ),
  },
  {
    icon: 'cube',
    title: L('3D langsung & jalan-jalan', 'Instant 3D & walk-through'),
    text: L(
      'Lihat hasilnya dalam 3D berdampingan dengan denah. Putar, lihat dari atas, atau berjalan di dalam rumah (WASD / joystick di HP).',
      'See the result in 3D right next to the plan. Orbit, look from above, or walk inside the house (WASD / joystick on phones).',
    ),
  },
  {
    icon: 'layers',
    title: L('Bertingkat & tangga', 'Multi-storey & stairs'),
    text: L(
      'Tambah lantai 2, 3, …, salin tembok dari lantai bawah. Tangga lurus, L, U, atau spiral dengan lubang dak (void) otomatis atau atur sendiri.',
      'Add floors 2, 3, … and copy walls from below. Straight, L, U or spiral stairs with an automatic or custom slab opening (void).',
    ),
  },
  {
    icon: 'door',
    title: L(`${OPENING_TYPE_LIST.length} jenis bukaan`, `${OPENING_TYPE_LIST.length} kinds of openings`),
    text: L(
      'Pintu, jendela, pintu geser kaca, pintu lipat, ventilasi jalusi, roster, glass block, exhaust, sampai ceruk/tonjolan tembok. Geser langsung di 2D atau 3D.',
      'Doors, windows, sliding glass doors, folding doors, louvered vents, breeze blocks, glass blocks, exhaust fans, even wall niches. Drag them in 2D or 3D.',
    ),
  },
  {
    icon: 'sofa',
    title: L(`${FURNITURE_TYPE_LIST.length}+ perabot & benda`, `${FURNITURE_TYPE_LIST.length}+ furniture & objects`),
    text: L(
      'Kasur, sofa, kitchen set, lemari, kamar mandi, AC, tandon, mobil, motor, tanaman, rumput… ukuran & warna bisa diatur, otomatis menempel ke tembok.',
      'Beds, sofas, kitchen sets, wardrobes, bathroom fixtures, AC units, water tanks, cars, motorbikes, plants, grass… adjustable size & color, snaps to walls.',
    ),
  },
  {
    icon: 'print',
    title: L('PDF gambar kerja untuk tukang', 'Working-drawing PDF for builders'),
    text: L(
      'Denah berskala (1:50, 1:100, …) lengkap garis ukur, kode kusen, daftar ruangan & kusen, kop gambar. Pilih isi, satuan cm/m/mm, kertas A4–A1.',
      'Scaled plans (1:50, 1:100, …) with dimension lines, frame codes, room & frame schedules and a title block. Choose the content, units cm/m/mm, paper A4–A1.',
    ),
  },
  {
    icon: 'home',
    title: L('Kavling, jalan & tanah tersimpan', 'Plot, road & saved land'),
    text: L(
      'Atur bentuk kavling, simulasi jalan menurun, hitung KDB/KLB. Simpan tanah untuk mencoba beberapa desain rumah di lahan yang sama.',
      'Set the plot shape, simulate a sloping road, compute site coverage/FAR. Save a plot to try several house designs on the same land.',
    ),
  },
  {
    icon: 'pointer',
    title: L('Ukur jarak & pilih banyak', 'Measure distances & multi-select'),
    text: L(
      'Tahan Alt dan arahkan kursor untuk melihat jarak antar benda. Shift+klik untuk memilih beberapa jendela/perabot lalu geser bersama.',
      'Hold Alt and point to see the distance between objects. Shift+click to select several windows/furniture and move them together.',
    ),
  },
];

const STEPS = [
  {
    img: 'plan',
    title: L('1. Gambar denah', '1. Draw the plan'),
    text: L('Buat ruangan dari ukuran, pasang pintu, jendela & perabot. Semua dalam cm.', 'Create rooms from dimensions, add doors, windows & furniture. Everything in cm.'),
  },
  {
    img: '3d',
    title: L('2. Lihat dalam 3D', '2. See it in 3D'),
    text: L('Cek tinggi jendela, tangga, dan suasana ruangan sebelum membangun.', 'Check window heights, stairs and the feel of each room before you build.'),
  },
  {
    img: 'pdf',
    title: L('3. Cetak untuk tukang', '3. Print for the builder'),
    text: L('Unduh PDF gambar kerja berskala, berikan ke tukang atau mandor.', 'Download a scaled working-drawing PDF and hand it to your builder.'),
  },
];

const AI_PROMPT = L(
  `Berikut data denah rumah saya dari aplikasi Denah 3D (JSON; satuan meter; x = barat→timur, y = selatan→utara, z = tinggi; perabot: x,y = titik tengah, rotasi derajat berlawanan jarum jam).

Tolong: [tulis permintaanmu, misalnya:
- buatkan skrip Python Blender (bpy) yang membangun rumah ini, atau
- tambahkan kamar 3 × 3 m di sisi timur lalu kembalikan JSON lengkap dengan format yang sama, atau
- hitung kebutuhan keramik 60×60 dan cat dinding per ruangan]

<tempel JSON di sini>`,
  `Here is my house plan from the Denah 3D app (JSON; units in meters; x = west→east, y = south→north, z = height; furniture: x,y = center point, rotation in degrees counter-clockwise).

Please: [write your request, for example:
- write a Blender Python (bpy) script that builds this house, or
- add a 3 × 3 m bedroom on the east side and return the complete JSON in the same format, or
- estimate the 60×60 floor tiles and wall paint needed per room]

<paste the JSON here>`,
);

const FAQ = [
  {
    q: L('Gratis? Perlu daftar akun?', 'Is it free? Do I need an account?'),
    a: L('Gratis dan tanpa akun. Buka saja editornya dan mulai menggambar.', 'Free and no account needed. Just open the editor and start drawing.'),
  },
  {
    q: L('Denah saya disimpan di mana?', 'Where are my plans stored?'),
    a: L(
      'Di browser yang kamu pakai (localStorage), tidak dikirim ke server mana pun. Karena itu, simpan cadangan secara berkala lewat Menu → Simpan ke file (JSON), terutama sebelum membersihkan data browser atau ganti perangkat.',
      'In the browser you use (localStorage); nothing is sent to any server. So save a backup regularly via Menu → Save to file (JSON), especially before clearing browser data or switching devices.',
    ),
  },
  {
    q: L('Bisa dipakai di HP?', 'Does it work on phones?'),
    a: L('Bisa. Tampilan menyesuaikan layar kecil; 2D dan 3D jadi tab, panel bisa dilipat, dan mode jalan punya joystick.', 'Yes. The layout adapts to small screens; 2D and 3D become tabs, the panel folds away and walk mode has a joystick.'),
  },
  {
    q: L('Apakah PDF-nya bisa dipakai untuk izin bangunan (PBG/IMB)?', 'Can the PDF be used for a building permit?'),
    a: L(
      'Tidak. Denah 3D adalah alat bantu gambar dan komunikasi dengan tukang, bukan pengganti arsitek atau insinyur struktur. Selalu cek ukuran di lapangan sebelum membangun.',
      'No. Denah 3D is a drawing and communication aid for builders, not a replacement for an architect or structural engineer. Always verify dimensions on site before building.',
    ),
  },
  {
    q: L('Format filenya apa?', 'What file format does it use?'),
    a: L(
      'JSON terbuka dan terdokumentasi (satuan meter). Bisa dibuka lagi di Denah 3D, diimpor ke Blender, atau diolah oleh AI dan program lain.',
      'Open, documented JSON (units in meters). It can be reopened in Denah 3D, imported into Blender, or processed by AI and other programs.',
    ),
  },
];

// ---------------------------------------------------------------- tampilan

function langSwitch() {
  const b = (l: Lang, label: string) => `<button type="button" data-lang="${l}" class="${l === lang ? 'on' : ''}" aria-pressed="${l === lang}">${label}</button>`;
  return `<div class="lang" role="group" aria-label="Bahasa / Language">${b('id', 'ID')}${b('en', 'EN')}</div>`;
}

function recentHtml(list: Recent[]) {
  if (!list.length) return '';
  const cards = list
    .slice(0, 6)
    .map(
      (p) => `<a class="proj" href="app.html?project=${encodeURIComponent(p.id)}">
        <span class="proj-ic">${icon('folder', 22)}</span>
        <span class="proj-t"><b>${esc(tr(p.name))}</b><small>${p.rooms} ${L('ruangan', 'rooms')} · ${p.floors} ${L('lantai', p.floors > 1 ? 'floors' : 'floor')}${p.updated ? ` · ${fmtDate(p.updated)}` : ''}</small></span>
        <span class="proj-go">${L('Lanjutkan', 'Continue')} →</span>
      </a>`,
    )
    .join('');
  return `<section class="recent wrap" id="proyek">
    <h2>${L('Lanjutkan proyekmu', 'Continue your projects')}</h2>
    <div class="proj-grid">${cards}</div>
  </section>`;
}

function render() {
  const recent = recentProjects();
  const root = document.getElementById('home')!;
  root.innerHTML = `
  <header class="top">
    <div class="wrap top-in">
      <a class="brand" href="./">${icon('home', 22)}<span>Denah 3D</span></a>
      <nav class="nav">
        <a href="#fitur">${L('Fitur', 'Features')}</a>
        <a href="#cara">${L('Cara kerja', 'How it works')}</a>
        <a href="#blender">${L('Blender & AI', 'Blender & AI')}</a>
        <a href="#faq">FAQ</a>
      </nav>
      ${langSwitch()}
      <a class="btn primary small" href="app.html">${L('Buka editor', 'Open editor')}</a>
    </div>
  </header>

  <section class="hero">
    <div class="wrap hero-in">
      <div class="hero-text">
        <p class="eyebrow">${L('Gratis · tanpa akun · langsung di browser', 'Free · no account · right in your browser')}</p>
        <h1>${L('Rancang rumahmu dalam <em>2D & 3D</em>, lalu cetak gambar kerjanya untuk tukang.', 'Design your house in <em>2D & 3D</em>, then print the working drawings for your builder.')}</h1>
        <p class="lead">${L(
          'Gambar denah dengan ukuran asli, tata perabot, lihat hasilnya dalam 3D, dan unduh PDF berskala lengkap dengan ukuran. Cocok untuk merencanakan bangun, renovasi, atau sekadar berimajinasi.',
          'Draw plans to real dimensions, arrange furniture, see the result in 3D and download a scaled PDF with all the dimensions. Great for planning a build, a renovation, or just dreaming.',
        )}</p>
        <div class="cta">
          <a class="btn primary" href="app.html?new=1">${icon('plus', 18)} ${L('Mulai desain baru', 'Start a new design')}</a>
          <a class="btn" href="app.html?sample=1">${icon('cube', 18)} ${L('Coba rumah contoh', 'Try the sample house')}</a>
        </div>
        <p class="fine">${L('Denah tersimpan di browser ini. Tidak ada yang dikirim ke server.', 'Plans are stored in this browser. Nothing is sent to a server.')}</p>
      </div>
      <figure class="hero-shot">
        <div class="frame"><span></span><span></span><span></span></div>
        <img src="${img('hero')}" alt="${L('Editor Denah 3D: denah 2D dan tampilan 3D berdampingan', 'Denah 3D editor: 2D plan and 3D view side by side')}" width="1280" height="760" />
      </figure>
    </div>
  </section>

  ${recentHtml(recent)}

  <section class="features wrap" id="fitur">
    <h2>${L('Semua yang dibutuhkan untuk merancang rumah', 'Everything you need to design a house')}</h2>
    <p class="sub">${L('Dibuat untuk cara membangun rumah di Indonesia: ukuran cm, tembok bata, dak, roster, ventilasi jalusi, KDB/KLB.', 'Built around how houses are actually built: dimensions in cm, brick walls, concrete slabs, breeze blocks, louvered vents, site coverage rules.')}</p>
    <div class="feat-grid">
      ${FEATURES.map((f) => `<article class="feat"><span class="feat-ic">${icon(f.icon, 22)}</span><h3>${f.title}</h3><p>${f.text}</p></article>`).join('')}
    </div>
  </section>

  <section class="steps" id="cara">
    <div class="wrap">
      <h2>${L('Dari ide ke gambar kerja dalam 3 langkah', 'From idea to working drawing in 3 steps')}</h2>
      <div class="step-grid">
        ${STEPS.map((s) => `<article class="step"><img src="${img(s.img)}" alt="" loading="lazy" width="640" height="420" /><h3>${s.title}</h3><p>${s.text}</p></article>`).join('')}
      </div>
    </div>
  </section>

  <section class="blender wrap" id="blender">
    <h2>${L('Lanjutkan di Blender, atau minta bantuan AI', 'Continue in Blender, or get help from AI')}</h2>
    <p class="sub">${L('Denah disimpan sebagai JSON terbuka, jadi mudah dibawa ke mana saja.', 'Plans are stored as open JSON, so they’re easy to take anywhere.')}</p>
    <div class="bl-grid">
      <article class="bl">
        <span class="feat-ic">${icon('download', 22)}</span>
        <h3>${L('Impor ke Blender', 'Import into Blender')}</h3>
        <ol>
          <li>${L('Di editor: <b>Menu → Simpan ke file (JSON)</b>.', 'In the editor: <b>Menu → Save to file (JSON)</b>.')}</li>
          <li>${L('Unduh skrip', 'Download the script')} <a href="blender_import.py" download><code>blender_import.py</code></a>.</li>
          <li>${L('Di Blender: <b>Scripting</b> → buka skrip → isi <code>JSON_PATH</code> → <b>Run Script</b>.', 'In Blender: <b>Scripting</b> → open the script → set <code>JSON_PATH</code> → <b>Run Script</b>.')}</li>
        </ol>
        <p>${L(
          'Hasilnya tembok berlubang, dak, lantai, kusen & kaca, serta perabot sebagai objek terpisah (origin di tengah, sudah diputar) — siap diberi material atau diganti model lain.',
          'You get walls with openings, slabs, floors, frames & glass, and furniture as separate objects (origin at the center, already rotated) — ready for materials or to be swapped with other models.',
        )}</p>
      </article>
      <article class="bl">
        <span class="feat-ic">${icon('sparkle', 22)}</span>
        <h3>${L('Pakai ChatGPT, Claude, Gemini, …', 'Use ChatGPT, Claude, Gemini, …')}</h3>
        <ol>
          <li>${L('Di editor: <b>Menu → Salin JSON ke clipboard</b>.', 'In the editor: <b>Menu → Copy JSON to clipboard</b>.')}</li>
          <li>${L('Salin prompt di bawah, tempel ke AI bersama JSON-nya, tulis permintaanmu.', 'Copy the prompt below, paste it into the AI together with the JSON and write your request.')}</li>
          <li>${L('Bila AI mengembalikan JSON baru: <b>Menu → Tempel JSON…</b> untuk membukanya lagi.', 'If the AI returns new JSON: <b>Menu → Paste JSON…</b> to open it again.')}</li>
        </ol>
        <button type="button" class="btn small" data-copy-prompt>${icon('copy', 16)} <span>${L('Salin prompt untuk AI', 'Copy the AI prompt')}</span></button>
        <details class="prompt"><summary>${L('Lihat prompt', 'Show the prompt')}</summary><pre>${esc(AI_PROMPT)}</pre></details>
      </article>
      <article class="bl">
        <span class="feat-ic">${icon('claude', 22)}</span>
        <h3>${L('Edit langsung lewat Claude (MCP)', 'Edit live with Claude (MCP)')}</h3>
        <p>${L(
          'Untuk pengguna mahir: hubungkan Claude Code atau Claude Desktop ke editor yang sedang terbuka. Claude bisa membuat ruangan, memasang jendela & perabot, mengambil screenshot 3D, dan Undo — semua tampil langsung di layar.',
          'For power users: connect Claude Code or Claude Desktop to the open editor. Claude can create rooms, place windows & furniture, take 3D screenshots and undo — all shown live on screen.',
        )}</p>
        <p class="muted">${L('Butuh menjalankan server MCP kecil di komputermu. Langkahnya ada di README proyek.', 'Requires running a small MCP server on your computer. The steps are in the project README.')}</p>
      </article>
    </div>
  </section>

  <section class="faq wrap" id="faq">
    <h2>${L('Pertanyaan umum', 'Frequently asked questions')}</h2>
    ${FAQ.map((f) => `<details><summary>${f.q}</summary><p>${f.a}</p></details>`).join('')}
  </section>

  <section class="final">
    <div class="wrap final-in">
      <h2>${L('Siap merancang rumahmu?', 'Ready to design your house?')}</h2>
      <div class="cta">
        <a class="btn primary" href="app.html?new=1">${icon('plus', 18)} ${L('Mulai desain baru', 'Start a new design')}</a>
        <a class="btn ghost" href="app.html?sample=1">${L('Coba rumah contoh', 'Try the sample house')}</a>
      </div>
    </div>
  </section>

  <footer class="foot">
    <div class="wrap foot-in">
      <span>Denah 3D</span>
      <span class="muted">${L(
        'Alat bantu gambar — bukan pengganti arsitek/insinyur. Cek ukuran di lapangan sebelum membangun.',
        'A drawing aid — not a replacement for an architect/engineer. Verify dimensions on site before building.',
      )}</span>
      ${langSwitch()}
    </div>
  </footer>`;

  root.querySelectorAll<HTMLButtonElement>('[data-lang]').forEach((b) =>
    b.addEventListener('click', () => {
      if (b.dataset.lang !== lang) setLang(b.dataset.lang as Lang);
    }),
  );
  const copyBtn = root.querySelector<HTMLButtonElement>('[data-copy-prompt]')!;
  copyBtn.addEventListener('click', async () => {
    const label = copyBtn.querySelector('span')!;
    try {
      await navigator.clipboard.writeText(AI_PROMPT);
      label.textContent = L('Prompt disalin ✓', 'Prompt copied ✓');
    } catch {
      root.querySelector<HTMLDetailsElement>('details.prompt')!.open = true;
      label.textContent = L('Salin manual dari kotak di bawah', 'Copy it manually from the box below');
    }
    setTimeout(() => (label.textContent = L('Salin prompt untuk AI', 'Copy the AI prompt')), 2500);
  });
}

render();
