// Penulis PDF kecil tanpa pustaka: garis/poligon/elips, teks Helvetica (WinAnsi), gambar JPEG.
// Halaman digambar dalam mm dengan y ke bawah (matriks awal membalik sumbu y PDF).
import { type Page, type Style, pdfText, textWidth as textWidthFor } from './draw';

const MM = 72 / 25.4;
const K = 0.5522847498; // kendali Bezier untuk lingkaran

const num = (v: number) => {
  const r = Math.round(v * 1000) / 1000;
  return Object.is(r, -0) ? '0' : String(r);
};

function rgb(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return [0, 0, 0];
  const v = parseInt(m[1], 16);
  return [((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255];
}

const WIN: Record<string, number> = { '€': 0x80, '‚': 0x82, '„': 0x84, '…': 0x85, '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '•': 0x95, '–': 0x96, '—': 0x97, '™': 0x99 };

/** String PDF literal (WinAnsi), dengan escape. */
export function pdfString(s: string): string {
  let out = '(';
  for (const ch of pdfText(s)) {
    let c = ch.charCodeAt(0);
    if (WIN[ch] != null) c = WIN[ch];
    else if (c > 255 || (c >= 0x80 && c < 0xa0)) c = 0x3f; // '?'
    if (c === 0x28 || c === 0x29 || c === 0x5c) out += '\\' + String.fromCharCode(c);
    else if (c < 32 || c > 126) out += '\\' + c.toString(8).padStart(3, '0');
    else out += String.fromCharCode(c);
  }
  return out + ')';
}

function styleOps(s: Style): { pre: string; paint: string } | null {
  const fill = s.fill ? rgb(s.fill) : null;
  const stroke = s.stroke ? rgb(s.stroke) : null;
  if (!fill && !stroke) return null;
  let pre = '';
  if (fill) pre += `${fill.map(num).join(' ')} rg `;
  if (stroke) {
    pre += `${stroke.map(num).join(' ')} RG ${num(s.width ?? 0.2)} w `;
    pre += s.dash?.length ? `[${s.dash.map(num).join(' ')}] 0 d ` : '[] 0 d ';
  }
  return { pre, paint: fill && stroke ? 'B' : fill ? 'f' : 'S' };
}

/** Ukuran piksel JPEG dari penanda SOF. */
export function jpegSize(b: Uint8Array): { w: number; h: number } | null {
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) {
      i++;
      continue;
    }
    const m = b[i + 1];
    const len = (b[i + 2] << 8) | b[i + 3];
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { h: (b[i + 5] << 8) | b[i + 6], w: (b[i + 7] << 8) | b[i + 8] };
    i += 2 + len;
  }
  return null;
}

function contentStream(p: Page, imgName: (i: number) => string): string {
  const o: string[] = [`1 J 1 j ${num(MM)} 0 0 ${num(-MM)} 0 ${num(p.h * MM)} cm`];
  let img = 0;
  let depth = 0;
  for (const op of p.ops) {
    switch (op.k) {
      case 'path': {
        const st = styleOps(op.s);
        if (!st) break;
        const d = op.pts.map((q, i) => `${num(q.x)} ${num(q.y)} ${i ? 'l' : 'm'}`).join(' ');
        // Garis terbuka tidak diisi.
        const paint = op.closed ? st.paint : 'S';
        if (!op.closed && !op.s.stroke) break;
        o.push(`${st.pre}${d}${op.closed ? ' h' : ''} ${paint}`);
        break;
      }
      case 'ellipse': {
        const st = styleOps(op.s);
        if (!st) break;
        const { cx, cy, rx, ry } = op;
        const kx = rx * K;
        const ky = ry * K;
        const c = (a: number[]) => a.map(num).join(' ');
        o.push(
          `${st.pre}${c([cx + rx, cy])} m ${c([cx + rx, cy + ky, cx + kx, cy + ry, cx, cy + ry])} c ${c([cx - kx, cy + ry, cx - rx, cy + ky, cx - rx, cy])} c ` +
            `${c([cx - rx, cy - ky, cx - kx, cy - ry, cx, cy - ry])} c ${c([cx + kx, cy - ry, cx + rx, cy - ky, cx + rx, cy])} c h ${st.paint}`,
        );
        break;
      }
      case 'text': {
        const t = op.o;
        const a = (t.angle * Math.PI) / 180;
        const cos = Math.cos(a);
        const sin = Math.sin(a);
        const w = textWidthFor(op.text, t.size, t.bold);
        const dx = t.anchor === 'middle' ? -w / 2 : t.anchor === 'end' ? -w : 0;
        const dy = t.baseline === 'middle' ? 0.36 * t.size : 0;
        // Titik awal teks setelah geser (sepanjang arah teks dan tegak lurusnya).
        const x = op.x + dx * cos - dy * sin;
        const y = op.y + dx * sin + dy * cos;
        o.push(`BT /${t.bold ? 'F2' : 'F1'} ${num(t.size)} Tf ${rgb(t.color).map(num).join(' ')} rg ${num(cos)} ${num(sin)} ${num(sin)} ${num(-cos)} ${num(x)} ${num(y)} Tm ${pdfString(op.text)} Tj ET`);
        break;
      }
      case 'image':
        o.push(`q ${num(op.w)} 0 0 ${num(-op.h)} ${num(op.x)} ${num(op.y + op.h)} cm /${imgName(img++)} Do Q`);
        break;
      case 'clip':
        o.push(`q ${num(op.x)} ${num(op.y)} ${num(op.w)} ${num(op.h)} re W n`);
        depth++;
        break;
      case 'unclip':
        if (depth > 0) {
          o.push('Q');
          depth--;
        }
        break;
    }
  }
  while (depth-- > 0) o.push('Q');
  return o.join('\n');
}

const latin1 = (s: string) => {
  const b = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i) & 0xff;
  return b;
};

