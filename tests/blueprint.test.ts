import { describe, expect, it } from 'vitest';
import { buildSamplePlan } from '../src/model/sample';
import { buildBlueprint, defaultBlueprintOptions, fmtLen, openingCodes, parseSymbol, SCALES } from '../src/export/blueprint';
import { Page, pageToSvg, textWidth } from '../src/export/draw';
import { jpegSize, pdfDocument, pdfString } from '../src/export/pdf';
import { emptyPlan } from '../src/model/plan';
import { addRoomFromInnerPolygon } from '../src/geometry/edit';
import { syncRooms } from '../src/geometry/rooms';
import { addOpening, makeOpening } from '../src/geometry/openings';
import { makeFurniture } from '../src/geometry/furniture';

const latin = (b: Uint8Array) => Array.from(b, (c) => String.fromCharCode(c)).join('');

describe('penulis PDF', () => {
  it('string WinAnsi dengan escape', () => {
    expect(pdfString('a(b)\\c')).toBe('(a\\(b\\)\\\\c)');
    expect(pdfString('3 × 4 m² ±0 −5')).toBe('(3 \\327 4 m\\262 \\2610 -5)');
    expect(pdfString('✓ ok …')).toBe('(v ok \\205)');
  });

  it('dokumen: header, xref menunjuk objek yang benar, ukuran halaman A4', () => {
    const p = new Page(210, 297, 'uji');
    p.rect(10, 10, 50, 20, { fill: '#ff0000', stroke: '#000000', width: 0.3, dash: [1, 1] });
    p.ellipse(50, 50, 5, 3, { stroke: '#000000' });
    p.text(20, 20, 'Halo (dunia)', { size: 4, anchor: 'middle', angle: 30, bold: true });
    p.clip(0, 0, 100, 100);
    p.line({ x: 0, y: 0 }, { x: 10, y: 10 }, { stroke: '#000000' });
    p.unclip();
    p.image(10, 100, 40, 30, { jpeg: new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), pw: 4, ph: 3, dataUrl: '' });
    const s = latin(pdfDocument([p, new Page(297, 210)], { title: 'Rumah' }));
    expect(s.startsWith('%PDF-1.4')).toBe(true);
    expect(s.trimEnd().endsWith('%%EOF')).toBe(true);
    const xref = Number(/startxref\n(\d+)/.exec(s)![1]);
    expect(s.slice(xref, xref + 4)).toBe('xref');
    const rows = s.slice(xref).split('\n').slice(3).filter((r) => / n $/.test(r));
    rows.forEach((r, i) => expect(s.slice(Number(r.slice(0, 10)), Number(r.slice(0, 10)) + 12)).toMatch(new RegExp(`^${i + 1} 0 obj`)));
    expect(s).toContain('/MediaBox [0 0 595.276 841.89]');
    expect(s).toContain('/Count 2');
    expect(s).toContain('/Filter /DCTDecode');
    expect(s).toContain('(Halo \\(dunia\\)) Tj');
    // Panjang stream konten sesuai.
    const m = /<< \/Length (\d+) >>\nstream\n/.exec(s)!;
    const start = m.index + m[0].length;
    expect(s.slice(start + Number(m[1]), start + Number(m[1]) + 10)).toBe('\nendstream');
  });

  it('ukuran JPEG dari penanda SOF', () => {
    const b = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 11, 8, 0, 30, 0, 40, 3, 0, 0, 0]);
    expect(jpegSize(b)).toEqual({ w: 40, h: 30 });
  });

  it('lebar teks Helvetica', () => {
    expect(textWidth('0', 10)).toBeCloseTo(5.56);
    expect(textWidth('AB', 10, true)).toBeCloseTo(14.44);
  });

  it('pratinjau SVG berisi teks & klip', () => {
    const p = new Page(100, 50);
    p.clip(0, 0, 10, 10);
    p.text(5, 5, 'A<B', { size: 3 });
    const svg = pageToSvg(p);
    expect(svg).toContain('viewBox="0 0 100 50"');
    expect(svg).toContain('A&lt;B');
    expect(svg).toMatch(/clip-path="url\(#pdfclip\d+\)"/);
  });
});

