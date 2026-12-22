#!/usr/bin/env node
// Server MCP Denah 3D: Claude (Claude Code / Claude Desktop) mengedit denah yang sedang terbuka di browser.
//
//   Claude ──stdio (MCP)──> server ini ──WebSocket 127.0.0.1:4180──> tab app Denah 3D
//
// App menyambung ke sini setelah menu Data → "Sambungkan ke Claude (MCP)" (atau URL ?mcp=1).
// Semua perubahan dijalankan oleh app sendiri (validasi, Undo, tampilan 2D/3D ikut berubah).
// Log hanya ke stderr: stdout dipakai protokol MCP.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { WebSocketServer } from 'ws';
import { z } from 'zod';

const PORT = Number(process.env.DENAH_MCP_PORT || 4180);
// Origin yang boleh menyambung: localhost/127.0.0.1 (port berapa pun) + tambahan dari env (dipisah koma),
// mis. DENAH_MCP_ORIGINS=https://user.github.io
const EXTRA_ORIGINS = (process.env.DENAH_MCP_ORIGINS || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);
const TIMEOUT_MS = 20000;

const log = (...a) => console.error('[denah-mcp]', ...a);

function originAllowed(origin) {
  if (!origin) return false;
  if (EXTRA_ORIGINS.includes(origin)) return true;
  try {
    const u = new URL(origin);
    return (u.protocol === 'http:' || u.protocol === 'https:') && (u.hostname === 'localhost' || u.hostname === '127.0.0.1');
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------- jembatan ke browser

/** Tab app yang tersambung, terbaru di akhir (yang terbaru yang dipakai). */
const clients = [];
const pending = new Map();
let nextId = 1;

const wss = new WebSocketServer({
  host: '127.0.0.1',
  port: PORT,
  verifyClient: ({ origin }, done) => {
    const ok = originAllowed(origin);
    if (!ok) log(`tolak sambungan dari origin ${origin ?? '(kosong)'}`);
    done(ok, 403, 'Origin tidak diizinkan');
  },
});
wss.on('listening', () => log(`menunggu app di ws://127.0.0.1:${PORT}`));
wss.on('error', (e) => log('WebSocket error:', e.message));
wss.on('connection', (ws, req) => {
  const info = { ws, origin: req.headers.origin, project: '' };
  clients.push(info);
  log(`app tersambung dari ${info.origin}`);
  ws.on('message', (data) => {
    let msg;
    try {
      msg = JSON.parse(String(data));
    } catch {
      return;
    }
    if (msg.type === 'hello') {
      info.project = String(msg.project ?? '');
      return;
    }
    const p = pending.get(msg.id);
    if (!p) return;
    pending.delete(msg.id);
    clearTimeout(p.timer);
    if (msg.ok) p.resolve(msg.result);
    else p.reject(new Error(String(msg.error ?? 'Gagal di app.')));
  });
  ws.on('close', () => {
    const i = clients.indexOf(info);
    if (i >= 0) clients.splice(i, 1);
    log('app terputus');
  });
});

function call(method, params = {}) {
  const c = clients[clients.length - 1];
  if (!c || c.ws.readyState !== 1) {
    return Promise.reject(
      new Error(
        `App Denah 3D belum tersambung. Buka app di browser, lalu menu Data → "Sambungkan ke Claude (MCP)" (server menunggu di ws://127.0.0.1:${PORT}).`,
      ),
    );
  }
  const id = nextId++;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error(`App tidak menjawab dalam ${TIMEOUT_MS / 1000} detik.`));
    }, TIMEOUT_MS);
    pending.set(id, { resolve, reject, timer });
    c.ws.send(JSON.stringify({ id, method, params }));
  });
}

// ---------------------------------------------------------------- tools

const server = new McpServer({ name: 'denah3d', version: '1.0.0' });

const text = (v) => ({ content: [{ type: 'text', text: typeof v === 'string' ? v : JSON.stringify(v, null, 2) }] });
const fail = (e) => ({ content: [{ type: 'text', text: e instanceof Error ? e.message : String(e) }], isError: true });

