// "Rumah contoh": rumah fiktif dua lantai siap pakai untuk dicoba-coba (menu → Muat rumah contoh, halaman awal).
// Kavling 14 × 10 m menghadap jalan di barat. Semua koordinat = garis as tembok (cm).
//
//   Lantai 1 (x →, y ↑)                       Lantai 2
//   y=1000 ┌ Teras ┬ Kamar 1 ┬ KM/WC ┐       ┌ Balkon ┬ Kamar 2 ┬ KM/WC ┐
//    650   ├ Tamu  ┼ Keluarga┼ Dapur ┤       ├ Kamar  ┼ Santai  ┼ Kamar 3┤
//    300   └ Carport─────────┴ Cuci  ┘       └ utama  ┴─────────┴───────┘
//     0    x=300    600       900    1200
import type { FloorMaterial, FurnitureType, OpeningType, Plan, Room, RoofType, RoomType, WallKind } from './types';
import { FLOOR_MATERIALS, defaultRoof, emptyPlan, rectLot } from './plan';
import { addStorey, switchStorey } from './storeys';
import type { V } from '../geometry/vec';
import { addWallBetween, wallEnds } from '../geometry/walls';
import { roomCenterPolygon, syncRooms } from '../geometry/rooms';
import { pointInPolygon } from '../geometry/polygon';
import { placeOpeningAt } from '../geometry/openings';
import { makeFurniture } from '../geometry/furniture';
import { defaultRoad } from '../geometry/road';
import type { Furniture } from './types';
import { tr } from '../i18n/i18n';

const EXT = 15; // tembok luar
const INT = 10; // tembok dalam
const CEIL = 300;

type Seg = [V, V, number | WallKind];
interface RoomSeed {
  at: V;
  name: string;
  type: RoomType;
  roof?: RoofType;
  floor?: FloorMaterial;
  wallColor?: string;
}
type OpSeed = [V, OpeningType, { width?: number; height?: number }?];
type FurnSeed = [FurnitureType, V, Partial<Furniture>?, Record<string, number>?];

const P = (x: number, y: number): V => ({ x, y });

// ---------------------------------------------------------------- lantai 1

const G_WALLS: Seg[] = [
  // tembok luar
  [P(600, 1000), P(1200, 1000), EXT],
  [P(1200, 0), P(1200, 1000), EXT],
  [P(900, 0), P(1200, 0), EXT],
  [P(900, 0), P(900, 300), EXT],
  [P(300, 300), P(900, 300), EXT],
  [P(300, 300), P(300, 650), EXT],
  [P(300, 650), P(600, 650), EXT],
  [P(600, 650), P(600, 1000), EXT],
  // batas terbuka teras & carport
  [P(300, 650), P(300, 1000), 'separator'],
  [P(300, 1000), P(600, 1000), 'separator'],
  [P(300, 0), P(300, 300), 'separator'],
  [P(300, 0), P(900, 0), 'separator'],
  // tembok dalam
  [P(600, 300), P(600, 650), INT],
  [P(900, 300), P(900, 1000), INT],
  [P(600, 650), P(1200, 650), INT],
  [P(900, 300), P(1200, 300), INT],
];

const G_ROOMS: RoomSeed[] = [
  { at: P(600, 150), name: 'Carport', type: 'luar', roof: 'kanopi', floor: 'paving' },
  { at: P(1050, 150), name: 'Area cuci & jemur', type: 'dapur_servis', roof: 'kanopi', floor: 'keramik' },
  { at: P(450, 475), name: 'Ruang tamu', type: 'ruang_bersama', floor: 'granit' },
  { at: P(750, 475), name: 'Ruang keluarga', type: 'ruang_bersama', floor: 'granit' },
  { at: P(1050, 475), name: 'Dapur & makan', type: 'dapur_servis', floor: 'keramik' },
  { at: P(450, 825), name: 'Teras', type: 'luar', roof: 'dak', floor: 'batu_alam' },
  { at: P(750, 825), name: 'Kamar tidur 1', type: 'kamar', floor: 'vinyl', wallColor: '#dfe8ef' },
  { at: P(1050, 825), name: 'KM/WC', type: 'km_wc', floor: 'keramik' },
];