describe('gambar kerja', () => {
  const house = () => {
    const plan = emptyPlan();
    plan.lot.polygon = [
      [-100, -100],
      [800, -100],
      [800, 700],
      [-100, 700],
    ];
    addRoomFromInnerPolygon(plan, [
      { x: 0, y: 0 },
      { x: 400, y: 0 },
      { x: 400, y: 300 },
      { x: 0, y: 300 },
    ], 15, { name: 'Kamar' });
    syncRooms(plan);
    const walls = plan.walls;
    for (const w of walls.slice(0, 2)) {
      expect(addOpening(plan, makeOpening('pintu', w.id, { offset: 50 }))).toBeNull();
    }
    expect(addOpening(plan, makeOpening('jendela', walls[2].id, { offset: 80 }))).toBeNull();
    plan.furniture.push(makeFurniture('kasur', { x: 200, y: 150 }));
    return plan;
  };

  it('format satuan', () => {
    expect(fmtLen(285.46, 'cm')).toBe('285,5');
    expect(fmtLen(285.46, 'm')).toBe('2,85');
    expect(fmtLen(285.46, 'mm')).toBe('2855');
  });

  it('kode kusen: ukuran sama = kode sama', () => {
    const plan = house();
    const { list, byId } = openingCodes(plan, [0]);
    const p = list.find((c) => c.code === 'P1')!;
    expect(p.count).toBe(2);
    expect(list.find((c) => c.code === 'J1')!.count).toBe(1);
    expect(byId.size).toBe(3);
    expect(p.where[0]).toContain('Kamar');
  });

  it('lembar: denah + daftar, skala otomatis standar, peringatan bila tidak muat', () => {
    const plan = house();
    const o = defaultBlueprintOptions(plan);
    const bp = buildBlueprint(plan, o);
    expect(bp.pages.length).toBe(2);
    expect(SCALES).toContain(bp.scale);
    expect(bp.warnings).toEqual([]);
    const svg = pageToSvg(bp.pages[0]);
    expect(svg).toContain('KAMAR');
    expect(svg).toContain('P1');
    expect(svg).toContain('DENAH LANTAI 1');
    // Perabot hanya muncul bila dipilih.
    const withFurn = buildBlueprint(plan, { ...o, show: { ...o.show, furniture: true } });
    expect(withFurn.pages[0].ops.length).toBeGreaterThan(bp.pages[0].ops.length);
    // Skala tetap terlalu besar untuk A4.
    const tight = buildBlueprint(plan, { ...o, paper: 'A4', scale: 20 });
    expect(tight.scale).toBe(20);
    expect(tight.warnings[0]).toMatch(/tidak muat/);
    // Satuan meter di label ukuran.
    const m = pageToSvg(buildBlueprint(plan, { ...o, unit: 'm' }).pages[0]);
    expect(m).toContain('4,00 × 3,00');
    // Tanpa lembar tambahan + gambar 3D tanpa gambar = peringatan.
    const only = buildBlueprint(plan, { ...o, pages: { rooms: false, openings: false, view3d: true } });
    expect(only.pages.length).toBe(1);
    expect(only.warnings.join(' ')).toMatch(/3D/);
  });

  it('denah contoh lengkap jadi PDF', () => {
    const plan = buildSamplePlan();
    const o = defaultBlueprintOptions(plan);
    o.show.furniture = true;
    const bp = buildBlueprint(plan, o);
    const s = latin(pdfDocument(bp.pages));
    expect(s.match(/\/Type \/Page /g)!.length).toBe(bp.pages.length);
  });

  it('urai simbol perabot termasuk cermin', () => {
    const prims = parseSymbol('<rect class="fu-body" x="0" y="0" width="1" height="1"/><g transform="scale(-1,1)"><line class="fu-line" x1="0" y1="0" x2="1" y2="1"/></g><ellipse class="fu-soft" cx="0" cy="0" rx="1" ry="1"/>');
    expect(prims.map((p) => [p.tag, p.flip])).toEqual([
      ['rect', false],
      ['line', true],
      ['ellipse', false],
    ]);
  });
});