/** Daftarkan tool yang meneruskan argumennya ke method app dengan nama yang sama. */
function bridgeTool(name, description, inputSchema, opts = {}) {
  server.registerTool(name, { description, inputSchema, annotations: opts.annotations }, async (args) => {
    try {
      const res = await call(name, args ?? {});
      if (res && res.image) return { content: [{ type: 'image', data: res.image, mimeType: 'image/png' }, ...(res.note ? [{ type: 'text', text: res.note }] : [])] };
      return text(res);
    } catch (e) {
      return fail(e);
    }
  });
}

const readOnly = { annotations: { readOnlyHint: true } };
const pt = z.tuple([z.number(), z.number()]);
const compass = z.enum(['utara', 'selatan', 'timur', 'barat']);
const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'warna #rrggbb');

server.registerTool(
  'status',
  { description: 'Cek apakah app Denah 3D tersambung, dan proyek apa yang terbuka.', annotations: { readOnlyHint: true } },
  async () => {
    const c = clients[clients.length - 1];
    if (!c) return text({ connected: false, port: PORT, hint: 'Buka app, menu Data → "Sambungkan ke Claude (MCP)".' });
    try {
      return text({ connected: true, ...(await call('status')) });
    } catch (e) {
      return fail(e);
    }
  },
);

bridgeTool(
  'get_plan',
  'Ringkasan LANTAI AKTIF denah yang terbuka (satuan cm) + daftar lantai (storeys, activeStorey): ruangan (luas, sisi dalam per arah + id tembok), tembok (ujung, panjang, tebal, jenis, ruangan di kiri/kanan), bukaan, perabot, kavling, jalan. Koordinat: x barat→timur, y selatan→utara. Panggil ini dulu untuk mendapat id.',
  {},
  readOnly,
);
bridgeTool('get_plan_json', 'Denah lengkap sebagai JSON ekspor (satuan meter, termasuk field turunan). Besar; pakai get_plan untuk ringkasan.', {}, readOnly);
bridgeTool('get_catalog', 'Daftar pilihan: jenis bukaan (+ ukuran bawaan), jenis perabot (+ ukuran & parameter), jenis ruangan, atap, gaya pagar.', {}, readOnly);
bridgeTool(
  'screenshot',
  'Gambar tampilan saat ini (PNG). view "3d" = kanvas 3D (harus terlihat: tampilan 3D atau Berdampingan), "2d" = denah 2D.',
  { view: z.enum(['2d', '3d']).default('3d') },
  readOnly,
);

