// Gambar vektor sederhana per halaman (satuan mm, titik asal kiri atas, y ke bawah).
// Satu gambar dipakai dua keluaran: SVG (pratinjau di dialog) dan PDF (file unduhan, lihat pdf.ts).
import { tr } from '../i18n/i18n';

export interface P2 {
  x: number;
  y: number;
}

export interface Style {
  /** Warna isi '#rrggbb' (kosong = tanpa isi). */
  fill?: string | null;
  /** Warna garis (kosong = tanpa garis). */
  stroke?: string | null;
  /** Tebal garis (mm). */
  width?: number;
  /** Pola putus-putus (mm). */
  dash?: number[] | null;
}

export interface TextOpts {
  size: number;
  anchor?: 'start' | 'middle' | 'end';
  /** 'middle' = y di tengah tinggi huruf besar; 'base' = y di garis dasar. */
  baseline?: 'middle' | 'base';
  bold?: boolean;
  color?: string;
  /** Sudut putar (derajat, searah jarum jam di kertas). */
  angle?: number;
}

export interface ImageData {
  /** Isi file JPEG. */
  jpeg: Uint8Array;
  /** Ukuran piksel. */
  pw: number;
  ph: number;
  /** data URL untuk pratinjau SVG. */
  dataUrl: string;
}

export type Op =
  | { k: 'path'; pts: P2[]; closed: boolean; s: Style }
  | { k: 'ellipse'; cx: number; cy: number; rx: number; ry: number; s: Style }
  | { k: 'text'; x: number; y: number; text: string; o: Required<Omit<TextOpts, 'color'>> & { color: string } }
  | { k: 'image'; x: number; y: number; w: number; h: number; img: ImageData }
  | { k: 'clip'; x: number; y: number; w: number; h: number }
  | { k: 'unclip' };

export class Page {
  ops: Op[] = [];
  constructor(
    public w: number,
    public h: number,
    public title = '',
  ) {}

  path(pts: P2[], closed: boolean, s: Style) {
    if (pts.length >= 2) this.ops.push({ k: 'path', pts, closed, s });
  }
  line(a: P2, b: P2, s: Style) {
    this.path([a, b], false, s);
  }
  poly(pts: P2[], s: Style) {
    if (pts.length >= 3) this.path(pts, true, s);
  }
  rect(x: number, y: number, w: number, h: number, s: Style) {
    this.poly(
      [
        { x, y },
        { x: x + w, y },
        { x: x + w, y: y + h },
        { x, y: y + h },
      ],
      s,
    );
  }
  ellipse(cx: number, cy: number, rx: number, ry: number, s: Style) {
    if (rx > 0 && ry > 0) this.ops.push({ k: 'ellipse', cx, cy, rx, ry, s });
  }
  text(x: number, y: number, text: string, o: TextOpts) {
    if (!text) return;
    this.ops.push({
      k: 'text',
      x,
      y,
      text: tr(text),
      o: { size: o.size, anchor: o.anchor ?? 'start', baseline: o.baseline ?? 'base', bold: !!o.bold, color: o.color ?? '#000000', angle: o.angle ?? 0 },
    });
  }
  image(x: number, y: number, w: number, h: number, img: ImageData) {
    this.ops.push({ k: 'image', x, y, w, h, img });
  }
  clip(x: number, y: number, w: number, h: number) {
    this.ops.push({ k: 'clip', x, y, w, h });
  }
  unclip() {
    this.ops.push({ k: 'unclip' });
  }
}

// ---------------------------------------------------------------- ukuran teks (metrik Helvetica, per 1000 em)

const HELV: number[] = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556,
  1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556,
  333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584,
];
const HELV_B: number[] = [
  278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611,
  975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556,
  333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584,
];
const EXTRA: Record<string, number> = { '²': 333, '×': 584, '°': 400, '±': 584, '·': 278, '…': 1000, '–': 556, '—': 1000, Ø: 778, '½': 834 };

