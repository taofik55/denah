import { describe, expect, it } from 'vitest';
import { emptyPlan } from '../src/model/plan';
import { addRoomFromInnerPolygon } from '../src/geometry/edit';
import { activeIndex, addStorey, deleteStorey, storeyPlan, storeyTop, switchStorey } from '../src/model/storeys';
import { exportJSON, exportPlan, importJSON, migrate } from '../src/model/serialize';
import { buildingOutline } from '../src/geometry/outline';
import { polygonArea } from '../src/geometry/polygon';
import { makeFurniture } from '../src/geometry/furniture';

const sq = (x0: number, y0: number, x1: number, y1: number) => [
  { x: x0, y: y0 },
  { x: x1, y: y0 },
  { x: x1, y: y1 },
  { x: x0, y: y1 },
];

function twoStoreys() {
  const plan = emptyPlan();
  plan.lot = { polygon: [] };
  addRoomFromInnerPolygon(plan, sq(0, 0, 600, 400), 10, { name: 'Ruang bawah' });
  const id2 = addStorey(plan, { copyWalls: true });
  return { plan, id2 };
}

describe('lantai bertingkat', () => {
  it('tambah lantai: ketinggian = plafon + dak, tembok tersalin (id baru), lantai aktif tidak berubah', () => {
    const { plan, id2 } = twoStoreys();
    expect(plan.storeys).toHaveLength(2);
    expect(plan.storeys[1].elevation).toBe(storeyTop(plan, 0));
    expect(plan.storeys[1].elevation).toBe(320 + 12);
    expect(activeIndex(plan)).toBe(0);
    const s2 = storeyPlan(plan, 1);
    expect(s2.walls).toHaveLength(plan.walls.length);
    expect(s2.walls[0].id).not.toBe(plan.walls[0].id);
    expect(s2.rooms).toHaveLength(0); // ruangan terdeteksi saat lantai diaktifkan/diubah
    switchStorey(plan, id2);
    expect(plan.activeStorey).toBe(id2);
    expect(plan.storeys[0].data!.rooms[0].name).toBe('Ruang bawah');
  });

  it('ganti lantai bolak-balik tanpa kehilangan isi', () => {
    const { plan, id2 } = twoStoreys();
    switchStorey(plan, id2);
    plan.furniture.push(makeFurniture('kasur', { x: 100, y: 100 }));
    switchStorey(plan, plan.storeys[0].id);
    expect(plan.furniture).toHaveLength(0);
    expect(plan.rooms[0].name).toBe('Ruang bawah');
    switchStorey(plan, id2);
    expect(plan.furniture).toHaveLength(1);
  });

  it('ekspor: lantai 1 di atas, lantai 2 di storeys[1]; impor kembali utuh dengan lantai aktif yang sama', () => {
    const { plan, id2 } = twoStoreys();
    switchStorey(plan, id2);
    plan.furniture.push(makeFurniture('kasur', { x: 100, y: 100 }));
    const ex = exportPlan(plan) as { rooms: { name: string }[]; storeys: { elevation: number; walls?: unknown[]; furniture?: unknown[] }[]; activeStorey: string };
    expect(ex.rooms[0].name).toBe('Ruang bawah');
    expect(ex.storeys[1].elevation).toBeCloseTo(3.32);
    expect(ex.storeys[1].walls!.length).toBeGreaterThan(0);
    expect(ex.storeys[1].furniture).toHaveLength(1);
    expect(ex.activeStorey).toBe(id2);
    const back = importJSON(exportJSON(plan));
    expect(back.activeStorey).toBe(id2);
    expect(back.furniture).toHaveLength(1);
    expect(back.rooms).toHaveLength(1); // ruangan lantai 2 terdeteksi dari tembok salinan
    expect(storeyPlan(back, 0).rooms[0].name).toBe('Ruang bawah');
    expect(back.storeys[1].elevation).toBeCloseTo(332);
    // simpanan internal (cm, lantai aktif di atas) juga terbaca
    const again = migrate(JSON.parse(JSON.stringify(back)));
    expect(again.activeStorey).toBe(id2);
    expect(again.furniture).toHaveLength(1);
  });

  it('data lama (v3) jadi satu lantai; hapus lantai; kavling ikut tapak lantai 1', () => {
    const old = migrate({ schemaVersion: 3, unit: 'cm', nodes: [], walls: [], rooms: [] });
    expect(old.storeys).toEqual([{ id: 'lt1', name: 'Lantai 1', elevation: 0 }]);
    const { plan, id2 } = twoStoreys();
    switchStorey(plan, id2);
    const o = buildingOutline(plan)!;
    expect(polygonArea(o)).toBeCloseTo(620 * 420);
    expect(deleteStorey(plan, id2)).toBeNull();
    expect(plan.storeys).toHaveLength(1);
    expect(plan.rooms[0].name).toBe('Ruang bawah');
    expect(deleteStorey(plan, plan.storeys[0].id)).toMatch(/Minimal/);
  });
});