bridgeTool(
  'add_walls',
  'Gambar tembok berurutan melalui titik-titik (cm, garis as). closed=true menutup ke titik pertama. Ruangan terdeteksi otomatis dari tembok yang menutup. kind: wall (tembok), fence (pagar), separator (pemisah tanpa tembok).',
  {
    points: z.array(pt).min(2),
    closed: z.boolean().default(false),
    thickness: z.number().positive().optional(),
    kind: z.enum(['wall', 'fence', 'separator']).default('wall'),
  },
);
bridgeTool(
  'add_room',
  'Buat ruangan dari poligon SISI DALAM (plester ke plester, cm), mis. hasil ukur 300 × 400. Tembok dibuat di luar sisi dalam setengah tebal lalu menyatu dengan tembok yang berimpit. Bisa sekaligus memberi nama/jenis.',
  {
    inner: z.array(pt).min(3),
    thickness: z.number().positive().default(10),
    name: z.string().optional(),
    type: z.enum(['kamar', 'ruang_bersama', 'dapur_servis', 'km_wc', 'tangga', 'luar', 'sumur_cahaya']).optional(),
  },
);
bridgeTool(
  'update_wall',
  'Ubah tembok: tebal, tinggi (null = ikut plafon / 150 untuk pagar), jenis (wall/fence/separator), gaya pagar, catatan.',
  {
    id: z.string(),
    thickness: z.number().positive().optional(),
    height: z.number().positive().nullable().optional(),
    kind: z.enum(['wall', 'fence', 'separator']).optional(),
    fence: z.object({ style: z.enum(['besi', 'bata_besi', 'kayu']), plinth: z.number().min(0) }).optional(),
    notes: z.string().optional(),
  },
);
bridgeTool(
  'set_length',
  'Ubah panjang. Dengan roomId: panjang SISI DALAM ruangan itu (plester ke plester; sisi segaris yang tergabung dihitung total). Tanpa roomId: panjang as tembok. hold = ujung yang ditahan: "A"/"B" (node A/B tembok) atau nama arah ("barat","timur","utara","selatan"). Tembok tegak lurus di ujung yang bergerak ikut bergeser sejajar.',
  {
    wallId: z.string(),
    length: z.number().positive(),
    roomId: z.string().optional(),
    hold: z.string().default('A'),
  },
);
bridgeTool('delete_wall', 'Hapus tembok (bukaan di dalamnya ikut terhapus).', { id: z.string() });
bridgeTool(
  'update_room',
  'Ubah ruangan: nama, jenis, atap (dak/terbuka/kanopi), tinggi plafon, level lantai, lantai (bahan/warna/ukuran ubin), cat dinding dalam, sudah diukur, sisi segaris dipisah, catatan.',
  {
    id: z.string(),
    name: z.string().optional(),
    type: z.enum(['kamar', 'ruang_bersama', 'dapur_servis', 'km_wc', 'tangga', 'luar', 'sumur_cahaya']).optional(),
    roof: z.enum(['dak', 'terbuka', 'kanopi']).optional(),
    ceilingHeight: z.number().positive().optional(),
    floorLevel: z.number().optional(),
    measured: z.boolean().optional(),
    splitSides: z.boolean().optional(),
    floor: z
      .object({
        material: z.enum(['keramik', 'granit', 'kayu', 'vinyl', 'beton', 'rumput', 'koral', 'paving', 'batu_alam', 'karpet', 'tanah']),
        color: hex.optional(),
        tile: z.number().min(0).optional(),
      })
      .nullable()
      .optional()
      .describe('Lantai ruangan; null = warna bawaan jenis ruangan. tile = ukuran ubin/papan (cm).'),
    wallColor: hex.nullable().optional().describe('Cat dinding sisi dalam ruangan; null = bawaan.'),
    notes: z.string().optional(),
  },
);
bridgeTool('update_settings', 'Pengaturan denah: cat dinding luar (null = bawaan), tinggi plafon & tebal tembok bawaan.', {
  exteriorColor: hex.nullable().optional(),
  defaultCeilingHeight: z.number().positive().optional(),
  defaultWallThickness: z.number().positive().optional(),
});

const openingFields = {
  type: z.string().optional(),
  offsetFrom: z.enum(['A', 'B']).optional(),
  offset: z.number().optional(),
  width: z.number().positive().optional(),
  sill: z.number().min(0).optional(),
  head: z.number().positive().optional(),
  leaves: z.number().int().min(0).optional(),
  side: z.enum(['left', 'right']).optional().describe('Sisi tembok tempat daun membuka / muka lekukan (relatif A→B).'),
  hinge: z.enum(['A', 'B']).optional(),
  recess: z.object({ depth: z.number().positive(), mode: z.enum(['masuk', 'menonjol']) }).optional(),
  transom: z.object({ height: z.number().min(10), kind: z.enum(['jalusi', 'kaca']) }).nullable().optional(),
  notes: z.string().optional(),
};
bridgeTool(
  'add_opening',
  'Pasang bukaan di tembok. type: pintu, jendela, ventilasi, roster, glass_block, bukaan, pintu_lipat, pintu_geser, pintu_geser_biasa, lekukan, exhaust. offset = jarak dari sudut plester di ujung offsetFrom (cm). Tanpa offset: di tengah tembok. Ukuran/ambang kosong = bawaan jenisnya.',
  { wallId: z.string(), ...openingFields, type: z.string() },
);
bridgeTool('update_opening', 'Ubah bukaan (field yang diisi saja). transom null = hapus ventilasi atas.', { id: z.string(), wallId: z.string().optional(), ...openingFields });
bridgeTool('delete_opening', 'Hapus bukaan.', { id: z.string() });

