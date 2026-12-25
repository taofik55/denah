import type { FenceSpec, FenceStyle, FloorMaterial, Lot, OpeningType, Plan, RoofType, RoomType } from './types';
import { type LandSource, applyLand } from './lands';
import { tr } from '../i18n/i18n';

export const SCHEMA_VERSION = 4;

export const ROOM_TYPES: { value: RoomType; label: string }[] = [
  { value: 'kamar', label: 'Kamar' },
  { value: 'ruang_bersama', label: 'Ruang bersama' },
  { value: 'dapur_servis', label: 'Dapur/servis' },
  { value: 'km_wc', label: 'Kamar mandi/WC' },
  { value: 'tangga', label: 'Tangga' },
  { value: 'luar', label: 'Luar/teras/carport' },
  { value: 'sumur_cahaya', label: 'Sumur cahaya' },
];

export const roomTypeLabel = (t: RoomType) => ROOM_TYPES.find((r) => r.value === t)?.label ?? t;

/** Tinggi bawaan pagar (cm) bila tinggi tembok kosong. */
export const FENCE_HEIGHT = 150;
export const DEFAULT_FENCE: FenceSpec = { style: 'besi', plinth: 60 };
export const FENCE_STYLES: { value: FenceStyle; label: string }[] = [
  { value: 'besi', label: 'Besi (jeruji)' },
  { value: 'bata_besi', label: 'Bata + besi' },
  { value: 'kayu', label: 'Kayu (bilah)' },
];

/** Bahan lantai: label, warna bawaan, ukuran ubin/papan bawaan (cm; 0 = tanpa pola ubin). */
export const FLOOR_MATERIALS: { value: FloorMaterial; label: string; color: string; tile: number }[] = [
  { value: 'keramik', label: 'Keramik', color: '#e9e4da', tile: 40 },
  { value: 'granit', label: 'Granit', color: '#d6d1c8', tile: 60 },
  { value: 'kayu', label: 'Kayu/parket', color: '#b5875a', tile: 15 },
  { value: 'vinyl', label: 'Vinyl motif kayu', color: '#c9a67c', tile: 18 },
  { value: 'beton', label: 'Acian/beton', color: '#b9b6b0', tile: 0 },
  { value: 'rumput', label: 'Rumput', color: '#6aa84f', tile: 0 },
  { value: 'koral', label: 'Batu koral/sikat', color: '#c7bfae', tile: 0 },
  { value: 'paving', label: 'Paving blok', color: '#a89f94', tile: 20 },
  { value: 'batu_alam', label: 'Batu alam', color: '#8f8a80', tile: 30 },
  { value: 'karpet', label: 'Karpet', color: '#9c7a6f', tile: 0 },
  { value: 'tanah', label: 'Tanah', color: '#8b6b4a', tile: 0 },
];
export const floorMaterialInfo = (m: FloorMaterial) => FLOOR_MATERIALS.find((x) => x.value === m) ?? FLOOR_MATERIALS[0];
export const isFloorMaterial = (v: unknown): v is FloorMaterial => FLOOR_MATERIALS.some((x) => x.value === v);
/** Warna dinding bawaan (cat putih tulang), untuk tampilan pemilih warna. */
export const DEFAULT_WALL_COLOR = '#f3f0ea';
export const isHexColor = (v: unknown): v is string => typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v);

export const ROOF_TYPES: { value: RoofType; label: string }[] = [
  { value: 'dak', label: 'Dak/plafon' },
  { value: 'terbuka', label: 'Terbuka' },
  { value: 'kanopi', label: 'Kanopi bening' },
];

/** Penutup atas bawaan menurut jenis ruangan. */
export const defaultRoof = (t: RoomType): RoofType => (t === 'luar' || t === 'sumur_cahaya' ? 'terbuka' : 'dak');
export const isRoofType = (v: unknown): v is RoofType => v === 'dak' || v === 'terbuka' || v === 'kanopi';

export interface OpeningDefaults {
  label: string;
  width: number;
  sill: number;
  head: number;
  leaves: number;
}

