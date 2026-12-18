import { describe, expect, it } from 'vitest';
import { emptyPlan, fmtArea, fmtCm } from '../src/model/plan';
import type { Plan } from '../src/model/types';
import { addWall, createNode, deleteNode, getNode, splitWallAtPoint, wallLength, weld } from '../src/geometry/walls';
import { detectFaces, roomInnerPolygon, roomNetArea, roomSides, syncRooms, innerEdgeLength, wallHeightInfo } from '../src/geometry/rooms';
import { addRoomFromInnerPolygon, setWallLength } from '../src/geometry/edit';
import { moveWall, nodeDragTarget, nodeMagnetLines, wallMoveTarget } from '../src/geometry/drag';
import { closureError, distributeClosure, quadDiagonals, suggestQuadAngles, walkPoints } from '../src/geometry/walk';
import { addOpening, leafHead, makeOpening, openingGroup, pasteOpenings, placeOpeningAt, updateOpening, validateOpening, wallLayout } from '../src/geometry/openings';
import { openingStartFromA, setOpeningStartFromA } from '../src/geometry/walls';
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

describe('seret titik dengan magnet lurus', () => {
  const opts = { radius: 10, enter: 12, leave: 40 };
  it('garis magnet: tembok tersambung + sumbu x/y (yang berimpit dihitung sekali)', () => {
    const plan = emptyPlan();
    const { ns } = rect(plan, 0, 0, 300, 200);
    // titik timur laut: tembok timur (vertikal) dan utara (horizontal) berimpit dengan sumbu y/x
    expect(nodeMagnetLines(plan, ns[2].id)).toHaveLength(2);
  });
  it('dekat garis tertahan lurus; perlu ditarik jauh untuk lepas', () => {
    const plan = emptyPlan();
    const { ns } = rect(plan, 0, 0, 300, 200);
    const id = ns[2].id; // (300,200)
    const lines = nodeMagnetLines(plan, id);
    let t = nodeDragTarget(plan, id, lines, { x: 380, y: 208 }, null, opts);
    expect(t.lock).not.toBeNull();
    expect(t.p).toEqual({ x: 380, y: 200 });
    expect(t.kind).toBe('axis');
    // 25 cm dari garis: masih tertahan (lengket)
    t = nodeDragTarget(plan, id, lines, { x: 390, y: 225 }, t.lock, opts);
    expect(t.p).toEqual({ x: 390, y: 200 });
    // 60 cm: lepas, bebas
    t = nodeDragTarget(plan, id, lines, { x: 390, y: 260 }, t.lock, opts);
    expect(t.lock).toBeNull();
    expect(t.p).toEqual({ x: 390, y: 260 });
    // tanpa lock sebelumnya, 25 cm dari garis = bebas
    expect(nodeDragTarget(plan, id, lines, { x: 390, y: 225 }, null, opts).lock).toBeNull();
    // Shift (hard) tidak pernah lepas
    expect(nodeDragTarget(plan, id, lines, { x: 390, y: 400 }, null, { ...opts, hard: true }).lock).not.toBeNull();
  });
  it('tertahan di garis: menempel ke tembok lain dan sejajar titik lain', () => {
    const plan = emptyPlan();
    const { ns } = rect(plan, 0, 0, 300, 200);
    const a = createNode(plan, { x: 500, y: 100 });
    const b = createNode(plan, { x: 500, y: 300 });
    addWall(plan, a.id, b.id);
    createNode(plan, { x: 420, y: 600 });
    const id = ns[2].id;
    const lines = nodeMagnetLines(plan, id);
    expect(nodeDragTarget(plan, id, lines, { x: 495, y: 205 }, null, opts)).toMatchObject({ kind: 'wall', p: { x: 500, y: 200 } });
    expect(nodeDragTarget(plan, id, lines, { x: 424, y: 203 }, null, opts)).toMatchObject({ kind: 'align', p: { x: 420, y: 200 } });
  });
});

