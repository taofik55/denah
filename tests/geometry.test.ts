import { describe, expect, it } from 'vitest';
import { emptyPlan, fmtArea, fmtCm } from '../src/model/plan';
import type { Plan } from '../src/model/types';
import { addWall, createNode, deleteNode, getNode, splitWallAtPoint, wallLength, weld } from '../src/geometry/walls';
import { detectFaces, roomInnerPolygon, roomNetArea, syncRooms, innerEdgeLength } from '../src/geometry/rooms';
import { addRoomFromInnerPolygon, setWallLength } from '../src/geometry/edit';
import { closureError, distributeClosure, quadDiagonals, suggestQuadAngles, walkPoints } from '../src/geometry/walk';
import { addOpening, makeOpening, placeOpeningAt, validateOpening, wallLayout } from '../src/geometry/openings';
import { dist } from '../src/geometry/vec';

/** Persegi panjang dari garis as (x0,y0)-(x1,y1), tembok tebal t. */
function rect(plan: Plan, x0: number, y0: number, x1: number, y1: number, t = 10) {
  const pts = [
    { x: x0, y: y0 },
    { x: x1, y: y0 },
    { x: x1, y: y1 },
    { x: x0, y: y1 },
  ];
  const ns = pts.map((p) => createNode(plan, p));
  const ws = ns.map((n, i) => addWall(plan, n.id, ns[(i + 1) % 4].id, { thickness: t }));
  return { ns, ws };
}

describe('ruangan 285 × 270', () => {
  it('luas bersih 7,70 m² dan diagonal 392,6 cm', () => {
    const plan = emptyPlan();
    const inner = [
      { x: 0, y: 0 },
      { x: 270, y: 0 },
      { x: 270, y: 285 },
      { x: 0, y: 285 },
    ];
    const room = addRoomFromInnerPolygon(plan, inner, 10)!;
    expect(room).toBeTruthy();
    expect(plan.rooms).toHaveLength(1);
    const area = roomNetArea(plan, room);
    expect(area).toBeCloseTo(76950, 3);
    expect(fmtArea(area)).toBe('7,70');
    const poly = roomInnerPolygon(plan, room);
    const diag = dist(poly[0], poly[2]);
    expect(fmtCm(diag)).toBe('392,6');
    expect(diag).toBeCloseTo(392.59, 2);
  });
});

describe('mode jalan keliling', () => {
  it('4 tembok belok kanan 90° menutup dengan selisih 0', () => {
    const pts = walkPoints({ x: 0, y: 0 }, 90, [
      { length: 285, turn: 90 },
      { length: 270, turn: 90 },
      { length: 285, turn: 90 },
      { length: 270, turn: 90 },
    ]);
    expect(closureError(pts)).toBeCloseTo(0, 9);
    const d = quadDiagonals(pts)!;
    expect(d[0]).toBeCloseTo(392.59, 2);
    expect(d[1]).toBeCloseTo(392.59, 2);
  });

  it('selisih penutupan terdeteksi dan bisa dibagi rata', () => {
    const pts = walkPoints({ x: 0, y: 0 }, 90, [
      { length: 285, turn: 90 },
      { length: 270, turn: 90 },
      { length: 288, turn: 90 },
      { length: 270, turn: 90 },
    ]);
    expect(closureError(pts)).toBeCloseTo(3, 6);
    const closed = distributeClosure(pts);
    expect(closed).toHaveLength(4);
    expect(closed[0]).toEqual({ x: 0, y: 0 });
  });

  it('diagonal ukur menyarankan sudut tidak siku', () => {
    // Jajaran genjang: sudut 88° di titik 2.
    const a = 300;
    const b = 200;
    const theta = (88 * Math.PI) / 180;
    const d13 = Math.sqrt(a * a + b * b - 2 * a * b * Math.cos(theta));
    const ang = suggestQuadAngles([a, b, a, b], d13, null);
    expect(ang[1]).toBeCloseTo(88, 6);
    expect(ang[3]).toBeCloseTo(88, 6);
  });
});

