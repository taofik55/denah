// Katalog perabot: label, ukuran bawaan (cm), parameter khusus, ukuran cepat.
import type { FurnitureType } from './types';

export interface ParamOption {
  v: number;
  label: string;
}

export interface ParamDef {
  key: string;
  label: string;
  def: number;
  /** Tampilkan di panel hanya bila parameter lain bernilai salah satu dari values (daftar = semua syarat). */
  showIf?: ParamCond | ParamCond[];
  /** 'cm' = panjang (dikonversi ke meter saat ekspor), 'n' = jumlah, 'opt' = pilihan. */
  unit: 'cm' | 'n' | 'opt';
  min?: number;
  max?: number;
  options?: ParamOption[];
}

export interface ParamCond {
  key: string;
  values: number[];
}

export interface FurniturePreset {
  label: string;
  w: number;
  d: number;
  h?: number;
  /** Parameter yang ikut diset (mis. bentuk tangga). */
  params?: Record<string, number>;
}

export interface FurnitureDef {
  label: string;
  group: string;
  w: number;
  d: number;
  h: number;
  elevation?: number;
  params: ParamDef[];
  presets?: FurniturePreset[];
  /** Label tombol cermin: [biasa, dicerminkan]. Tanpa ini, cermin tidak ditampilkan. */
  mirrorLabels?: [string, string];
}

export const FURNITURE_GROUPS = ['Kamar tidur', 'Ruang tamu & makan', 'Penyimpanan', 'Dapur & cuci', 'Kamar mandi', 'Lantai & taman', 'Kendaraan', 'Tangga', 'Lainnya'];

/** Bahan zona lantai (nilai parameter 'bahan'). */
export const FLOOR_ZONE_MATERIALS = [
  { v: 0, label: 'Rumput sintetis' },
  { v: 1, label: 'Batu koral/sikat' },
  { v: 2, label: 'Kerikil' },
  { v: 3, label: 'Deck kayu' },
  { v: 4, label: 'Keramik/granit' },
  { v: 5, label: 'Karpet' },
  { v: 6, label: 'Batu alam' },
];