describe('geser badan tembok', () => {
  it('Shift: hanya tegak lurus tembok; tembok tersambung memanjang', () => {
    const plan = emptyPlan();
    const { ns, ws } = rect(plan, 0, 0, 300, 200);
    const west = ws[3]; // (0,200)->(0,0)
    const t = wallMoveTarget(plan, west.id, { x: -53, y: 37 }, true, 5);
    expect(t.delta.y).toBeCloseTo(0);
    expect(t.delta.x).toBeCloseTo(-53);
    moveWall(plan, west.id, t.delta);
    expect(getNode(plan, ns[0].id)).toMatchObject({ x: -53, y: 0 });
    expect(getNode(plan, ns[3].id)).toMatchObject({ x: -53, y: 200 });
    expect(wallLength(plan, ws[0])).toBeCloseTo(353);
    expect(wallLength(plan, ws[2])).toBeCloseTo(353);
  });
  it('Shift: sejajar titik lain', () => {
    const plan = emptyPlan();
    const { ws } = rect(plan, 0, 0, 300, 200);
    createNode(plan, { x: -80, y: 500 });
    const t = wallMoveTarget(plan, ws[3].id, { x: -76, y: 0 }, true, 10);
    expect(t.kind).toBe('align');
    expect(t.delta.x).toBeCloseTo(-80);
  });
  it('tanpa Shift: bebas x dan y', () => {
    const plan = emptyPlan();
    const { ws } = rect(plan, 0, 0, 300, 200);
    const t = wallMoveTarget(plan, ws[3].id, { x: -53.4, y: 37.2 }, false, 10);
    expect(t.delta).toEqual({ x: -53, y: 37 });
  });
});

describe('bentang tembok lewat pemisah', () => {
  /** Ruang 400 × 500; garis pemisah melintang di y = 150 memotong tembok barat & timur. */
  function splitPlan(realWall = false) {
    const plan = emptyPlan();
    rect(plan, 0, 0, 400, 500, 10);
    const a = createNode(plan, { x: 0, y: 150 });
    const b = createNode(plan, { x: 400, y: 150 });
    addWall(plan, a.id, b.id, realWall ? { thickness: 10 } : { kind: 'separator' });
    weld(plan, 1);
    syncRooms(plan);
    const east = plan.walls.filter((w) => w.kind === 'wall' && plan.nodes.find((n) => n.id === w.nodeA)!.x === 400 && plan.nodes.find((n) => n.id === w.nodeB)!.x === 400);
    const upper = east.find((w) => Math.max(...[w.nodeA, w.nodeB].map((id) => plan.nodes.find((n) => n.id === id)!.y)) === 500)!;
    const lower = east.find((w) => w !== upper)!;
    return { plan, upper, lower };
  }
  it('bukaan boleh melewati titik pemisah; tembok sebelah ikut berlubang', () => {
    const { plan, upper, lower } = splitPlan();
    expect(plan.rooms).toHaveLength(2);
    // glass block di tembok atas (y 150..500) dengan tepi bawah di y = 100 (melewati titik y = 150)
    const op = makeOpening('glass_block', upper.id, { width: 120, sill: 100, head: 200 });
    plan.openings.push(op);
    const [a] = [plan.nodes.find((n) => n.id === upper.nodeA)!];
    setOpeningStartFromA(plan, op, a.y === 150 ? -50 : 400 - 100 - 120 + 0);
    expect(validateOpening(plan, op)).toBeNull();
    const Llow = wallLayout(plan, lower);
    expect(Llow.pieces.some((p) => p.z0 === 200 || p.z1 === 100)).toBe(true); // tembok bawah berlubang
    // bertumpuk dengan bukaan di tembok bawah → ditolak
    expect(addOpening(plan, makeOpening('jendela', lower.id, { offset: 10, width: 120, sill: 90, head: 210 }))).toMatch(/bertumpuk/);
  });
  it('tembok sungguhan di titik itu tetap membatasi', () => {
    const { plan, upper } = splitPlan(true);
    const op = makeOpening('glass_block', upper.id, { width: 120, sill: 100, head: 200 });
    plan.openings.push(op);
    const a = plan.nodes.find((n) => n.id === upper.nodeA)!;
    setOpeningStartFromA(plan, op, a.y === 150 ? -50 : 400 - 100 - 120);
    expect(validateOpening(plan, op)).toMatch(/ujung tembok|negatif/);
  });
});

