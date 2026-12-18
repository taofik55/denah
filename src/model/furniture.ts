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
  /** 'cm' = panjang (dikonversi ke meter saat ekspor), 'n' = jumlah, 'opt' = pilihan. */
  unit: 'cm' | 'n' | 'opt';
  min?: number;
  max?: number;
  options?: ParamOption[];
}

export interface FurniturePreset {
  label: string;
  w: number;
  d: number;
  h?: number;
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

export const FURNITURE_GROUPS = ['Kamar tidur', 'Ruang tamu & makan', 'Penyimpanan', 'Dapur & cuci', 'Kamar mandi', 'Lantai & taman', 'Tangga', 'Lainnya'];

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
        ],
      },
      { key: 'lebarTangga', label: 'Lebar jalur tangga (L/U)', def: 90, unit: 'cm', min: 30 },
      { key: 'bordes', label: 'Anak tangga sebelum bordes (0 = otomatis)', def: 0, unit: 'n', min: 0, max: 40 },
      {
        key: 'massif',
        label: 'Badan',
        def: 1,
        unit: 'opt',
        options: [
          { v: 1, label: 'Massif (beton di bawah)' },
          { v: 2, label: 'Melayang beton (kantilever, tertanam di dinding)' },
          { v: 0, label: 'Melayang (rangka besi)' },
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
    ],
    presets: [
      { label: '240×340', w: 240, d: 340 },
      { label: '200×300 (sempit)', w: 200, d: 300 },
      { label: '100×450 (lurus)', w: 100, d: 450 },
      { label: '200×300 (U)', w: 200, d: 300 },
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

export const isFurnitureType = (t: unknown): t is FurnitureType => typeof t === 'string' && t in FURNITURE;

/** Nilai parameter (bawaan bila belum diisi). */
export function paramValue(type: FurnitureType, params: Record<string, number>, key: string): number {
  const v = params[key];
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  return FURNITURE[type].params.find((p) => p.key === key)?.def ?? 0;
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