/** Susun dokumen PDF dari halaman-halaman. */
export function pdfDocument(pages: Page[], meta: { title?: string; author?: string } = {}): Uint8Array {
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [];
  let pos = 0;
  const push = (b: Uint8Array) => {
    chunks.push(b);
    pos += b.length;
  };
  const str = (s: string) => push(latin1(s));
  let nextId = 1;
  const reserve = () => nextId++;
  const objects = new Map<number, () => void>();

  const catalog = reserve();
  const pagesId = reserve();
  const f1 = reserve();
  const f2 = reserve();
  const info = reserve();
  const pageIds: number[] = [];
  const pageObjs: { id: number; content: number; images: number[]; page: Page }[] = [];
  for (const page of pages) {
    const id = reserve();
    const content = reserve();
    const images = page.ops.filter((o) => o.k === 'image').map(() => reserve());
    pageIds.push(id);
    pageObjs.push({ id, content, images, page });
  }

  const obj = (id: number, body: () => void) => objects.set(id, body);
  obj(catalog, () => str(`<< /Type /Catalog /Pages ${pagesId} 0 R >>`));
  obj(pagesId, () => str(`<< /Type /Pages /Kids [${pageIds.map((i) => `${i} 0 R`).join(' ')}] /Count ${pageIds.length} >>`));
  obj(f1, () => str('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'));
  obj(f2, () => str('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>'));
  obj(info, () =>
    str(`<< /Producer (Denah 3D) ${meta.title ? `/Title ${pdfString(meta.title)} ` : ''}${meta.author ? `/Author ${pdfString(meta.author)} ` : ''}>>`),
  );
  for (const po of pageObjs) {
    const { page } = po;
    const xo = po.images.map((id, i) => `/Im${i} ${id} 0 R`).join(' ');
    obj(po.id, () =>
      str(
        `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${num(page.w * MM)} ${num(page.h * MM)}] ` +
          `/Resources << /Font << /F1 ${f1} 0 R /F2 ${f2} 0 R >>${xo ? ` /XObject << ${xo} >>` : ''} >> /Contents ${po.content} 0 R >>`,
      ),
    );
    const cs = contentStream(page, (i) => `Im${i}`);
    obj(po.content, () => {
      str(`<< /Length ${cs.length} >>\nstream\n`);
      str(cs);
      str('\nendstream');
    });
    const imgs = page.ops.filter((o): o is Extract<Page['ops'][number], { k: 'image' }> => o.k === 'image');
    po.images.forEach((id, i) => {
      const im = imgs[i].img;
      obj(id, () => {
        str(`<< /Type /XObject /Subtype /Image /Width ${im.pw} /Height ${im.ph} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${im.jpeg.length} >>\nstream\n`);
        push(im.jpeg);
        str('\nendstream');
      });
    });
  }

  str('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n');
  for (let id = 1; id < nextId; id++) {
    offsets[id] = pos;
    str(`${id} 0 obj\n`);
    objects.get(id)!();
    str('\nendobj\n');
  }
  const xref = pos;
  let x = `xref\n0 ${nextId}\n0000000000 65535 f \n`;
  for (let id = 1; id < nextId; id++) x += `${String(offsets[id]).padStart(10, '0')} 00000 n \n`;
  str(x);
  str(`trailer\n<< /Size ${nextId} /Root ${catalog} 0 R /Info ${info} 0 R >>\nstartxref\n${xref}\n%%EOF\n`);

  const out = new Uint8Array(pos);
  let k = 0;
  for (const c of chunks) {
    out.set(c, k);
    k += c.length;
  }
  return out;
}
