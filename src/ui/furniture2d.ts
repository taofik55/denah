// Simbol denah perabot (SVG) dalam bingkai lokal cm: x = lebar, y = dalam (+y = belakang), y ke atas.
// Dipasang di dalam <g transform="translate rotate scale(s,-s)">; garis memakai vector-effect non-scaling-stroke.
import type { Furniture } from '../model/types';
import { paramValue } from '../model/furniture';
import { isSpiral, spiralLayout, spiralPath, stairLayout, stairSteps, stairWc } from '../geometry/stairs';

const n1 = (v: number) => (Math.round(v * 10) / 10).toString();

function rect(x0: number, y0: number, x1: number, y1: number, cls = 'fu-body', rx = 0) {
  const x = Math.min(x0, x1);
  const y = Math.min(y0, y1);
  const w = Math.abs(x1 - x0);
  const h = Math.abs(y1 - y0);
  if (w < 0.1 || h < 0.1) return '';
  return `<rect class="${cls}" x="${n1(x)}" y="${n1(y)}" width="${n1(w)}" height="${n1(h)}"${rx ? ` rx="${n1(Math.min(rx, w / 2, h / 2))}"` : ''}/>`;
}
const line = (x0: number, y0: number, x1: number, y1: number, cls = 'fu-line') =>
  `<line class="${cls}" x1="${n1(x0)}" y1="${n1(y0)}" x2="${n1(x1)}" y2="${n1(y1)}"/>`;
const ell = (cx: number, cy: number, rx: number, ry: number, cls = 'fu-soft') =>
  rx > 0.1 && ry > 0.1 ? `<ellipse class="${cls}" cx="${n1(cx)}" cy="${n1(cy)}" rx="${n1(rx)}" ry="${n1(ry)}"/>` : '';