describe('salin–tempel bukaan', () => {
  it('jendela + ventilasi ditempel bersama di tembok lain, posisi relatif tetap', () => {
    const plan = emptyPlan();
    const { ws } = rect(plan, 0, 0, 500, 400, 10);
    const win = makeOpening('jendela', ws[0].id, { offset: 100, width: 120, sill: 90, head: 210 });
    const vent = makeOpening('ventilasi', ws[0].id, { offset: 110, width: 100, sill: 210, head: 240 });
    expect(addOpening(plan, win)).toBeNull();
    expect(addOpening(plan, vent)).toBeNull();
    const g = openingGroup(plan, win);
    expect(g.map((x) => [x.op.type, x.rel])).toEqual([
      ['jendela', 0],
      ['ventilasi', 10],
    ]);
    // tembok timur (x = 500, y 0..400): tempel di tengah
    const r = pasteOpenings(plan, ws[1].id, { x: 500, y: 200 }, g);
    expect(r.error).toBeUndefined();
    const [a, b] = r.ids!.map((id) => plan.openings.find((o) => o.id === id)!);
    expect(a.wallId).toBe(ws[1].id);
    expect(openingStartFromA(plan, b) - openingStartFromA(plan, a)).toBeCloseTo(10);
    expect([a.width, a.sill, a.head, b.sill, b.head]).toEqual([120, 90, 210, 210, 240]);
    expect(openingStartFromA(plan, a) + 60).toBeCloseTo(200);
    // di dekat ujung: digeser masuk, tidak melewati sudut
    const r2 = pasteOpenings(plan, ws[2].id, { x: 2, y: 400 }, g);
    expect(r2.error).toBeUndefined();
    // bertumpuk dengan yang sudah ada: gagal, tidak ada yang tertinggal
    const n = plan.openings.length;
    expect(pasteOpenings(plan, ws[1].id, { x: 500, y: 200 }, g).error).toMatch(/bertumpuk/);
    expect(plan.openings).toHaveLength(n);
  });
  it('kelompok salinan: hanya yang bersentuhan tingginya, lekukan tidak ikut', () => {
    const plan = emptyPlan();
    const { ws } = rect(plan, 0, 0, 500, 400, 15);
    const gb = makeOpening('glass_block', ws[0].id, { offset: 100, width: 60, sill: 150, head: 210 });
    const lek = makeOpening('lekukan', ws[0].id, { offset: 90, width: 80, sill: 0, head: 40 });
    const vent = makeOpening('ventilasi', ws[0].id, { offset: 100, width: 60, sill: 240, head: 270 });
    for (const o of [gb, lek, vent]) expect(addOpening(plan, o)).toBeNull();
    // ventilasi berjarak 30 cm di atas glass block → tidak ikut; lekukan di bawah → tidak ikut
    expect(openingGroup(plan, gb).map((g) => g.op.type)).toEqual(['glass_block']);
    expect(openingGroup(plan, lek).map((g) => g.op.type)).toEqual(['lekukan']);
    // ventilasi tepat di atas (ambang 210) → ikut
    vent.sill = 210;
    vent.head = 240;
    expect(openingGroup(plan, gb).map((g) => g.op.type)).toEqual(['glass_block', 'ventilasi']);
  });
  it('tembok terlalu pendek ditolak', () => {
    const plan = emptyPlan();
    const { ws } = rect(plan, 0, 0, 100, 400, 10);
    const g = [{ op: makeOpening('jendela', ws[1].id, { width: 150 }), rel: 0 }];
    expect(pasteOpenings(plan, ws[0].id, { x: 50, y: 0 }, g).error).toMatch(/terlalu pendek/);
  });
});

describe('pagar', () => {
  it('tinggi bawaan 150, tetap membatasi ruangan, boleh diberi gerbang', () => {
    const plan = emptyPlan();
    const { ws } = rect(plan, 0, 0, 400, 300, 10);
    Object.assign(ws[0], { kind: 'fence', fence: { style: 'bata_besi', plinth: 60 } });
    syncRooms(plan);
    expect(plan.rooms).toHaveLength(1);
    expect(wallHeightInfo(plan, ws[0]).height).toBe(150);
    // sisi dalam tetap dihitung dari muka pagar (tebal 10)
    expect(roomNetArea(plan, plan.rooms[0])).toBeCloseTo(390 * 290);
    expect(addOpening(plan, makeOpening('pintu', ws[0].id, { offset: 100, width: 120, head: 150 }))).toBeNull();
    expect(addOpening(plan, makeOpening('pintu', ws[0].id, { offset: 250, width: 80, head: 210 }))).toMatch(/tinggi tembok/);
  });
});