export const OPENING_TYPES: Record<OpeningType, OpeningDefaults> = {
  pintu: { label: 'Pintu', width: 80, sill: 0, head: 210, leaves: 1 },
  jendela: { label: 'Jendela', width: 100, sill: 90, head: 210, leaves: 2 },
  ventilasi: { label: 'Ventilasi (jalusi)', width: 60, sill: 210, head: 240, leaves: 0 },
  roster: { label: 'Roster (blok berlubang)', width: 80, sill: 150, head: 210, leaves: 0 },
  glass_block: { label: 'Glass block', width: 60, sill: 150, head: 210, leaves: 0 },
  bukaan: { label: 'Bukaan tanpa daun', width: 90, sill: 0, head: 210, leaves: 0 },
  pintu_lipat: { label: 'Pintu lipat', width: 160, sill: 0, head: 210, leaves: 4 },
  pintu_geser: { label: 'Pintu geser kaca', width: 180, sill: 0, head: 220, leaves: 2 },
  pintu_geser_biasa: { label: 'Pintu geser (daun penuh)', width: 90, sill: 0, head: 210, leaves: 1 },
  lekukan: { label: 'Lekukan (ceruk/tonjolan)', width: 11, sill: 0, head: 40, leaves: 0 },
  exhaust: { label: 'Exhaust fan', width: 25, sill: 200, head: 225, leaves: 0 },
};

export const OPENING_TYPE_LIST = Object.keys(OPENING_TYPES) as OpeningType[];

/** Garis depan kavling miring (data uji jalan): x = y / 7.5 (berlaku sama dalam meter maupun cm). */
export const lotFrontX = (y: number) => y / 7.5;

/** Kavling miring untuk tes: lebar 768 cm (y 0..768), dalam ±1290 cm, garis depan miring. */
export function sampleLot(): Lot {
  return {
    polygon: [
      [0, 0],
      [1290, 0],
      [1290, 768],
      [lotFrontX(768), 768],
    ],
  };
}

/** Kavling bawaan proyek baru: persegi panjang 10 × 15 m. */
export function defaultLot(): Lot {
  return rectLot(1000, 1500);
}

/** Denah kosong (kavling bawaan 10 × 15 m). */
export function emptyPlan(): Plan {
  const now = new Date().toISOString();
  return {
    schemaVersion: SCHEMA_VERSION,
    unit: 'cm',
    meta: { name: 'Rumah saya', created: now, updated: now, notes: '' },
    settings: { defaultCeilingHeight: 320, slabThickness: 12, defaultWallThickness: 10 },
    lot: defaultLot(),
    road: null,
    storeys: [{ id: 'lt1', name: tr('Lantai 1'), elevation: 0 }],
    activeStorey: 'lt1',
    nodes: [],
    walls: [],
    rooms: [],
    openings: [],
    furniture: [],
  };
}

/** Kavling persegi panjang lebar (x, cm) × dalam (y, cm) dari titik (0, 0). */
export function rectLot(width: number, depth: number): Lot {
  return {
    polygon: [
      [0, 0],
      [width, 0],
      [width, depth],
      [0, depth],
    ],
  };
}

export interface SandboxOptions {
  name: string;
  /** Ukuran kavling (cm). null = tanpa kavling. */
  lot: { width: number; depth: number } | null;
  /** Tanah tersimpan / tanah proyek lain: menggantikan lot persegi (kavling + jalan disalin). */
  land?: LandSource | null;
  ceilingHeight?: number;
  wallThickness?: number;
}

/** Denah kosong mode sandbox: kavling bebas atau tanpa kavling. */
export function sandboxPlan(o: SandboxOptions): Plan {
  const p = emptyPlan();
  p.meta.name = o.name;
  p.lot = o.lot ? rectLot(o.lot.width, o.lot.depth) : { polygon: [] };
  if (o.land) applyLand(p, o.land);
  if (o.ceilingHeight && o.ceilingHeight > 0) p.settings.defaultCeilingHeight = o.ceilingHeight;
  if (o.wallThickness && o.wallThickness > 0) p.settings.defaultWallThickness = o.wallThickness;
  return p;
}

/** Format panjang cm untuk tampilan: 285 → "285", 285.46 → "285,5". */
export function fmtCm(v: number): string {
  const r = Math.round(v * 10) / 10;
  return String(r === 0 ? 0 : r).replace('.', ',');
}

/** Luas dari cm² ke teks m² dengan 2 desimal (pembulatan aman): 76950 → "7,70". */
export function fmtArea(cm2: number): string {
  const m2 = Math.round(cm2 / 100 + 1e-7) / 100;
  return m2.toFixed(2).replace('.', ',');
}