export function furnitureSymbol(f: Furniture): string {
  const W = f.width;
  const D = f.depth;
  const w2 = W / 2;
  const d2 = D / 2;
  const P = (k: string) => paramValue(f.type, f.params, k);
  const o: string[] = [];
  switch (f.type) {
    case 'kasur': {
      const hbT = Math.min(6, D * 0.1);
      o.push(rect(-w2, -d2, w2, d2), rect(-w2, d2 - hbT, w2, d2, 'fu-dark'));
      const n = P('bantal');
      const slot = (W - 10) / Math.max(1, n);
      const pw = Math.min(70, slot - 6);
      const yb = d2 - hbT - 4;
      for (let i = 0; i < n; i++) {
        const cx = -w2 + 5 + slot * (i + 0.5);
        o.push(rect(cx - pw / 2, yb - Math.min(35, D * 0.2), cx + pw / 2, yb, 'fu-soft', 5));
      }
      const yf = -d2 + (D - hbT) * 0.62;
      o.push(line(-w2, yf, w2, yf), line(-w2, yf, -w2 + Math.min(30, W * 0.2), yf - Math.min(30, D * 0.15)));
      break;
    }
    case 'sofa': {
      const bk = Math.min(22, D * 0.3);
      const a = Math.min(P('lengan'), W / 4);
      o.push(rect(-w2, -d2, w2, d2), rect(-w2, d2 - bk, w2, d2, 'fu-dark'));
      if (a > 0) o.push(rect(-w2, -d2, -w2 + a, d2 - bk, 'fu-dark'), rect(w2 - a, -d2, w2, d2 - bk, 'fu-dark'));
      const n = Math.max(1, P('dudukan'));
      const cw = (W - 2 * a) / n;
      for (let i = 1; i < n; i++) o.push(line(-w2 + a + cw * i, -d2, -w2 + a + cw * i, d2 - bk));
      break;
    }
    case 'sofa_l': {
      const sd = Math.min(P('dalamDuduk'), D, W);
      const bk = Math.min(22, sd * 0.3);
      const a = Math.min(P('lengan'), W / 4);
      const pts = [
        [-w2, -d2],
        [-w2 + sd, -d2],
        [-w2 + sd, d2 - sd],
        [w2, d2 - sd],
        [w2, d2],
        [-w2, d2],
      ]
        .map(([x, y]) => `${n1(x)},${n1(y)}`)
        .join(' ');
      o.push(`<polygon class="fu-body" points="${pts}"/>`);
      o.push(rect(-w2, d2 - bk, w2, d2, 'fu-dark'), rect(-w2, -d2, -w2 + bk, d2 - bk, 'fu-dark'));
      if (a > 0) o.push(rect(w2 - a, d2 - sd, w2, d2 - bk, 'fu-dark'), rect(-w2 + bk, -d2, -w2 + sd, -d2 + a, 'fu-dark'));
      const mainLen = W - bk - a;
      const nm = Math.max(1, Math.round(mainLen / 65));
      for (let i = 1; i < nm; i++) {
        const x = -w2 + bk + (mainLen * i) / nm;
        o.push(line(x, d2 - sd, x, d2 - bk));
      }
      const legLen = D - sd - a;
      const nl = Math.max(1, Math.round(legLen / 65));
      for (let i = 1; i < nl; i++) {
        const y = d2 - sd - (legLen * i) / nl;
        o.push(line(-w2 + bk, y, -w2 + sd, y));
      }
      o.push(line(-w2 + bk, d2 - sd, -w2 + sd, d2 - sd));
      break;
    }
    case 'kursi':
      o.push(rect(-w2, -d2, w2, d2, 'fu-body', 3), rect(-w2, d2 - 4, w2, d2, 'fu-dark'));
      break;
    case 'meja':
      o.push(rect(-w2, -d2, w2, d2));
      break;
    case 'meja_tv': {
      o.push(rect(-w2, -d2, w2, d2));
      const tv = P('tv');
      if (tv > 0) o.push(rect(-tv / 2, -2, tv / 2, 2, 'fu-dark'));
      break;
    }
    case 'rak':
      o.push(rect(-w2, -d2, w2, d2), line(-w2, -d2, w2, d2));
      break;
    case 'drawer': {
      const cols = Math.max(1, P('kolom'));
      o.push(rect(-w2, -d2, w2, d2), line(-w2, -d2 + 2, w2, -d2 + 2));
      for (let i = 1; i < cols; i++) o.push(line(-w2 + (W * i) / cols, -d2, -w2 + (W * i) / cols, -d2 + 2));
      break;
    }
    case 'lemari': {
      const k = Math.max(1, P('pintu'));
      o.push(rect(-w2, -d2, w2, d2), line(-w2, -d2 + 2, w2, -d2 + 2), line(-w2 + 3, 0, w2 - 3, 0, 'fu-dash'));
      for (let i = 1; i < k; i++) o.push(line(-w2 + (W * i) / k, -d2, -w2 + (W * i) / k, -d2 + 2));
      break;
    }
    case 'meja_dapur': {
      o.push(rect(-w2, -d2, w2, d2), line(-w2, -d2 + 2, w2, -d2 + 2));
      let sinkX0 = w2;
      if (P('bakCuci') > 0) {
        const sw = Math.min(70, W * 0.4);
        const sdp = Math.min(45, D - 15);
        const cx = w2 - sw / 2 - Math.min(15, W * 0.05);
        sinkX0 = cx - sw / 2;
        o.push(rect(cx - sw / 2, -d2 + 6, cx + sw / 2, -d2 + 6 + sdp, 'fu-soft', 4));
      }
      const nt = P('tungku');
      if (nt > 0) {
        const kw = Math.min(nt * 30, Math.max(30, sinkX0 + w2 - 10));
        const cx = -w2 + kw / 2 + 5;
        const kd = Math.min(45, D - 15);
        const y0 = -d2 + 6;
        o.push(rect(cx - kw / 2, y0, cx + kw / 2, y0 + kd, 'fu-dark', 2));
        const r = Math.min(9, kw / nt / 2 - 2, kd / 2 - 3);
        for (let i = 0; i < nt; i++) o.push(ell(cx - kw / 2 + (kw * (i + 0.5)) / nt, y0 + kd / 2, r, r));
      }
      break;
    }
    case 'kulkas':
      o.push(rect(-w2, -d2, w2, d2), line(-w2, -d2, w2, d2), line(-w2, d2, w2, -d2), line(-w2, -d2 + 4, w2, -d2 + 4));
      break;
    case 'mesin_cuci': {
      o.push(rect(-w2, -d2, w2, d2, 'fu-body', 2));
      const r = Math.min(W, D) * 0.35;
      if (P('bukaan') === 2) o.push(rect(-w2 + 4, -d2 + 4, -2, d2 - 14, 'fu-soft', 2), rect(2, -d2 + 4, w2 - 4, d2 - 14, 'fu-soft', 2));
      else o.push(ell(0, P('bukaan') === 1 ? -4 : 0, r, r));
      break;
    }
    case 'wastafel':
      o.push(rect(-w2, -d2, w2, d2, 'fu-body', 6), ell(0, (-d2 + 5 + d2 - 10) / 2, w2 - 6, (D - 15) / 2), ell(0, d2 - 6, 2, 2, 'fu-dark'));
      break;
    case 'closet_duduk': {
      const tk = Math.min(20, D * 0.3);
      const yb = d2 - tk;
      o.push(rect(-w2, yb, w2, d2, 'fu-body', 3));
      o.push(ell(0, (-d2 + yb) / 2, w2 - 1, (yb + d2) / 2, 'fu-body'));
      o.push(ell(0, (-d2 + 6 + yb - 6) / 2, w2 - 8, (yb - 6 + d2 - 6) / 2));
      break;
    }
    case 'closet_jongkok':
      o.push(
        rect(-w2, -d2, w2, d2, 'fu-body', 8),
        ell(0, (-d2 + 6 + d2 - D * 0.35) / 2, W * 0.28, (D - 6 - D * 0.35) / 2),
        rect(-w2 + 3, d2 - D * 0.38, -W * 0.28 - 2, d2 - 6, 'fu-dark', 2),
        rect(W * 0.28 + 2, d2 - D * 0.38, w2 - 3, d2 - 6, 'fu-dark', 2),
      );
      break;
    case 'bak_mandi': {
      const t = Math.min(P('tebal'), W / 3, D / 3);
      o.push(rect(-w2, -d2, w2, d2), rect(-w2 + t, -d2 + t, w2 - t, d2 - t, 'fu-water'));
      break;
    }
    case 'shower':
      o.push(rect(-w2, -d2, w2, d2, 'fu-soft'), line(-w2, -d2, w2, d2), line(-w2, d2, w2, -d2), ell(0, 0, 3, 3, 'fu-dark'));
      if (P('kaca') > 0) o.push(line(-w2, -d2 + 0.5, Math.min(w2, W * 0.1), -d2 + 0.5, 'fu-glass'));
      break;
    case 'tangga': {
      // Denah tangga: garis injakan, bordes, panah garis jalan (naik) dengan titik awal.
      const head = (path: [number, number][]) => {
        const [ax, ay] = path[path.length - 1];
        const [bx, by] = path[path.length - 2];
        const len = Math.hypot(ax - bx, ay - by) || 1;
        const dx = (ax - bx) / len;
        const dy = (ay - by) / len;
        const hs = 9;
        return `<polygon class="fu-walk-head" points="${n1(ax)},${n1(ay)} ${n1(ax - dx * hs - dy * hs * 0.6)},${n1(ay - dy * hs + dx * hs * 0.6)} ${n1(ax - dx * hs + dy * hs * 0.6)},${n1(ay - dy * hs - dx * hs * 0.6)}"/>`;
      };
      if (isSpiral(f)) {
        const S = spiralLayout(f);
        o.push(ell(0, 0, S.R, S.R, 'fu-body'));
        for (const t of S.treads) o.push(line(S.r * Math.cos(t.a1), S.r * Math.sin(t.a1), S.R * Math.cos(t.a1), S.R * Math.sin(t.a1)));
        o.push(line(S.r * Math.cos(S.treads[0].a0), S.r * Math.sin(S.treads[0].a0), S.R * Math.cos(S.treads[0].a0), S.R * Math.sin(S.treads[0].a0)));
        o.push(ell(0, 0, S.r, S.r, 'fu-dark'));
        const path = spiralPath(S);
        o.push(`<polyline class="fu-walk" points="${path.map(([x, y]) => `${n1(x)},${n1(y)}`).join(' ')}"/>`);
        const a = S.treads[0].a0 - S.step * 0.35;
        o.push(ell(S.rw * Math.cos(a), S.rw * Math.sin(a), 4, 4, 'fu-walk-dot'), head(path));
        const body = o.join('');
        return f.mirror ? `<g transform="scale(-1,1)">${body}</g>` : body;
      }
      const L = stairLayout(f);
      for (const fl of L.flights) o.push(rect(fl.x0, fl.y0, fl.x1, fl.y1));
      if (L.landing) o.push(rect(L.landing.x0, L.landing.y0, L.landing.x1, L.landing.y1, 'fu-dark'));
      for (const s of stairSteps(L)) {
        if (s.flight.axis === 'y') o.push(line(s.x0, s.flight.dir === 1 ? s.y1 : s.y0, s.x1, s.flight.dir === 1 ? s.y1 : s.y0));
        else o.push(line(s.flight.dir === 1 ? s.x1 : s.x0, s.y0, s.flight.dir === 1 ? s.x1 : s.x0, s.y1));
      }
      // WC di kolong: area putus-putus, celah pintu, kloset.
      const wc = stairWc(f);
      if (wc) {
        o.push(rect(wc.x0 + 2, wc.y0 + 2, wc.x1 - 2, wc.y1 - 2, 'fu-wc'));
        const e = wc.door.edge;
        o.push(e.along === 'x' ? line(wc.door.from, e.c, wc.door.to, e.c, 'fu-wc-door') : line(e.c, wc.door.from, e.c, wc.door.to, 'fu-wc-door'));
        const { x, y, rot } = wc.closet;
        if (rot === 0) o.push(ell(x, y - 6, 16, 22, 'fu-soft'), rect(x - 19, y + 14, x + 19, y + 30, 'fu-dark', 3));
        else o.push(ell(x + 6, y, 22, 16, 'fu-soft'), rect(x - 30, y - 19, x - 14, y + 19, 'fu-dark', 3));
      }
      const pth = L.path.map(([x, y]) => `${n1(x)},${n1(y)}`).join(' ');
      o.push(`<polyline class="fu-walk" points="${pth}"/>`);
      const [sx, sy] = L.path[0];
      o.push(ell(sx, sy + 6, 4, 4, 'fu-walk-dot'));
      o.push(head(L.path));
      const body = o.join('');
      return f.mirror ? `<g transform="scale(-1,1)">${body}</g>` : body;
    }
    case 'zona_lantai': {
      const m = Math.max(0, Math.min(6, Math.round(P('bahan'))));
      o.push(rect(-w2, -d2, w2, d2, `fu-zone fz-${m}`));
      // Tekstur sederhana; jumlah tanda dibatasi supaya area besar tetap ringan.
      const grid = (step: number, fn: (x: number, y: number, i: number, j: number) => void) => {
        const s = Math.max(step, Math.sqrt((W * D) / 500));
        const nx = Math.floor(W / s);
        const ny = Math.floor(D / s);
        for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) fn(-w2 + (i + 0.5) * s + (W - nx * s) / 2, -d2 + (j + 0.5) * s + (D - ny * s) / 2, i, j);
      };
      if (m === 0) grid(14, (x, y, i, j) => {
        const dx = ((i * 7 + j * 3) % 5) - 2;
        o.push(line(x + dx - 2, y - 2, x + dx, y + 3, 'fz-mark'), line(x + dx + 2, y - 2, x + dx, y + 3, 'fz-mark'));
      });
      else if (m === 1 || m === 2) grid(m === 1 ? 10 : 14, (x, y, i, j) => o.push(ell(x + (((i + j) % 3) - 1) * 2, y, m === 1 ? 2.5 : 1.6, m === 1 ? 2 : 1.6, 'fz-dot')));
      else if (m === 3) for (let y = -d2 + 14; y < d2 - 1; y += 14) o.push(line(-w2, y, w2, y, 'fz-mark'));
      else if (m === 4) {
        for (let x = -w2 + 60; x < w2 - 1; x += 60) o.push(line(x, -d2, x, d2, 'fz-mark'));
        for (let y = -d2 + 60; y < d2 - 1; y += 60) o.push(line(-w2, y, w2, y, 'fz-mark'));
      } else if (m === 5) o.push(rect(-w2 + 6, -d2 + 6, w2 - 6, d2 - 6, 'fz-line'));
      else grid(40, (x, y) => o.push(rect(x - 15, y - 13, x + 15, y + 13, 'fz-line', 6)));
      const body = o.join('');
      return f.mirror ? `<g transform="scale(-1,1)">${body}</g>` : body;
    }
    case 'mobil': {
      // Badan membulat, kaca depan/belakang, atap, roda.
      const kind = Math.round(P('jenis'));
      const cab = [
        [0.3, 0.76],
        [0.2, 0.95],
        [0.24, 0.94],
        [0.24, 0.56],
      ][Math.max(0, Math.min(3, kind))];
      const yA = -d2 + D * cab[0];
      const yB = -d2 + D * cab[1];
      for (const yc of [-d2 + D * 0.17, d2 - D * 0.17])
        for (const x of [-w2, w2 - 16]) o.push(rect(x, yc - D * 0.07, x + 16, yc + D * 0.07, 'fu-dark', 3));
      o.push(rect(-w2 + 5, -d2, w2 - 5, d2, 'fu-body', Math.min(30, W * 0.2)));
      o.push(rect(-w2 + 14, yA, w2 - 14, yA + D * 0.08, 'fu-water', 4));
      o.push(rect(-w2 + 16, yA + D * 0.08, w2 - 16, yB - D * 0.06, 'fu-soft', 6));
      o.push(rect(-w2 + 14, yB - D * 0.06, w2 - 14, yB, 'fu-water', 4));
      if (kind === 3) o.push(rect(-w2 + 10, yB + 6, w2 - 10, d2 - 8, 'fu-dash'));
      break;
    }
    case 'motor':
    case 'sepeda': {
      const r = f.type === 'motor' ? Math.min(28, D * 0.17) : Math.min(34, D * 0.2);
      o.push(rect(-4, -d2, 4, -d2 + 2 * r, 'fu-dark', 3), rect(-4, d2 - 2 * r, 4, d2, 'fu-dark', 3));
      if (f.type === 'motor') o.push(rect(-15, -d2 + r * 0.6, 15, d2 - r * 0.5, 'fu-body', 10), rect(-12, d2 - r * 2.2, 12, d2 - r * 0.6, 'fu-soft', 6));
      else o.push(line(0, -d2 + r, 0, d2 - r));
      o.push(line(-w2, -d2 + r + 3, w2, -d2 + r + 3, 'fu-line'));
      break;
    }
    case 'tanaman':
      o.push(ell(0, 0, w2 * 0.7, d2 * 0.7, 'fu-body'), ell(0, 0, w2, d2, 'fu-leaf'), ell(-w2 * 0.3, d2 * 0.2, w2 * 0.35, d2 * 0.35, 'fu-leaf'));
      break;
    case 'pohon':
      o.push(ell(0, 0, w2, d2, 'fu-leaf'), ell(w2 * 0.25, -d2 * 0.2, w2 * 0.55, d2 * 0.55, 'fu-leaf'), ell(0, 0, Math.max(6, W * 0.06), Math.max(6, W * 0.06), 'fu-dark'));
      break;
    case 'ac':
      o.push(rect(-w2, -d2, w2, d2, 'fu-dash'), line(-w2 + 4, -d2 + 3, w2 - 4, -d2 + 3));
      break;
    case 'rak_sepatu':
      o.push(rect(-w2, -d2, w2, d2));
      for (let i = 1; i < 4; i++) o.push(line(-w2 + (W * i) / 4, -d2, -w2 + (W * i) / 4, d2, 'fu-dash'));
      break;
    case 'meja_rias':
      o.push(rect(-w2, -d2, w2, d2), rect(w2 - Math.min(40, W * 0.4), -d2, w2, d2, 'fu-dark'));
      if (P('cermin') > 0) o.push(line(-w2 * 0.6, d2 - 1, w2 * 0.6, d2 - 1, 'fu-glass'));
      break;
    case 'lemari_gantung':
      // Di atas bidang potong: garis putus-putus.
      o.push(rect(-w2, -d2, w2, d2, 'fu-dash'), line(-w2, -d2, w2, d2, 'fu-dash'), line(-w2, d2, w2, -d2, 'fu-dash'));
      break;
    case 'tandon':
      o.push(ell(0, 0, w2, d2, 'fu-body'), ell(0, 0, w2 * 0.35, d2 * 0.35, 'fu-dark'));
      break;
    case 'jemuran': {
      o.push(rect(-w2, -d2, w2, d2, 'fu-dash'));
      const n = Math.max(2, Math.round(P('tali')));
      for (let i = 0; i < n; i++) {
        const y = -d2 + 3 + ((D - 6) * (i + 0.5)) / n;
        o.push(line(-w2, y, w2, y));
      }
      break;
    }
    case 'meja_makan': {
      const n = Math.max(0, Math.round(P('kursi')));
      const td = Math.max(50, D - 90);
      [Math.ceil(n / 2), Math.floor(n / 2)].forEach((cnt, si) => {
        const sy = si === 0 ? -1 : 1;
        for (let i = 0; i < cnt; i++) {
          const cx = -w2 + (W * (i + 0.5)) / cnt;
          const y0 = sy * (td / 2 + 2);
          const y1 = sy * (td / 2 + 42);
          o.push(rect(cx - 20, Math.min(y0, y1), cx + 20, Math.max(y0, y1), 'fu-soft', 4));
        }
      });
      o.push(rect(-w2, -td / 2, w2, td / 2));
      break;
    }
    case 'kotak':
    default:
      o.push(rect(-w2, -d2, w2, d2), line(-w2, -d2, w2, d2), line(-w2, d2, w2, -d2));
  }
  // Penanda sisi depan (segitiga kecil) supaya arah perabot terlihat.
  const t = Math.min(8, W / 6, D / 6);
  o.push(`<polygon class="fu-front" points="${n1(-t)},${n1(-d2)} ${n1(t)},${n1(-d2)} 0,${n1(-d2 + t)}"/>`);
  const body = o.join('');
  return f.mirror ? `<g transform="scale(-1,1)">${body}</g>` : body;
}
