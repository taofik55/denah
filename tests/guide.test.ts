import { describe, expect, it } from 'vitest';
import { emptyPlan } from '../src/model/plan';
import { syncRooms, roomInnerPolygon } from '../src/geometry/rooms';
import { polygonArea } from '../src/geometry/polygon';
import { addQuickRoom, quickRoomOrigin } from '../src/ui/guide';
import { addStorey, copyWallsFromBelow, switchStorey } from '../src/model/storeys';
import type { Room } from '../src/model/types';

const spec = (side: 'east' | 'west' | 'north' | 'south' | 'origin', width = 300, depth = 400) => ({ name: 'R', type: 'kamar' as const, width, depth, thickness: 10, side });

describe('ruangan dari ukuran', () => {
  it('denah kosong: mulai dari titik nol, ukuran dalam tepat', () => {
    const plan = emptyPlan();
    const r = addQuickRoom(plan, spec('origin')) as Room;
    expect(typeof r).toBe('object');
    syncRooms(plan);
    expect(plan.rooms).toHaveLength(1);
    expect(Math.abs(polygonArea(roomInnerPolygon(plan, plan.rooms[0])))).toBeCloseTo(300 * 400, 0);
    expect(Math.min(...plan.nodes.map((n) => n.x))).toBeCloseTo(0);
  });

  it.each(['east', 'west', 'north', 'south'] as const)('tempel di %s berbagi tembok', (side) => {
    const plan = emptyPlan();
    addQuickRoom(plan, spec('origin'));
    const walls = plan.walls.length;
    const r = addQuickRoom(plan, { ...spec(side, 250, 350), name: 'Baru' });
    expect(typeof r).toBe('object');
    syncRooms(plan);
    expect(plan.rooms).toHaveLength(2);
    // Tembok bersama tidak digandakan: 4 tembok lama + 3 baru (tembok bersama bisa terpotong sambungan T).
    expect(plan.walls.length).toBeLessThanOrEqual(walls + 4);
    const room = plan.rooms.find((x) => x.name === 'Baru')!;
    expect(Math.abs(polygonArea(roomInnerPolygon(plan, room)))).toBeCloseTo(250 * 350, 0);
  });

  it('menolak ukuran terlalu kecil', () => {
    expect(addQuickRoom(emptyPlan(), spec('origin', 10, 400))).toMatch(/minimal/);
  });

  it('lantai atas kosong sejajar sudut lantai bawah; salin tembok bawah', () => {
    const plan = emptyPlan();
    addQuickRoom(plan, spec('origin'));
    switchStorey(plan, addStorey(plan));
    expect(quickRoomOrigin(plan, spec('east'))).toEqual({ x: 5, y: 5 });
    expect(copyWallsFromBelow(plan)).toBe(true);
    syncRooms(plan);
    expect(plan.walls).toHaveLength(4);
    expect(plan.rooms).toHaveLength(1);
  });
});