export const FURNITURE: Record<FurnitureType, FurnitureDef> = {
  kasur: {
    label: 'Kasur',
    group: 'Kamar tidur',
    w: 160,
    d: 200,
    h: 45,
    params: [
      { key: 'sandaran', label: 'Tinggi sandaran kepala', def: 100, unit: 'cm', min: 0 },
      { key: 'bantal', label: 'Jumlah bantal', def: 2, unit: 'n', min: 0, max: 4 },
    ],
    presets: [
      { label: 'Single 90×200', w: 90, d: 200 },
      { label: '120×200', w: 120, d: 200 },
      { label: 'Queen 160×200', w: 160, d: 200 },
      { label: 'King 180×200', w: 180, d: 200 },
      { label: '200×200', w: 200, d: 200 },
    ],
  },
  sofa: {
    label: 'Sofa lurus',
    group: 'Ruang tamu & makan',
    w: 200,
    d: 85,
    h: 80,
    params: [
      { key: 'dudukan', label: 'Jumlah dudukan', def: 3, unit: 'n', min: 1, max: 6 },
      { key: 'lengan', label: 'Lebar lengan', def: 15, unit: 'cm', min: 0 },
      { key: 'tinggiDuduk', label: 'Tinggi dudukan', def: 42, unit: 'cm', min: 10 },
    ],
    presets: [
      { label: '1 dudukan', w: 90, d: 85 },
      { label: '2 dudukan', w: 150, d: 85 },
      { label: '3 dudukan', w: 200, d: 85 },
    ],
  },
  sofa_l: {
    label: 'Sofa L',
    group: 'Ruang tamu & makan',
    w: 260,
    d: 170,
    h: 80,
    params: [
      { key: 'dalamDuduk', label: 'Kedalaman dudukan', def: 85, unit: 'cm', min: 40 },
      { key: 'lengan', label: 'Lebar lengan', def: 15, unit: 'cm', min: 0 },
      { key: 'tinggiDuduk', label: 'Tinggi dudukan', def: 42, unit: 'cm', min: 10 },
    ],
    mirrorLabels: ['Sisi L di kiri', 'Sisi L di kanan'],
  },
  kursi: {
    label: 'Kursi',
    group: 'Ruang tamu & makan',
    w: 45,
    d: 50,
    h: 85,
    params: [{ key: 'tinggiDuduk', label: 'Tinggi dudukan', def: 45, unit: 'cm', min: 10 }],
  },
  meja: {
    label: 'Meja',
    group: 'Ruang tamu & makan',
    w: 120,
    d: 75,
    h: 75,
    params: [],
    presets: [
      { label: 'Makan 4 orang', w: 120, d: 75, h: 75 },
      { label: 'Makan 6 orang', w: 180, d: 90, h: 75 },
      { label: 'Kerja', w: 100, d: 60, h: 75 },
      { label: 'Meja kopi', w: 100, d: 50, h: 45 },
      { label: 'Nakas', w: 45, d: 40, h: 55 },
    ],
  },
  meja_tv: {
    label: 'Bufet/meja TV',
    group: 'Ruang tamu & makan',
    w: 150,
    d: 40,
    h: 50,
    params: [{ key: 'tv', label: 'Lebar TV (0 = tanpa TV)', def: 110, unit: 'cm', min: 0 }],
  },
  rak: {
    label: 'Rak terbuka',
    group: 'Penyimpanan',
    w: 80,
    d: 30,
    h: 180,
    params: [{ key: 'susun', label: 'Jumlah susun', def: 5, unit: 'n', min: 1, max: 15 }],
    presets: [
      { label: 'Rak buku', w: 80, d: 30, h: 180 },
      { label: 'Rak sepatu', w: 80, d: 35, h: 90 },
      { label: 'Rak dinding', w: 60, d: 20, h: 40 },
    ],
  },
  drawer: {
    label: 'Drawer/laci',
    group: 'Penyimpanan',
    w: 80,
    d: 45,
    h: 100,
    params: [
      { key: 'laci', label: 'Jumlah laci (baris)', def: 4, unit: 'n', min: 1, max: 10 },
      { key: 'kolom', label: 'Jumlah kolom', def: 1, unit: 'n', min: 1, max: 4 },
    ],
    presets: [
      { label: 'Nakas', w: 45, d: 40, h: 55 },
      { label: 'Drawer 4 susun', w: 80, d: 45, h: 100 },
      { label: 'Drawer lebar', w: 120, d: 45, h: 80 },
    ],
  },
  lemari: {
    label: 'Lemari',
    group: 'Penyimpanan',
    w: 120,
    d: 60,
    h: 200,
    params: [{ key: 'pintu', label: 'Jumlah pintu', def: 2, unit: 'n', min: 1, max: 8 }],
    presets: [
      { label: '1 pintu', w: 60, d: 60, h: 200 },
      { label: '2 pintu', w: 120, d: 60, h: 200 },
      { label: '3 pintu', w: 160, d: 60, h: 200 },
      { label: 'Gantung dapur', w: 120, d: 35, h: 70 },
    ],
    mirrorLabels: ['Biasa', 'Dicerminkan'],
  },
  meja_dapur: {
    label: 'Kitchen set bawah',
    group: 'Dapur & cuci',
    w: 200,
    d: 60,
    h: 85,
    params: [
      {
        key: 'bakCuci',
        label: 'Bak cuci piring',
        def: 1,
        unit: 'opt',
        options: [
          { v: 0, label: 'Tidak ada' },
          { v: 1, label: 'Ada' },
        ],
      },
      { key: 'tungku', label: 'Tungku kompor (0 = tanpa)', def: 2, unit: 'n', min: 0, max: 4 },
    ],
    mirrorLabels: ['Bak di kanan', 'Bak di kiri'],
  },
  kulkas: {
    label: 'Kulkas',
    group: 'Dapur & cuci',
    w: 60,
    d: 65,
    h: 170,
    params: [
      {
        key: 'pintu',
        label: 'Model pintu',
        def: 2,
        unit: 'opt',
        options: [
          { v: 1, label: '1 pintu' },
          { v: 2, label: '2 pintu (atas-bawah)' },
          { v: 3, label: '2 pintu samping' },
        ],
      },
    ],
    presets: [
      { label: '1 pintu', w: 55, d: 60, h: 125 },
      { label: '2 pintu', w: 60, d: 65, h: 170 },
      { label: 'Side by side', w: 90, d: 70, h: 180 },
    ],
    mirrorLabels: ['Engsel kanan', 'Engsel kiri'],
  },
  mesin_cuci: {
    label: 'Mesin cuci',
    group: 'Dapur & cuci',
    w: 60,
    d: 60,
    h: 85,
    params: [
      {
        key: 'bukaan',
        label: 'Bukaan',
        def: 0,
        unit: 'opt',
        options: [
          { v: 0, label: 'Depan (front load)' },
          { v: 1, label: 'Atas (top load)' },
          { v: 2, label: '2 tabung' },
        ],
      },
    ],
    presets: [
      { label: 'Front load', w: 60, d: 60, h: 85 },
      { label: 'Top load', w: 55, d: 57, h: 95 },
      { label: '2 tabung', w: 78, d: 45, h: 92 },
    ],
  },
  wastafel: {
    label: 'Wastafel',
    group: 'Kamar mandi',
    w: 50,
    d: 42,
    h: 85,
    params: [],
  },
  closet_duduk: {
    label: 'Closet duduk',
    group: 'Kamar mandi',
    w: 38,
    d: 68,
    h: 78,
    params: [{ key: 'tinggiDuduk', label: 'Tinggi dudukan', def: 40, unit: 'cm', min: 20 }],
  },
  closet_jongkok: {
    label: 'Closet jongkok',
    group: 'Kamar mandi',
    w: 42,
    d: 55,
    h: 12,
    params: [],
  },
  bak_mandi: {
    label: 'Bak mandi',
    group: 'Kamar mandi',
    w: 80,
    d: 60,
    h: 70,
    params: [{ key: 'tebal', label: 'Tebal dinding bak', def: 8, unit: 'cm', min: 1 }],
  },
  shower: {
    label: 'Area shower',
    group: 'Kamar mandi',
    w: 90,
    d: 90,
    h: 200,
    params: [
      {
        key: 'kaca',
        label: 'Sekat kaca',
        def: 1,
        unit: 'opt',
        options: [
          { v: 0, label: 'Tanpa sekat' },
          { v: 1, label: 'Ada sekat' },
        ],
      },
    ],
  },
  tangga: {
    label: 'Tangga',
    group: 'Tangga',
    // Tapak: lebar × dalam; tinggi = tinggi naik (lantai ke lantai atas). 240 × 340 → injakan ±25 cm untuk tinggi 300.
    w: 240,
    d: 340,
    h: 300,
    params: [
      {
        key: 'bentuk',
        label: 'Bentuk',
        def: 1,
        unit: 'opt',
        options: [
          { v: 0, label: 'Lurus' },
          { v: 1, label: 'L (bordes di sudut)' },
          { v: 2, label: 'U (bordes di belakang)' },
          { v: 3, label: 'Spiral (putar)' },
        ],
      },
      { key: 'lebarTangga', label: 'Lebar jalur tangga (L/U)', def: 90, unit: 'cm', min: 30, showIf: { key: 'bentuk', values: [1, 2] } },
      { key: 'bordes', label: 'Anak tangga sebelum bordes (0 = otomatis)', def: 0, unit: 'n', min: 0, max: 40, showIf: { key: 'bentuk', values: [1, 2] } },
      { key: 'putaran', label: 'Sudut putar total (spiral)', def: 360, unit: 'n', min: 180, max: 720, showIf: { key: 'bentuk', values: [3] } },
      { key: 'tiang', label: 'Diameter tiang tengah (spiral)', def: 14, unit: 'cm', min: 6, max: 60, showIf: { key: 'bentuk', values: [3] } },
      {
        key: 'massif',
        label: 'Badan',
        def: 1,
        unit: 'opt',
        showIf: { key: 'bentuk', values: [0, 1, 2] },
        options: [
          { v: 1, label: 'Massif (beton di bawah)' },
          { v: 2, label: 'Melayang beton (kantilever, tertanam di dinding)' },
          { v: 0, label: 'Melayang (rangka besi)' },
        ],
      },
      {
        key: 'kolong',
        label: 'Kolong tangga',
        def: 0,
        unit: 'opt',
        showIf: { key: 'bentuk', values: [0, 1, 2] },
        options: [
          { v: 0, label: 'Tertutup' },
          { v: 1, label: 'Kolong terbuka (gudang)' },
          { v: 2, label: 'Kolong jadi WC' },
        ],
      },
      {
        key: 'kloset',
        label: 'Kloset (WC kolong)',
        def: 0,
        unit: 'opt',
        showIf: [
          { key: 'kolong', values: [2] },
          { key: 'bentuk', values: [0, 1, 2] },
        ],
        options: [
          { v: 0, label: 'Kloset duduk' },
          { v: 1, label: 'Kloset jongkok' },
        ],
      },
      {
        key: 'bahan',
        label: 'Injakan',
        def: 0,
        unit: 'opt',
        options: [
          { v: 0, label: 'Keramik/granit' },
          { v: 1, label: 'Kayu' },
        ],
      },
      {
        key: 'pegangan',
        label: 'Pegangan',
        def: 1,
        unit: 'opt',
        options: [
          { v: 0, label: 'Tanpa' },
          { v: 1, label: 'Sisi terbuka' },
          { v: 2, label: 'Dua sisi' },
        ],
      },
      {
        key: 'void',
        label: 'Void (lubang dak di atas tangga)',
        def: 0,
        unit: 'opt',
        options: [
          { v: 0, label: 'Otomatis (secukupnya untuk ruang kepala)' },
          { v: 1, label: 'Seluruh tangga' },
          { v: 2, label: 'Atur sendiri (persegi)' },
          { v: 3, label: 'Tanpa void' },
        ],
      },
      { key: 'ruangKepala', label: 'Ruang kepala minimal', def: 200, unit: 'cm', min: 0, max: 400, showIf: { key: 'void', values: [0] } },
      { key: 'voidW', label: 'Lebar void (0 = selebar tangga)', def: 0, unit: 'cm', min: 0, max: 2000, showIf: { key: 'void', values: [2] } },
      { key: 'voidD', label: 'Panjang void (0 = sedalam tangga)', def: 0, unit: 'cm', min: 0, max: 2000, showIf: { key: 'void', values: [2] } },
      { key: 'voidX', label: 'Geser void ke kanan', def: 0, unit: 'cm', min: -2000, max: 2000, showIf: { key: 'void', values: [2] } },
      { key: 'voidY', label: 'Geser void ke depan (dari sisi belakang)', def: 0, unit: 'cm', min: -2000, max: 2000, showIf: { key: 'void', values: [2] } },
    ],
    presets: [
      { label: '240×340', w: 240, d: 340 },
      { label: '200×300 (sempit)', w: 200, d: 300 },
      { label: '100×450 (lurus)', w: 100, d: 450 },
      { label: '200×300 (U)', w: 200, d: 300 },
      { label: 'Spiral Ø160', w: 160, d: 160, params: { bentuk: 3 } },
      { label: 'Spiral Ø200', w: 200, d: 200, params: { bentuk: 3 } },
    ],
    mirrorLabels: ['Belok kanan', 'Belok kiri'],
  },
  zona_lantai: {
    label: 'Zona lantai',
    group: 'Lantai & taman',
    // Lebar = sepanjang tembok, dalam = lebar strip dari tembok.
    w: 200,
    d: 100,
    h: 2,
    params: [{ key: 'bahan', label: 'Bahan', def: 0, unit: 'opt', options: FLOOR_ZONE_MATERIALS }],
    presets: [
      { label: 'Strip 100 cm', w: 300, d: 100 },
      { label: 'Strip 50 cm', w: 300, d: 50 },
      { label: '100×100', w: 100, d: 100 },
      { label: '200×200', w: 200, d: 200 },
    ],
  },
  meja_makan: {
    label: 'Set meja makan',
    group: 'Ruang tamu & makan',
    // Tapak termasuk kursi di kedua sisi panjang.
    w: 160,
    d: 170,
    h: 75,
    params: [{ key: 'kursi', label: 'Jumlah kursi', def: 4, unit: 'n', min: 0, max: 10 }],
    presets: [
      { label: '4 kursi 120×160', w: 120, d: 160 },
      { label: '6 kursi 180×170', w: 180, d: 170 },
      { label: '8 kursi 220×180', w: 220, d: 180 },
    ],
  },
  rak_sepatu: {
    label: 'Rak sepatu',
    group: 'Penyimpanan',
    w: 80,
    d: 30,
    h: 90,
    params: [{ key: 'susun', label: 'Jumlah susun', def: 4, unit: 'n', min: 1, max: 10 }],
  },
  meja_rias: {
    label: 'Meja rias',
    group: 'Kamar tidur',
    w: 100,
    d: 45,
    h: 75,
    params: [
      {
        key: 'cermin',
        label: 'Cermin',
        def: 1,
        unit: 'opt',
        options: [
          { v: 0, label: 'Tanpa cermin' },
          { v: 1, label: 'Dengan cermin' },
        ],
      },
    ],
  },
  lemari_gantung: {
    label: 'Lemari gantung (kabinet atas)',
    group: 'Dapur & cuci',
    w: 120,
    d: 35,
    h: 70,
    elevation: 150,
    params: [{ key: 'pintu', label: 'Jumlah pintu', def: 2, unit: 'n', min: 1, max: 8 }],
  },
  ac: {
    label: 'AC split (unit dalam)',
    group: 'Lainnya',
    w: 80,
    d: 22,
    h: 28,
    elevation: 220,
    params: [],
    presets: [
      { label: '½–1 PK 80×22', w: 80, d: 22, h: 28 },
      { label: '1½–2 PK 100×24', w: 100, d: 24, h: 32 },
    ],
  },
  tanaman: {
    label: 'Tanaman pot',
    group: 'Lantai & taman',
    w: 50,
    d: 50,
    h: 120,
    params: [{ key: 'pot', label: 'Tinggi pot', def: 40, unit: 'cm', min: 5 }],
  },
  pohon: {
    label: 'Pohon',
    group: 'Lantai & taman',
    w: 300,
    d: 300,
    h: 500,
    params: [{ key: 'batang', label: 'Tinggi batang', def: 180, unit: 'cm', min: 20 }],
  },
  tandon: {
    label: 'Tandon air',
    group: 'Lantai & taman',
    w: 110,
    d: 110,
    h: 140,
    params: [{ key: 'kaki', label: 'Tinggi menara/kaki', def: 0, unit: 'cm', min: 0 }],
    presets: [
      { label: '550 L', w: 90, d: 90, h: 115 },
      { label: '1050 L', w: 110, d: 110, h: 140 },
      { label: '2000 L', w: 140, d: 140, h: 170 },
    ],
  },
  jemuran: {
    label: 'Jemuran',
    group: 'Lantai & taman',
    w: 150,
    d: 60,
    h: 150,
    params: [{ key: 'tali', label: 'Jumlah gantungan', def: 6, unit: 'n', min: 2, max: 12 }],
  },
  mobil: {
    label: 'Mobil',
    group: 'Kendaraan',
    // Lebar × panjang (depan mobil = sisi depan perabot).
    w: 180,
    d: 450,
    h: 150,
    params: [
      {
        key: 'jenis',
        label: 'Jenis',
        def: 1,
        unit: 'opt',
        options: [
          { v: 0, label: 'Sedan/hatchback' },
          { v: 1, label: 'MPV' },
          { v: 2, label: 'SUV' },
          { v: 3, label: 'Pikap' },
        ],
      },
    ],
    presets: [
      { label: 'City car 165×370', w: 165, d: 370, h: 150 },
      { label: 'Sedan 175×450', w: 175, d: 450, h: 145 },
      { label: 'MPV 175×450', w: 175, d: 450, h: 170 },
      { label: 'SUV 185×470', w: 185, d: 470, h: 180 },
      { label: 'Pikap 170×470', w: 170, d: 470, h: 180 },
    ],
  },
  motor: {
    label: 'Motor',
    group: 'Kendaraan',
    w: 70,
    d: 190,
    h: 110,
    params: [
      {
        key: 'jenis',
        label: 'Jenis',
        def: 0,
        unit: 'opt',
        options: [
          { v: 0, label: 'Matic' },
          { v: 1, label: 'Bebek' },
          { v: 2, label: 'Sport' },
        ],
      },
    ],
  },
  sepeda: {
    label: 'Sepeda',
    group: 'Kendaraan',
    w: 55,
    d: 170,
    h: 100,
    params: [],
  },
  kotak: {
    label: 'Kotak bebas',
    group: 'Lainnya',
    w: 60,
    d: 60,
    h: 60,
    params: [],
  },
};