describe('pintu dengan ventilasi atas & exhaust', () => {
  it('ventilasi atas menyatu: daun di bawahnya, minimal 60 cm; gagal = kembali persis', () => {
    const plan = emptyPlan();
    const { ws } = rect(plan, 0, 0, 400, 300, 15);
    const door = makeOpening('pintu', ws[0].id, { offset: 50 });
    expect(addOpening(plan, door)).toBeNull();
    expect(updateOpening(plan, door.id, { transom: { height: 30, kind: 'jalusi' }, head: 240 })).toBeNull();
    expect(leafHead(door)).toBe(210);
    expect(updateOpening(plan, door.id, { transom: { height: 200, kind: 'kaca' } })).toMatch(/daun pintu tinggal 40/);
    expect(door.transom).toEqual({ height: 30, kind: 'jalusi' });
    expect(updateOpening(plan, door.id, { transom: undefined, head: 210 })).toBeNull();
    // gagal menambah field baru → field itu ikut hilang lagi
    expect(updateOpening(plan, door.id, { transom: { height: 5, kind: 'kaca' } })).toMatch(/minimal 10/);
    expect('transom' in door).toBe(false);
    // jendela tidak memakai ventilasi atas menyatu
    expect(leafHead({ ...door, type: 'jendela', transom: { height: 30, kind: 'kaca' } })).toBe(210);
  });
  it('exhaust: ukuran bawaan 25 × 25 di 200 cm', () => {
    const plan = emptyPlan();
    const { ws } = rect(plan, 0, 0, 400, 300, 15);
    const ex = makeOpening('exhaust', ws[0].id, { offset: 100 });
    expect([ex.width, ex.sill, ex.head]).toEqual([25, 200, 225]);
    expect(addOpening(plan, ex)).toBeNull();
  });
});

describe('lekukan', () => {
  it('ceruk: tembok 3D dilubangi (diisi saat digambar), 2D tetap utuh; kedalaman < tebal', () => {
    const plan = emptyPlan();
    const { ws } = rect(plan, 0, 0, 400, 300, 15);
    const op = makeOpening('lekukan', ws[0].id, { offset: 50 });
    expect(op.recess).toEqual({ depth: 5, mode: 'masuk' });
    expect(op.width).toBe(11);
    expect(op.head).toBe(40);
    expect(addOpening(plan, op)).toBeNull();
    const L = wallLayout(plan, ws[0]);
    expect(L.solids).toHaveLength(1); // denah 2D tidak terputus
    expect(L.pieces.some((p) => p.z0 === 40)).toBe(true); // ada lubang 0–40 di 3D
    op.recess = { depth: 15, mode: 'masuk' };
    expect(validateOpening(plan, op)).toMatch(/tebal tembok/);
    op.recess = { depth: 15, mode: 'menonjol' };
    expect(validateOpening(plan, op)).toBeNull();
    expect(wallLayout(plan, ws[0]).pieces.every((p) => p.z0 === 0)).toBe(true); // tonjolan tidak melubangi
  });
  it('boleh di bawah jendela; tidak boleh beririsan dengan pintu', () => {
    const plan = emptyPlan();
    const { ws } = rect(plan, 0, 0, 400, 300, 15);
    expect(addOpening(plan, makeOpening('jendela', ws[0].id, { offset: 40, width: 100 }))).toBeNull();
    expect(addOpening(plan, makeOpening('lekukan', ws[0].id, { offset: 60 }))).toBeNull();
    expect(addOpening(plan, makeOpening('pintu', ws[0].id, { offset: 200 }))).toBeNull();
    expect(addOpening(plan, makeOpening('lekukan', ws[0].id, { offset: 220 }))).toMatch(/bertumpuk/);
  });
});

