// Model data internal. SEMUA panjang dalam cm.
// Sistem koordinat: x = barat→timur (depan→belakang rumah), y = selatan→utara, z = tinggi (0 = lantai dalam lantai 1).

export type Id = string;
export type Pt = [number, number];

export interface PlanNode {
  id: Id;
  x: number;
  y: number;
}

/**
 * 'wall' = tembok bata, 'separator' = garis pemisah ruang (tanpa tembok, tebal 0, tidak dibangun di 3D),
 * 'fence' = pagar (tetap membatasi ruangan; tinggi bawaan 150 cm; gaya di Wall.fence).
 */
export type WallKind = 'wall' | 'separator' | 'fence';

export type FenceStyle = 'besi' | 'bata_besi' | 'kayu';

export interface FenceSpec {
  style: FenceStyle;
  /** Tinggi tembok bawah (cm) untuk gaya 'bata_besi'. */
  plinth: number;
}

export interface Wall {
  id: Id;
  nodeA: Id;
  nodeB: Id;
  /** Tebal tembok (cm), termasuk plester. */
  thickness: number;
  /** Tinggi tembok (cm) dari dasar tembok. null = otomatis mengikuti tinggi plafon ruangan di sebelahnya. */
  height: number | null;
  kind: WallKind;
  /** Hanya untuk kind 'fence'. */
  fence?: FenceSpec;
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
  /** false = sisi segaris yang bersambung (mis. terpotong sambungan T) diukur sebagai satu sisi. */
  splitSides: boolean;
  /** Lantai (kosong = warna bawaan jenis ruangan). */
  floor?: FloorFinish;
  /** Cat dinding sisi dalam ruangan (#rrggbb; kosong = putih tulang bawaan). */
  wallColor?: string;
  measured: boolean;
  /** Diagonal hasil ukur (cm): [barat daya→timur laut, tenggara→barat laut]. */
  measuredDiagonals: [number | null, number | null] | null;
  notes: string;
}

export type OpeningType =
  | 'pintu'
  | 'jendela'
  | 'ventilasi'
  | 'roster'
  | 'glass_block'
  | 'bukaan'
  | 'pintu_lipat'
  | 'pintu_geser'
  | 'pintu_geser_biasa'
  | 'lekukan'
  | 'exhaust';

/** Ventilasi atas (bovenlicht) yang menyatu dengan kusen pintu. */
export interface Transom {
  /** Tinggi ventilasi (cm), diukur dari ambang atas ke bawah. */
  height: number;
  kind: 'jalusi' | 'kaca';
}

/** Lekukan di muka tembok: ceruk masuk ke tembok atau tonjolan keluar. Muka = swing.side. */
export interface Recess {
  /** Kedalaman (cm) dari muka plester. */
  depth: number;
  mode: 'masuk' | 'menonjol';
}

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
  /** Hanya untuk type 'lekukan'. */
  recess?: Recess;
  /** Pintu (pintu, pintu_lipat, pintu_geser): ventilasi atas di dalam kusen yang sama. */
  transom?: Transom;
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
  | 'tangga'
  | 'mobil'
  | 'motor'
  | 'sepeda'
  | 'tanaman'
  | 'pohon'
  | 'ac'
  | 'rak_sepatu'
  | 'meja_rias'
  | 'lemari_gantung'
  | 'tandon'
  | 'jemuran'
  | 'meja_makan'
  | 'kotak';

/** Bahan lantai ruangan. */
export type FloorMaterial =
  | 'keramik'
  | 'granit'
  | 'kayu'
  | 'vinyl'
  | 'beton'
  | 'rumput'
  | 'koral'
  | 'paving'
  | 'batu_alam'
  | 'karpet'
  | 'tanah';

/** Penutup lantai ruangan: bahan, warna (#rrggbb), ukuran ubin/papan (cm). */
export interface FloorFinish {
  material: FloorMaterial;
  color: string;
  tile: number;
}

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
  /** Warna bagian utama (#rrggbb), mis. cat mobil, kain sofa; kosong = warna bawaan. */
  color?: string;
  notes: string;
}

export interface Lot {
  /** Kosong = tanpa batas kavling (mode sandbox). */
  polygon: Pt[];
  /** Bila diisi: kavling otomatis = garis luar bangunan + margin (cm), diperbarui tiap denah berubah. */
  follow?: { margin: number } | null;
}

export interface Settings {
  defaultCeilingHeight: number;
  slabThickness: number;
  defaultWallThickness: number;
  /** Cat dinding luar (#rrggbb; kosong = bawaan). */
  exteriorColor?: string;
}

export interface Meta {
  name: string;
  created: string;
  updated: string;
  notes: string;
}

export type Compass = 'utara' | 'selatan' | 'timur' | 'barat';

/** Jalan di depan kavling (simulasi lingkungan), menurun sepanjang jalan. */
export interface Road {
  /** Sisi kavling tempat jalan berada (jalan sejajar sisi kavling yang paling menghadap arah ini). */
  side: Compass;
  /** Lebar perkerasan jalan (cm). */
  width: number;
  /** Jarak batas kavling ke tepi aspal: bahu/selokan (cm). */
  gap: number;
  /** Kemiringan memanjang (derajat), selalu ≥ 0. */
  slope: number;
  /** Arah jalan menurun (harus tegak lurus sisi: barat/timur → utara/selatan, dan sebaliknya). */
  downTo: Compass;
  /** Tinggi permukaan jalan di depan titik tengah sisi kavling, relatif lantai dalam 0 (cm). */
  level: number;
}

/** Isi satu lantai bangunan. */
export interface StoreyData {
  nodes: PlanNode[];
  walls: Wall[];
  rooms: Room[];
  openings: Opening[];
  furniture: Furniture[];
}

/**
 * Lantai bangunan. Isi lantai yang AKTIF ada di Plan.nodes/walls/rooms/openings/furniture (dipakai semua alat);
 * lantai lain menyimpan isinya di `data`.
 */
export interface Storey {
  id: Id;
  name: string;
  /** Ketinggian lantai ini (cm) relatif lantai 1 (0). */
  elevation: number;
  data?: StoreyData;
}

export interface Plan {
  schemaVersion: number;
  unit: 'cm';
  meta: Meta;
  settings: Settings;
  lot: Lot;
  /** Jalan di depan kavling; null = tidak ditampilkan. */
  road: Road | null;
  /** Lantai bangunan, urut dari bawah (index 0 = lantai 1). */
  storeys: Storey[];
  /** id lantai yang sedang aktif (isinya di field nodes/walls/… di bawah). */
  activeStorey: Id;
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