bridgeTool(
  'add_furniture',
  'Pasang perabot/tangga/zona lantai di titik tengah (x, y) cm. Lihat get_catalog untuk jenis & params. snap=true menempelkan ke tembok terdekat (membelakangi tembok).',
  {
    type: z.string(),
    x: z.number(),
    y: z.number(),
    rotation: z.number().optional(),
    width: z.number().positive().optional(),
    depth: z.number().positive().optional(),
    height: z.number().positive().optional(),
    elevation: z.number().min(0).optional(),
    mirror: z.boolean().optional(),
    name: z.string().optional(),
    params: z.record(z.string(), z.number()).optional(),
    color: hex.optional().describe('Warna bagian utama (cat mobil, kain sofa, kayu lemari, …).'),
    snap: z.boolean().default(true),
  },
);
bridgeTool('update_furniture', 'Ubah perabot (field yang diisi saja).', {
  id: z.string(),
  x: z.number().optional(),
  y: z.number().optional(),
  rotation: z.number().optional(),
  width: z.number().positive().optional(),
  depth: z.number().positive().optional(),
  height: z.number().positive().optional(),
  elevation: z.number().min(0).optional(),
  mirror: z.boolean().optional(),
  name: z.string().optional(),
  params: z.record(z.string(), z.number()).optional(),
  color: hex.nullable().optional(),
  notes: z.string().optional(),
});
bridgeTool('delete_furniture', 'Hapus perabot.', { id: z.string() });

bridgeTool(
  'set_lot',
  'Kavling: polygon baru (cm), atau fitToBuilding (kavling = garis luar bangunan + margin cm), atau follow (ikuti bangunan otomatis; null = matikan).',
  {
    polygon: z.array(pt).optional(),
    fitToBuilding: z.number().min(0).optional(),
    follow: z.number().min(0).nullable().optional(),
  },
);
bridgeTool(
  'set_road',
  'Jalan simulasi di depan kavling (null = sembunyikan). slope dalam derajat; level = tinggi jalan di depan tengah kavling relatif lantai (cm, minus = lebih rendah).',
  {
    road: z
      .object({
        side: compass,
        downTo: compass,
        slope: z.number().min(0).max(45),
        level: z.number(),
        width: z.number().positive().default(600),
        gap: z.number().min(0).default(50),
      })
      .nullable(),
  },
);
bridgeTool('select', 'Pilih objek di app supaya pengguna melihatnya (panel & sorotan).', {
  kind: z.enum(['wall', 'room', 'opening', 'furniture', 'node']).nullable(),
  id: z.string().optional(),
});
bridgeTool(
  'switch_storey',
  'Pindah lantai yang diedit. Semua tool lain (tembok, ruangan, bukaan, perabot) bekerja pada lantai aktif. Daftar lantai ada di get_plan → storeys.',
  { id: z.string() },
);
bridgeTool(
  'add_storey',
  'Tambah lantai di atas lantai teratas. elevation kosong = puncak lantai teratas (plafon + dak). copyWalls = salin tembok lantai teratas sebagai awal. activate = langsung jadikan lantai aktif.',
  {
    name: z.string().optional(),
    elevation: z.number().optional(),
    copyWalls: z.boolean().default(false),
    activate: z.boolean().default(true),
  },
);
bridgeTool('update_storey', 'Ubah nama atau ketinggian lantai (cm relatif lantai 1; lantai 1 tetap 0).', {
  id: z.string(),
  name: z.string().optional(),
  elevation: z.number().optional(),
});
bridgeTool('delete_storey', 'Hapus lantai beserta isinya (minimal satu lantai tersisa).', { id: z.string() });
bridgeTool('undo', 'Batalkan perubahan terakhir (sama dengan Ctrl+Z di app).', {});
bridgeTool('redo', 'Ulangi perubahan yang dibatalkan.', {});

await server.connect(new StdioServerTransport());
log('server MCP siap (stdio)');