describe('ubah panjang tembok dengan anchor', () => {
  it('menggeser node yang benar dan tembok tersambung ikut menyesuaikan', () => {
    const plan = emptyPlan();
    const { ns, ws } = rect(plan, 0, 0, 300, 200);
    // ws[0] = selatan (0,0)→(300,0). Anchor di ujung barat (ns[0]).
    setWallLength(plan, ws[0].id, 400, ns[0].id, null);
    expect(getNode(plan, ns[0].id)).toMatchObject({ x: 0, y: 0 });
    expect(getNode(plan, ns[1].id)).toMatchObject({ x: 400, y: 0 });
    expect(getNode(plan, ns[2].id)).toMatchObject({ x: 400, y: 200 }); // tembok timur ikut bergeser sejajar
    expect(getNode(plan, ns[3].id)).toMatchObject({ x: 0, y: 200 });
    expect(wallLength(plan, ws[2])).toBeCloseTo(400, 6); // tembok utara ikut memanjang
    expect(wallLength(plan, ws[1])).toBeCloseTo(200, 6); // tembok timur tetap tegak lurus

    // Anchor di ujung timur: ujung barat yang bergerak.
    setWallLength(plan, ws[0].id, 350, ns[1].id, null);
    expect(getNode(plan, ns[1].id)).toMatchObject({ x: 400, y: 0 });
    expect(getNode(plan, ns[0].id)).toMatchObject({ x: 50, y: 0 });
    expect(getNode(plan, ns[3].id)).toMatchObject({ x: 50, y: 200 });
  });

  it('mengubah panjang sisi dalam ruangan (plester ke plester)', () => {
    const plan = emptyPlan();
    const room = addRoomFromInnerPolygon(
      plan,
      [
        { x: 0, y: 0 },
        { x: 270, y: 0 },
        { x: 270, y: 285 },
        { x: 0, y: 285 },
      ],
      10,
    )!;
    const south = plan.walls.find((w) => {
      const a = getNode(plan, w.nodeA)!;
      const b = getNode(plan, w.nodeB)!;
      return a.y === -5 && b.y === -5;
    })!;
    const west = getNode(plan, south.nodeA)!.x < getNode(plan, south.nodeB)!.x ? south.nodeA : south.nodeB;
    setWallLength(plan, south.id, 300, west, room.id);
    expect(innerEdgeLength(plan, south.id, room.id)).toBeCloseTo(300, 2);
    expect(roomNetArea(plan, plan.rooms[0])).toBeCloseTo(300 * 285, 0);
  });
});

describe('deteksi ruangan', () => {
  it('dua persegi panjang berbagi satu tembok → 2 ruangan', () => {
    const plan = emptyPlan();
    const n = [
      [0, 0],
      [300, 0],
      [600, 0],
      [600, 200],
      [300, 200],
      [0, 200],
    ].map(([x, y]) => createNode(plan, { x, y }));
    const pairs = [
      [0, 1],
      [1, 2],
      [2, 3],
      [3, 4],
      [4, 5],
      [5, 0],
      [1, 4],
    ];
    for (const [a, b] of pairs) addWall(plan, n[a].id, n[b].id);
    expect(detectFaces(plan)).toHaveLength(2);
    syncRooms(plan);
    expect(plan.rooms).toHaveLength(2);
  });

  it('ruangan bersebelahan dari jalan keliling menyatu di tembok bersama', () => {
    const plan = emptyPlan();
    addRoomFromInnerPolygon(
      plan,
      [
        { x: 0, y: 0 },
        { x: 300, y: 0 },
        { x: 300, y: 200 },
        { x: 0, y: 200 },
      ],
      10,
      { name: 'A' },
    );
    // Ruangan kedua mulai 10 cm (tebal tembok) di timur ruangan pertama, lebih panjang.
    addRoomFromInnerPolygon(
      plan,
      [
        { x: 310, y: 0 },
        { x: 500, y: 0 },
        { x: 500, y: 300 },
        { x: 310, y: 300 },
      ],
      10,
      { name: 'B' },
    );
    expect(plan.rooms.map((r) => r.name).sort()).toEqual(['A', 'B']);
    // Tembok as x=305 dari y=-5..205 dipakai bersama → tidak ada tembok dobel.
    const keys = plan.walls.map((w) => [w.nodeA, w.nodeB].sort().join('|'));
    expect(new Set(keys).size).toBe(keys.length);
    const a = plan.rooms.find((r) => r.name === 'A')!;
    expect(roomNetArea(plan, a)).toBeCloseTo(300 * 200, 3);
  });

  it('data ruangan tetap saat tembok dipecah', () => {
    const plan = emptyPlan();
    const { ws } = rect(plan, 0, 0, 300, 200);
    syncRooms(plan);
    plan.rooms[0].name = 'Kamar';
    splitWallAtPoint(plan, ws[0].id, { x: 150, y: 0 });
    syncRooms(plan);
    expect(plan.rooms).toHaveLength(1);
    expect(plan.rooms[0].name).toBe('Kamar');
    expect(plan.rooms[0].nodeIds).toHaveLength(5);
  });
});