const G_OPENINGS: OpSeed[] = [
  [P(540, 650), 'pintu', { width: 90 }], // pintu utama dari teras
  [P(540, 650), 'ventilasi', { width: 90 }],
  [P(300, 475), 'jendela', { width: 150 }],
  [P(450, 300), 'jendela', { width: 100 }],
  [P(600, 475), 'bukaan', { width: 140 }],
  [P(680, 300), 'pintu'], // pintu samping ke carport
  [P(900, 400), 'bukaan', { width: 120 }],
  [P(650, 650), 'pintu'],
  [P(600, 850), 'jendela', { width: 120 }],
  [P(1050, 300), 'pintu'],
  [P(1200, 475), 'jendela', { width: 120 }],
  [P(1100, 650), 'pintu', { width: 70 }],
  [P(1200, 830), 'jendela', { width: 60, height: 60 }],
  [P(1050, 0), 'roster', { width: 120 }],
];

const G_FURNITURE: FurnSeed[] = [
  // carport & halaman
  ['mobil', P(570, 150), { rotation: 90, color: '#3a5a8c' }],
  ['motor', P(845, 150)],
  ['pohon', P(140, 820)],
  ['tanaman', P(260, 330), { width: 50, depth: 50 }],
  ['tanaman', P(330, 980)],
  // teras
  ['kursi', P(390, 760), { rotation: 180 }],
  ['kursi', P(480, 760), { rotation: 180 }],
  ['meja', P(435, 830), { name: 'Meja teras', width: 60, depth: 60, height: 45 }],
  // ruang tamu
  ['sofa', P(420, 350), { rotation: 180 }],
  ['meja', P(420, 470), { name: 'Meja kopi', width: 90, depth: 50, height: 45 }],
  ['meja_tv', P(390, 622.5)],
  // ruang keluarga: tangga spiral di sudut timur laut
  ['tangga', P(810, 560), { width: 170, depth: 170, height: CEIL + 12 }, { bentuk: 3 }],
  ['tanaman', P(630, 335)],
  // dapur & makan
  ['meja_dapur', P(1162.5, 475), { rotation: 270 }],
  ['kulkas', P(1160, 612.5)],
  ['meja_makan', P(1020, 470), { width: 140, depth: 150 }],
  // area cuci
  ['mesin_cuci', P(1162.5, 60), { rotation: 270 }],
  ['jemuran', P(1010, 160)],
  // kamar tidur 1
  ['kasur', P(780, 892.5)],
  ['lemari', P(862.5, 720), { rotation: 270 }],
  // KM/WC
  ['closet_duduk', P(960, 958.5)],
  ['wastafel', P(926, 800), { rotation: 90 }],
  ['shower', P(1147.5, 947.5)],
];

// ---------------------------------------------------------------- lantai 2

const U_WALLS: Seg[] = [
  [P(300, 300), P(1200, 300), EXT],
  [P(1200, 300), P(1200, 1000), EXT],
  [P(600, 1000), P(1200, 1000), EXT],
  [P(300, 300), P(300, 650), EXT],
  [P(300, 650), P(600, 650), EXT],
  [P(600, 650), P(600, 1000), EXT],
  // pagar balkon
  [P(300, 650), P(300, 1000), 'fence'],
  [P(300, 1000), P(600, 1000), 'fence'],
  // tembok dalam
  [P(600, 300), P(600, 650), INT],
  [P(900, 300), P(900, 1000), INT],
  [P(600, 650), P(1200, 650), INT],
];

const U_ROOMS: RoomSeed[] = [
  { at: P(450, 475), name: 'Kamar utama', type: 'kamar', floor: 'kayu', wallColor: '#ece3d3' },
  { at: P(450, 825), name: 'Balkon', type: 'luar', roof: 'terbuka', floor: 'kayu' },
  { at: P(750, 475), name: 'Ruang santai', type: 'ruang_bersama', floor: 'vinyl' },
  { at: P(750, 825), name: 'Kamar tidur 2', type: 'kamar', floor: 'vinyl', wallColor: '#e6efe2' },
  { at: P(1050, 475), name: 'Kamar tidur 3', type: 'kamar', floor: 'vinyl', wallColor: '#efe4e4' },
  { at: P(1050, 825), name: 'KM/WC atas', type: 'km_wc', floor: 'keramik' },
];

const U_OPENINGS: OpSeed[] = [
  [P(300, 475), 'jendela', { width: 150 }],
  [P(600, 600), 'pintu'],
  [P(450, 650), 'pintu_geser'], // ke balkon
  [P(750, 300), 'jendela', { width: 150 }],
  [P(650, 650), 'pintu'],
  [P(750, 1000), 'jendela', { width: 120 }],
  [P(900, 380), 'pintu'],
  [P(1200, 475), 'jendela', { width: 120 }],
  [P(1050, 300), 'jendela', { width: 100 }],
  [P(1100, 650), 'pintu', { width: 70 }],
  [P(1050, 1000), 'jendela', { width: 60, height: 60 }],
];