export const FURNITURE_TYPE_LIST = Object.keys(FURNITURE) as FurnitureType[];

/**
 * Bahan bagian utama yang ikut berganti warna bila perabot diberi warna (Furniture.color),
 * mis. cat mobil, kain sofa, kayu lemari. Nama = kunci material perabot (FurnMat).
 */
export const PAINT_MAT: Record<FurnitureType, string> = {
  kasur: 'selimut',
  sofa: 'kain',
  sofa_l: 'kain',
  kursi: 'kayu',
  meja: 'kayu',
  meja_tv: 'kayu',
  rak: 'kayu',
  drawer: 'kayu',
  lemari: 'kayu',
  meja_dapur: 'kayu',
  kulkas: 'putih',
  mesin_cuci: 'putih',
  wastafel: 'keramik',
  closet_duduk: 'keramik',
  closet_jongkok: 'keramik',
  bak_mandi: 'keramik',
  shower: 'keramik',
  zona_lantai: '',
  tangga: 'putih',
  mobil: 'cat',
  motor: 'cat',
  sepeda: 'cat',
  tanaman: 'pot',
  pohon: 'daun',
  ac: 'putih',
  rak_sepatu: 'kayu',
  meja_rias: 'kayu',
  lemari_gantung: 'kayu',
  tandon: 'cat',
  jemuran: 'logam',
  meja_makan: 'kayu',
  kotak: 'kayu',
};

export const isFurnitureType = (t: unknown): t is FurnitureType => typeof t === 'string' && t in FURNITURE;

/** Nilai parameter (bawaan bila belum diisi). */
export function paramValue(type: FurnitureType, params: Record<string, number>, key: string): number {
  const v = params[key];
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  return FURNITURE[type].params.find((p) => p.key === key)?.def ?? 0;
}

/** Parameter tampil di panel? (semua syarat showIf terpenuhi) */
export function paramVisible(type: FurnitureType, params: Record<string, number>, q: ParamDef): boolean {
  if (!q.showIf) return true;
  const conds = Array.isArray(q.showIf) ? q.showIf : [q.showIf];
  return conds.every((c) => c.values.includes(Math.round(paramValue(type, params, c.key))));
}

/** Bersihkan nilai parameter sesuai definisinya (bulat untuk jumlah, batas min/max, pilihan valid). */
export function clampParam(def: ParamDef, v: number): number {
  let x = v;
  if (def.unit !== 'cm') x = Math.round(x);
  if (def.min != null) x = Math.max(def.min, x);
  if (def.max != null) x = Math.min(def.max, x);
  if (def.options && !def.options.some((o) => o.v === x)) x = def.def;
  return x;
}