describe('bukaan', () => {
  function wallPlan() {
    const plan = emptyPlan();
    const { ws } = rect(plan, 0, 0, 300, 200);
    syncRooms(plan);
    return { plan, south: ws[0] };
  }

  it('bukaan yang melewati ujung tembok ditolak', () => {
    const { plan, south } = wallPlan();
    // Tembok 300 cm as, sudut plester di 5 dan 295 → ruang bebas 290 cm.
    const bad = makeOpening('jendela', south.id, { offset: 250, width: 100 });
    expect(addOpening(plan, bad)).toMatch(/melewati ujung/);
    expect(plan.openings).toHaveLength(0);
    const ok = makeOpening('jendela', south.id, { offset: 190, width: 100 });
    expect(addOpening(plan, ok)).toBeNull();
    expect(plan.openings).toHaveLength(1);
  });

  it('bukaan bertumpuk ditolak', () => {
    const { plan, south } = wallPlan();
    expect(addOpening(plan, makeOpening('pintu', south.id, { offset: 20, width: 80 }))).toBeNull();
    expect(addOpening(plan, makeOpening('jendela', south.id, { offset: 60, width: 80 }))).toMatch(/bertumpuk/);
  });

  it('jarak dari ujung B dihitung dari sudut plester', () => {
    const { plan, south } = wallPlan();
    const op = makeOpening('pintu', south.id, { offsetFrom: 'B', offset: 30, width: 80 });
    expect(addOpening(plan, op)).toBeNull();
    const L = wallLayout(plan, south);
    expect(L.ops[0].e).toBeCloseTo(300 - 5 - 30, 6);
    expect(validateOpening(plan, { ...op, offset: -1 })).toMatch(/negatif/);
  });

  it('potongan tembok di sekitar jendela', () => {
    const { plan, south } = wallPlan();
    const r = placeOpeningAt(plan, south.id, { x: 150, y: 0 }, 'jendela');
    expect(r.error).toBeUndefined();
    const L = wallLayout(plan, south);
    expect(L.solids).toHaveLength(2);
    // 2 potongan penuh + bawah ambang + atas ambang
    expect(L.pieces).toHaveLength(4);
  });

  it('bukaan pindah ke potongan yang benar saat tembok dipecah', () => {
    const { plan, south } = wallPlan();
    expect(addOpening(plan, makeOpening('pintu', south.id, { offset: 195, width: 80 }))).toBeNull();
    splitWallAtPoint(plan, south.id, { x: 100, y: 0 });
    const op = plan.openings[0];
    expect(op.wallId).not.toBe(south.id);
    const L = wallLayout(plan, plan.walls.find((w) => w.id === op.wallId)!);
    // Posisi as dari (0,0): 5 + 195 = 200 → di potongan kedua (mulai x=100) = 100
    expect(L.ops[0].s).toBeCloseTo(100, 6);
  });
});

describe('las dan hapus', () => {
  it('sambungan-T memecah tembok', () => {
    const plan = emptyPlan();
    rect(plan, 0, 0, 400, 200);
    const a = createNode(plan, { x: 200, y: 0 });
    const b = createNode(plan, { x: 200, y: 200 });
    addWall(plan, a.id, b.id);
    weld(plan);
    syncRooms(plan);
    expect(plan.rooms).toHaveLength(2);
  });

  it('hapus node di tengah tembok lurus menggabungkan tembok', () => {
    const plan = emptyPlan();
    const { ws } = rect(plan, 0, 0, 300, 200);
    const mid = splitWallAtPoint(plan, ws[0].id, { x: 120, y: 0 })!;
    expect(plan.walls).toHaveLength(5);
    deleteNode(plan, mid);
    expect(plan.walls).toHaveLength(4);
    expect(wallLength(plan, plan.walls[0])).toBeCloseTo(300, 6);
  });
});