const U_FURNITURE: FurnSeed[] = [
  // kamar utama
  ['kasur', P(450, 407.5), { rotation: 180 }],
  ['lemari', P(565, 500), { rotation: 270 }],
  // ruang santai (lubang tangga di sudut timur laut)
  ['sofa', P(690, 350), { rotation: 180, width: 160 }],
  // kamar tidur 2
  ['kasur', P(792.5, 850), { rotation: 270, width: 120 }],
  ['lemari', P(635, 850), { rotation: 90 }],
  // kamar tidur 3
  ['kasur', P(985, 545), { width: 120 }],
  ['meja', P(1130, 332.5), { name: 'Meja belajar', rotation: 180, width: 100, depth: 50, height: 75 }],
  // KM/WC atas
  ['closet_duduk', P(1150, 958.5)],
  ['wastafel', P(926, 800), { rotation: 90 }],
  ['shower', P(960, 947.5)],
  // balkon
  ['tanaman', P(330, 970)],
  ['kursi', P(400, 900), { rotation: 270 }],
];

// ---------------------------------------------------------------- pembangun

function findWallAt(plan: Plan, p: V): string | undefined {
  return plan.walls.find((w) => {
    if (w.kind === 'separator') return false;
    const [a, b] = wallEnds(plan, w);
    const len2 = (b.x - a.x) ** 2 + (b.y - a.y) ** 2;
    const t = ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / len2;
    const d = Math.abs((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)) / Math.sqrt(len2);
    return d < 1 && t > 0 && t < 1;
  })?.id;
}

function buildFloor(plan: Plan, walls: Seg[], rooms: RoomSeed[], openings: OpSeed[], furniture: FurnSeed[]) {
  for (const [a, b, t] of walls) {
    if (typeof t === 'number') addWallBetween(plan, a, b, { kind: 'wall', thickness: t });
    else addWallBetween(plan, a, b, { kind: t, thickness: INT, ...(t === 'fence' ? { height: 110, fence: { style: 'besi', plinth: 0 } } : {}) });
  }
  syncRooms(plan);
  for (const seed of rooms) {
    const room = plan.rooms.find((r) => pointInPolygon(seed.at, roomCenterPolygon(plan, r)));
    if (!room) continue;
    const mat = seed.floor && FLOOR_MATERIALS.find((m) => m.value === seed.floor);
    const patch: Partial<Room> = {
      name: tr(seed.name),
      type: seed.type,
      roof: seed.roof ?? defaultRoof(seed.type),
      ceilingHeight: CEIL,
      floorLevel: seed.type === 'luar' && plan.activeStorey === plan.storeys[0].id ? -5 : 0,
      ...(mat ? { floor: { material: mat.value, color: mat.color, tile: mat.tile } } : {}),
      ...(seed.wallColor ? { wallColor: seed.wallColor } : {}),
    };
    Object.assign(room, patch);
  }
  for (const [p, type, size] of openings) {
    const wallId = findWallAt(plan, p);
    if (wallId) placeOpeningAt(plan, wallId, p, type, size ?? {});
  }
  for (const [type, p, patch, params] of furniture) {
    const f = makeFurniture(type, p, patch ?? {});
    if (params) Object.assign(f.params, params);
    plan.furniture.push(f);
  }
}

export function buildSamplePlan(): Plan {
  const plan = emptyPlan();
  plan.meta.name = tr('Rumah contoh');
  plan.meta.notes = tr('Rumah contoh fiktif dua lantai di kavling 14 × 10 m. Silakan diubah, dihapus, atau dipakai untuk mencoba fitur.');
  plan.settings = { defaultCeilingHeight: CEIL, slabThickness: 12, defaultWallThickness: INT, exteriorColor: '#ebe5da' };
  plan.lot = rectLot(1400, 1000);
  plan.road = { ...defaultRoad(), width: 500, slope: 2 };
  buildFloor(plan, G_WALLS, G_ROOMS, G_OPENINGS, G_FURNITURE);
  const ground = plan.activeStorey;
  const upper = addStorey(plan);
  switchStorey(plan, upper);
  buildFloor(plan, U_WALLS, U_ROOMS, U_OPENINGS, U_FURNITURE);
  switchStorey(plan, ground);
  return plan;
}
