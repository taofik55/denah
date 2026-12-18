// "Denah lama (perkiraan)": data awal dari dokumen, untuk diganti hasil ukur.
// Ukuran tabel = sisi dalam ruangan (meter). Tembok 10 cm → garis as = sisi dalam ± 5 cm.
import type { Plan, Room, RoomType } from './types';
import { defaultRoof, emptyPlan, lotFrontX } from './plan';
import type { V } from '../geometry/vec';
import { addWall, createNode, findNodeNear, weld } from '../geometry/walls';
import { roomCenterPolygon, syncRooms } from '../geometry/rooms';
import { pointInPolygon } from '../geometry/polygon';
import { placeOpeningAt } from '../geometry/openings';

const L = (y: number): V => ({ x: lotFrontX(y), y });

interface Seg {
  a: V;
  b: V;
  kind?: 'wall' | 'separator';
  height?: number;
  notes?: string;
}

// Garis as tembok (cm).
const SEGMENTS: Seg[] = [
  // Tembok luar
  { a: L(5), b: { x: 1284, y: 5 } }, // selatan (batas kavling)
  { a: L(763), b: { x: 1284, y: 763 } }, // utara (batas kavling)
  { a: { x: 1284, y: 5 }, b: { x: 1284, y: 763 } }, // timur (kemiringan belum diukur)
  { a: L(5), b: L(309), height: 100, notes: 'Benteng batu kali + roster putih di atasnya (tinggi perkiraan).' },
  { a: L(309), b: L(763), kind: 'separator', notes: 'Muka carport terbuka.' },
  // Dalam
  { a: L(309), b: { x: 155, y: 309 }, kind: 'separator', notes: 'Batas teras–carport (terbuka).' },
  { a: { x: 155, y: 309 }, b: { x: 457, y: 309 } },
  { a: { x: 155, y: 5 }, b: { x: 155, y: 309 } },
  { a: { x: 457, y: 5 }, b: { x: 457, y: 388 } },
  { a: { x: 457, y: 388 }, b: { x: 457, y: 763 }, kind: 'separator', notes: 'Batas carport–patio (terbuka).' },
  { a: { x: 457, y: 388 }, b: { x: 1284, y: 388 } },
  { a: { x: 974, y: 5 }, b: { x: 974, y: 388 } },
  { a: { x: 555, y: 388 }, b: { x: 555, y: 763 } },
  { a: { x: 812, y: 388 }, b: { x: 812, y: 763 } },
  { a: { x: 1122, y: 388 }, b: { x: 1122, y: 763 } },
  { a: { x: 812, y: 661 }, b: { x: 1122, y: 661 } },
  { a: { x: 1122, y: 575 }, b: { x: 1284, y: 575 } },
];

interface RoomSeed {
  at: V;
  name: string;
  type: RoomType;
  notes?: string;
}

const ROOMS: RoomSeed[] = [
  { at: { x: 80, y: 150 }, name: 'Teras depan', type: 'luar', notes: 'Ada roster putih di atas benteng batu kali, tanpa pintu pagar.' },
  {
    at: { x: 306, y: 157 },
    name: 'Room 2 (kamar depan)',
    type: 'kamar',
    notes:
      'Sudah diukur meteran: 285 (U/S) × 270 (B/T) — belum dimasukkan, posisi di sini masih perkiraan. Ada penopang permanen di tembok selatan, tebal ±10 cm di atas dan ±12 cm di bawah.',
  },
  { at: { x: 250, y: 530 }, name: 'Carport', type: 'luar' },
  { at: { x: 505, y: 575 }, name: 'Patio (samping carport)', type: 'luar' },
  {
    at: { x: 715, y: 196 },
    name: 'Ruang tengah',
    type: 'ruang_bersama',
    notes: 'Tangga lurus di sepanjang tembok selatan, 18 anak tangga, injakan ±28 cm.',
  },
  { at: { x: 1129, y: 196 }, name: 'Room 7 (kamar utama)', type: 'kamar', notes: 'Glass block di tembok belakang.' },
  { at: { x: 683, y: 575 }, name: 'Room 4', type: 'kamar' },
  { at: { x: 967, y: 524 }, name: 'Dapur', type: 'dapur_servis' },
  { at: { x: 967, y: 712 }, name: 'Room 9 (sumur cahaya, jemuran)', type: 'sumur_cahaya', notes: 'Terbuka ke atas, kanopi bening.' },
  { at: { x: 1203, y: 481 }, name: 'KM/WC selatan', type: 'km_wc' },
  { at: { x: 1203, y: 669 }, name: 'KM/WC utara', type: 'km_wc', notes: 'Toren di atasnya.' },
];

export function buildSamplePlan(): Plan {
  const plan = emptyPlan();
  plan.meta.notes =
    'Denah lama (perkiraan) dari catatan awal. Tinggi lantai ke bawah dak ±320 cm, dak ±12 cm. Keramik lantai 40×40 cm (berguna untuk cek ukuran).';
  for (const s of SEGMENTS) {
    const na = findNodeNear(plan, s.a, 1) ?? createNode(plan, s.a);
    const nb = findNodeNear(plan, s.b, 1) ?? createNode(plan, s.b);
    addWall(plan, na.id, nb.id, { kind: s.kind ?? 'wall', thickness: 10, height: s.height ?? null, notes: s.notes ?? '' });
  }
  weld(plan, 1);
  syncRooms(plan);
  for (const seed of ROOMS) {
    const room = plan.rooms.find((r) => pointInPolygon(seed.at, roomCenterPolygon(plan, r)));
    if (!room) continue;
    const patch: Partial<Room> = { name: seed.name, type: seed.type, roof: defaultRoof(seed.type), notes: seed.notes ?? '', ceilingHeight: 320, floorLevel: 0 };
    Object.assign(room, patch);
  }
  // Glass block di tembok belakang (timur) Room 7.
  const back = plan.walls.find((w) => {
    const a = plan.nodes.find((n) => n.id === w.nodeA)!;
    const b = plan.nodes.find((n) => n.id === w.nodeB)!;
    return a.x === 1284 && b.x === 1284 && Math.min(a.y, b.y) < 200 && Math.max(a.y, b.y) > 200;
  });
  if (back) {
    const r = placeOpeningAt(plan, back.id, { x: 1280, y: 196 }, 'glass_block');
    if (r.op) r.op.notes = 'Glass block (ukuran perkiraan).';
  }
  return plan;
}