describe('sisi segaris (sambungan T)', () => {
  /** Ruang 400 × 300 (as), tembok selatan dipotong titik x=150 tempat tembok ruangan bawah menyambung. */
  function tPlan() {
    const plan = emptyPlan();
    const { ns, ws } = rect(plan, 0, 0, 400, 300);
    const below = createNode(plan, { x: 150, y: -200 });
    const mid = createNode(plan, { x: 150, y: -50 });
    addWall(plan, mid.id, below.id);
    const t = createNode(plan, { x: 150, y: 0 });
    addWall(plan, t.id, mid.id);
    weld(plan, 1);
    syncRooms(plan);
    const room = plan.rooms.find((r) => r.nodeIds.length === 5)!;
    return { plan, room, ns, ws };
  }
  it('digabung jadi satu sisi; bisa dipisah', () => {
    const { plan, room } = tPlan();
    expect(room).toBeTruthy();
    const sides = roomSides(plan, room);
    expect(sides).toHaveLength(4);
    const south = sides.find((s) => s.edges.length === 2)!;
    expect(south.wallIds).toHaveLength(2);
    expect(south.length).toBeCloseTo(390);
    room.splitSides = true;
    expect(roomSides(plan, room)).toHaveLength(5);
  });
  it('ubah panjang total: potongan ujung seberang yang berubah', () => {
    const { plan, room } = tPlan();
    const south = roomSides(plan, room).find((s) => s.edges.length === 2)!;
    const last = south.edges[1];
    // tahan ujung awal (barat): potongan timur memanjang 50 cm
    setWallLength(plan, last.wallId!, last.length + 50, last.a, room.id);
    const after = roomSides(plan, plan.rooms.find((r) => r.id === room.id)!).find((s) => s.edges.length === 2)!;
    expect(after.length).toBeCloseTo(440);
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
    // Tumpang tindih ke samping tapi tingginya beririsan (ventilasi 200–240 vs pintu 0–210) tetap ditolak.
    expect(addOpening(plan, makeOpening('ventilasi', south.id, { offset: 20, width: 80, sill: 200, head: 240 }))).toMatch(/bertumpuk/);
  });

  it('pasang bukaan dengan lebar & tinggi pilihan', () => {
    const { plan, south } = wallPlan();
    const r = placeOpeningAt(plan, south.id, { x: 150, y: 0 }, 'jendela', { width: 140, height: 150 });
    expect(r.error).toBeUndefined();
    expect(r.op!.width).toBe(140);
    expect(r.op!.sill).toBe(90);
    expect(r.op!.head).toBe(240);
  });

  it('ventilasi di atas pintu boleh, tembok di atasnya tetap ada', () => {
    const { plan, south } = wallPlan();
    expect(addOpening(plan, makeOpening('pintu', south.id, { offset: 20, width: 80, sill: 0, head: 210 }))).toBeNull();
    expect(addOpening(plan, makeOpening('ventilasi', south.id, { offset: 20, width: 80, sill: 210, head: 240 }))).toBeNull();
    const L = wallLayout(plan, south);
    expect(L.solids).toHaveLength(2);
    // kiri penuh + kanan penuh + di atas ventilasi (240..320). Tidak ada potongan di 0..240.
    expect(L.pieces).toHaveLength(3);
    const mid = L.pieces.find((p) => p.u0 > -5 + 1e-6 && p.u1 < L.length + 5 - 1e-6)!;
    expect(mid.z0).toBeCloseTo(240, 6);
    expect(mid.z1).toBeCloseTo(320, 6);
  });

  it('ventilasi lebih sempit di atas pintu: tembok di samping ventilasi menutup di atas pintu', () => {
    const { plan, south } = wallPlan();
    expect(addOpening(plan, makeOpening('pintu', south.id, { offset: 20, width: 80, sill: 0, head: 210 }))).toBeNull();
    expect(addOpening(plan, makeOpening('ventilasi', south.id, { offset: 40, width: 40, sill: 210, head: 240 }))).toBeNull();
    const L = wallLayout(plan, south);
    // Sudut plester di u = 5: pintu 25..105, ventilasi 45..85.
    const at = (u: number) => L.pieces.filter((p) => p.u0 <= u && u <= p.u1).map((p) => [p.z0, p.z1]);
    expect(at(30)).toEqual([[210, 320]]);
    expect(at(60)).toEqual([[240, 320]]);
    expect(at(100)).toEqual([[210, 320]]);
    expect(at(200)).toEqual([[0, 320]]);
    // Potongan tidak saling tumpang tindih.
    for (const p of L.pieces)
      for (const q of L.pieces)
        if (p !== q) expect(p.u0 < q.u1 - 1e-6 && q.u0 < p.u1 - 1e-6 && p.z0 < q.z1 - 1e-6 && q.z0 < p.z1 - 1e-6).toBe(false);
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
