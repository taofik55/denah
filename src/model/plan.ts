import type { FenceSpec, FenceStyle, Lot, OpeningType, Plan, RoofType, RoomType } from './types';

export const SCHEMA_VERSION = 3;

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

/** Garis depan kavling miring: x = y / 7.5 (berlaku sama dalam meter maupun cm). */
export const lotFrontX = (y: number) => y / 7.5;

export function defaultLot(): Lot {
  // Lebar 768 cm (y 0..768), dalam ±1290 cm. Tembok timur belum diukur: sementara lurus.
  return {
    polygon: [
      [0, 0],
      [1290, 0],
      [1290, 768],
      [lotFrontX(768), 768],
    ],
  };
}

/** Denah kosong rumah Tanjungsari (kavling miring bawaan). */
export function emptyPlan(): Plan {
  const now = new Date().toISOString();
  return {
    schemaVersion: SCHEMA_VERSION,
    unit: 'cm',
    meta: { name: 'Rumah Tanjungsari', created: now, updated: now, notes: '' },
    settings: { defaultCeilingHeight: 320, slabThickness: 12, defaultWallThickness: 10 },
    lot: defaultLot(),
    road: null,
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
  ceilingHeight?: number;
  wallThickness?: number;
}

/** Denah kosong mode sandbox: kavling bebas atau tanpa kavling. */
export function sandboxPlan(o: SandboxOptions): Plan {
  const p = emptyPlan();
  p.meta.name = o.name;
  p.lot = o.lot ? rectLot(o.lot.width, o.lot.depth) : { polygon: [] };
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