/** Lebar teks (mm) untuk ukuran huruf size (mm). */
export function textWidth(s: string, size: number, bold = false): number {
  const tbl = bold ? HELV_B : HELV;
  let w = 0;
  for (const ch of pdfText(s)) {
    const c = ch.charCodeAt(0);
    w += c >= 32 && c <= 126 ? tbl[c - 32] : (EXTRA[ch] ?? 556);
  }
  return (w / 1000) * size;
}

/** Teks yang aman untuk huruf standar PDF (WinAnsi): ganti simbol yang tidak ada. */
export function pdfText(s: string): string {
  return s
    .replace(/[−‒]/g, '-')
    .replace(/✓/g, 'v')
    .replace(/→/g, '->')
    .replace(/←/g, '<-')
    .replace(/≥/g, '>=')
    .replace(/≤/g, '<=')
    .replace(/⌀/g, 'Ø')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"');
}

// ---------------------------------------------------------------- SVG

let clipSeq = 0;
const n = (v: number) => (Math.round(v * 1000) / 1000).toString();
const escX = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function svgStyle(s: Style): string {
  return (
    `fill="${s.fill ?? 'none'}" stroke="${s.stroke ?? 'none'}"` +
    (s.stroke ? ` stroke-width="${n(s.width ?? 0.2)}" stroke-linejoin="round" stroke-linecap="round"` : '') +
    (s.stroke && s.dash?.length ? ` stroke-dasharray="${s.dash.map(n).join(' ')}"` : '')
  );
}

/** Halaman sebagai SVG (viewBox dalam mm). */
export function pageToSvg(p: Page, cls = ''): string {
  const out: string[] = [];
  let open = 0;
  for (const op of p.ops) {
    switch (op.k) {
      case 'path': {
        const d = op.pts.map((q, i) => `${i ? 'L' : 'M'}${n(q.x)} ${n(q.y)}`).join('') + (op.closed ? 'Z' : '');
        out.push(`<path d="${d}" ${svgStyle(op.s)}/>`);
        break;
      }
      case 'ellipse':
        out.push(`<ellipse cx="${n(op.cx)}" cy="${n(op.cy)}" rx="${n(op.rx)}" ry="${n(op.ry)}" ${svgStyle(op.s)}/>`);
        break;
      case 'text': {
        const o = op.o;
        const y = o.baseline === 'middle' ? 0.36 * o.size : 0;
        const anchor = o.anchor === 'middle' ? 'middle' : o.anchor === 'end' ? 'end' : 'start';
        out.push(
          `<text transform="translate(${n(op.x)} ${n(op.y)})${o.angle ? ` rotate(${n(o.angle)})` : ''}" y="${n(y)}" font-family="Helvetica, Arial, sans-serif" font-size="${n(o.size)}"` +
            `${o.bold ? ' font-weight="bold"' : ''} text-anchor="${anchor}" fill="${o.color}">${escX(pdfText(op.text))}</text>`,
        );
        break;
      }
      case 'image':
        out.push(`<image x="${n(op.x)}" y="${n(op.y)}" width="${n(op.w)}" height="${n(op.h)}" href="${op.img.dataUrl}" preserveAspectRatio="none"/>`);
        break;
      case 'clip': {
        const id = `pdfclip${++clipSeq}`;
        out.push(`<clipPath id="${id}"><rect x="${n(op.x)}" y="${n(op.y)}" width="${n(op.w)}" height="${n(op.h)}"/></clipPath><g clip-path="url(#${id})">`);
        open++;
        break;
      }
      case 'unclip':
        if (open > 0) {
          out.push('</g>');
          open--;
        }
        break;
    }
  }
  while (open-- > 0) out.push('</g>');
  return `<svg xmlns="http://www.w3.org/2000/svg" ${cls ? `class="${cls}" ` : ''}viewBox="0 0 ${n(p.w)} ${n(p.h)}" width="${n(p.w)}mm" height="${n(p.h)}mm"><rect width="100%" height="100%" fill="#ffffff"/>${out.join('')}</svg>`;
}
