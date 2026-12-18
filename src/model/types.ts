// Model data internal. SEMUA panjang dalam cm.
// Sistem koordinat: x = barat→timur (depan→belakang rumah), y = selatan→utara, z = tinggi (0 = lantai dalam lantai 1).

export type Id = string;
export type Pt = [number, number];

export interface PlanNode {
  id: Id;
  x: number;
  y: number;
}

/** 'wall' = tembok bata, 'separator' = garis pemisah ruang (tanpa tembok, tebal 0, tidak dibangun di 3D). */
export type WallKind = 'wall' | 'separator';

export interface Wall {
  id: Id;
  nodeA: Id;
  nodeB: Id;
  /** Tebal tembok (cm), termasuk plester. */
  thickness: number;
  /** Tinggi tembok (cm) dari dasar tembok. null = otomatis mengikuti tinggi plafon ruangan di sebelahnya. */
  height: number | null;
  kind: WallKind;
  notes: string;
}

export type RoomType =
  | 'kamar'
  | 'ruang_bersama'
  | 'dapur_servis'
  | 'km_wc'
  | 'tangga'
  | 'luar'
  | 'sumur_cahaya';

export interface Room {
  id: Id;
  name: string;
  type: RoomType;
  /** Siklus node (berlawanan jarum jam) pada garis as tembok. Poligon dihitung dari sini. */
  nodeIds: Id[];
  /** Level lantai (cm) relatif terhadap lantai dalam (0). */
  floorLevel: number;
  /** Tinggi lantai ke plafon/bawah dak (cm). */
  ceilingHeight: number;
  /** Penutup atas. Kanopi dipasang setinggi ceilingHeight. */
  roof: RoofType;
  measured: boolean;
  /** Diagonal hasil ukur (cm): [barat daya→timur laut, tenggara→barat laut]. */
  measuredDiagonals: [number | null, number | null] | null;
  notes: string;
}

export type OpeningType = 'pintu' | 'jendela' | 'ventilasi' | 'glass_block' | 'bukaan' | 'pintu_lipat' | 'pintu_geser';

/** Penutup atas ruangan: dak/plafon biasa, terbuka ke langit, atau kanopi bening (polikarbonat/kaca). */
export type RoofType = 'dak' | 'terbuka' | 'kanopi';

export interface Swing {
  /** Sisi tembok tempat daun membuka, relatif terhadap arah nodeA→nodeB. */
  side: 'left' | 'right';
  /** Engsel berada di sisi bukaan yang dekat ujung A atau ujung B tembok. */
  hinge: 'A' | 'B';
}

export interface Opening {
  id: Id;
  wallId: Id;
  type: OpeningType;
  /** Ujung acuan jarak. */
  offsetFrom: 'A' | 'B';
  /** Jarak (cm) dari sudut plester di ujung acuan sampai tepi bukaan terdekat. */
  offset: number;
  width: number;
  /** Ambang bawah (cm dari lantai/dasar tembok). */
  sill: number;
  /** Ambang atas (cm dari lantai/dasar tembok). */
  head: number;
  leaves: number;
  swing: Swing;
  notes: string;
}

export type FurnitureType =
  | 'kasur'
  | 'sofa'
  | 'sofa_l'
  | 'kursi'
  | 'meja'
  | 'meja_tv'
  | 'rak'
  | 'drawer'
  | 'lemari'
  | 'meja_dapur'
  | 'kulkas'
  | 'mesin_cuci'
  | 'wastafel'
  | 'closet_duduk'
  | 'closet_jongkok'
  | 'bak_mandi'
  | 'shower'
  | 'zona_lantai'
  | 'kotak';

/**
 * Perabot. Bingkai lokal: x = lebar, y = dalam (sisi belakang di +y, menempel tembok), z = tinggi.
 * Rotasi berlawanan jarum jam (derajat). Rotasi 0 = bagian depan menghadap selatan.
 */
export interface Furniture {
  id: Id;
  type: FurnitureType;
  name: string;
  /** Titik tengah tapak (cm). */
  x: number;
  y: number;
  rotation: number;
  width: number;
  depth: number;
  height: number;
  /** Tinggi dasar perabot dari lantai ruangan (cm), mis. lemari gantung. */
  elevation: number;
  /** Cermin kiri-kanan (mis. sisi L sofa, engsel pintu kulkas). */
  mirror: boolean;
  /** Parameter khusus per jenis (lihat katalog). */
  params: Record<string, number>;
  notes: string;
}

export interface Lot {
  /** Kosong = tanpa batas kavling (mode sandbox). */
  polygon: Pt[];
}

export interface Settings {
  defaultCeilingHeight: number;
  slabThickness: number;
  defaultWallThickness: number;
}

export interface Meta {
  name: string;
  created: string;
  updated: string;
  notes: string;
}

export interface Plan {
  schemaVersion: number;
  unit: 'cm';
  meta: Meta;
  settings: Settings;
  lot: Lot;
  nodes: PlanNode[];
  walls: Wall[];
  rooms: Room[];
  openings: Opening[];
  furniture: Furniture[];
}

export type Selection =
  | { kind: 'wall'; id: Id }
  | { kind: 'node'; id: Id }
  | { kind: 'room'; id: Id }
  | { kind: 'opening'; id: Id }
  | { kind: 'furniture'; id: Id }
  | null;
