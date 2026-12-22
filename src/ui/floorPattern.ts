// Pola tekstur lantai (kanvas) untuk tampilan 3D: satu "petak" yang diulang sesuai ukuran ubin.
import type { FloorMaterial } from '../model/types';

/** Acak berbiji supaya pola sama tiap kali digambar. */
function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function shade(hex: string, k: number): string {
  const n = parseInt(hex.slice(1), 16);
  const f = (c: number) => Math.max(0, Math.min(255, Math.round(c * k)));
  const r = f((n >> 16) & 255);
  const g = f((n >> 8) & 255);
  const b = f(n & 255);
  return `rgb(${r},${g},${b})`;
}

/**
 * Kanvas pola lantai. Ukuran mewakili 1 ubin (keramik, granit, batu alam), 4 × 1 papan (kayu, vinyl),
 * 2 × 1 paving, atau ±1 m (bahan tanpa ubin).
 */
export function floorPattern(material: FloorMaterial, color: string): HTMLCanvasElement {
  const plank = material === 'kayu' || material === 'vinyl';
  const W = plank ? 512 : material === 'paving' ? 256 : 128;
  const H = plank ? 128 : 128;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  const rand = rng(material.length * 7919 + parseInt(color.slice(1), 16));
  g.fillStyle = color;
  g.fillRect(0, 0, W, H);
  const speckle = (n: number, size: number, lo: number, hi: number) => {
    for (let i = 0; i < n; i++) {
      g.fillStyle = shade(color, lo + rand() * (hi - lo));
      const s = size * (0.5 + rand());
      g.fillRect(rand() * W, rand() * H, s, s);
    }
  };
  const grout = (x: number, y: number, w: number, h: number) => {
    g.strokeStyle = shade(color, 0.72);
    g.lineWidth = 2;
    g.strokeRect(x + 1, y + 1, w - 2, h - 2);
  };
  switch (material) {
    case 'keramik':
      speckle(40, 2, 0.95, 1.04);
      grout(0, 0, W, H);
      break;
    case 'granit':
      speckle(500, 1.5, 0.8, 1.15);
      grout(0, 0, W, H);
      break;
    case 'batu_alam':
      speckle(120, 6, 0.8, 1.15);
      grout(0, 0, W, H);
      break;
    case 'kayu':
    case 'vinyl': {
      // 4 papan bersusun, sambungan berselang, serat memanjang.
      for (let row = 0; row < 4; row++) {
        const y = (row * H) / 4;
        g.fillStyle = shade(color, 0.9 + rand() * 0.18);
        g.fillRect(0, y, W, H / 4);
        g.strokeStyle = shade(color, 0.8);
        g.lineWidth = 1;
        for (let i = 0; i < 6; i++) {
          const yy = y + 3 + rand() * (H / 4 - 6);
          g.beginPath();
          g.moveTo(0, yy);
          g.lineTo(W, yy + (rand() - 0.5) * 3);
          g.stroke();
        }
        g.strokeStyle = shade(color, 0.62);
        g.lineWidth = 2;
        g.strokeRect(0, y, W, H / 4);
        const jx = ((row % 2) * W) / 2 + W / 4;
        g.beginPath();
        g.moveTo(jx, y);
        g.lineTo(jx, y + H / 4);
        g.stroke();
      }
      break;
    }
    case 'paving': {
      // Dua bata berselang (2 × 1).
      for (let row = 0; row < 2; row++) {
        const off = row % 2 ? W / 4 : 0;
        for (let i = -1; i < 2; i++) {
          g.fillStyle = shade(color, 0.92 + rand() * 0.15);
          g.fillRect(off + (i * W) / 2, (row * H) / 2, W / 2, H / 2);
          grout(off + (i * W) / 2, (row * H) / 2, W / 2, H / 2);
        }
      }
      break;
    }
    case 'rumput':
      for (let i = 0; i < 900; i++) {
        g.strokeStyle = shade(color, 0.7 + rand() * 0.55);
        g.lineWidth = 1;
        const x = rand() * W;
        const y = rand() * H;
        g.beginPath();
        g.moveTo(x, y);
        g.lineTo(x + (rand() - 0.5) * 3, y - 3 - rand() * 4);
        g.stroke();
      }
      break;
    case 'koral':
      for (let i = 0; i < 260; i++) {
        g.fillStyle = shade(color, 0.75 + rand() * 0.45);
        g.beginPath();
        g.ellipse(rand() * W, rand() * H, 2 + rand() * 3, 1.5 + rand() * 2.5, rand() * Math.PI, 0, Math.PI * 2);
        g.fill();
      }
      break;
    case 'karpet':
      speckle(1200, 1, 0.9, 1.1);
      break;
    case 'tanah':
      speckle(400, 3, 0.75, 1.15);
      break;
    case 'beton':
    default:
      speckle(300, 2, 0.9, 1.08);
  }
  return c;
}
