// Mode ukur "jalan keliling": panjang tembok + belokan → poligon, selisih penutupan, cek diagonal.
import { V, add, dist, fromAngle, scale } from './vec';

export interface WalkSeg {
  /** Panjang sisi dalam (cm). */
  length: number;
  /** Belok setelah sisi ini, derajat. Positif = kanan (searah jarum jam), negatif = kiri. */
  turn: number;
}

/**
 * Titik-titik sudut hasil jalan keliling. heading: 0 = timur, 90 = utara.
 * Hasil berisi segs.length + 1 titik (titik terakhir idealnya = titik awal).
 */
export function walkPoints(start: V, heading: number, segs: WalkSeg[]): V[] {
  const pts: V[] = [start];
  let h = heading;
  let p = start;
  for (const s of segs) {
    p = add(p, scale(fromAngle(h), s.length));
    pts.push(p);
    h -= s.turn;
  }
  return pts;
}

/** Jarak titik akhir ke titik awal (cm). */
export const closureError = (pts: V[]) => (pts.length < 2 ? 0 : dist(pts[0], pts[pts.length - 1]));

/**
 * Tutup poligon dengan membagi selisih penutupan ke semua titik sebanding panjang kumulatif
 * (metode Bowditch sederhana). Hasil: n titik (tanpa duplikat titik awal).
 */
export function distributeClosure(pts: V[]): V[] {
  const n = pts.length - 1;
  if (n < 3) return pts.slice(0, n);
  const err = { x: pts[n].x - pts[0].x, y: pts[n].y - pts[0].y };
  const cum: number[] = [0];
  for (let i = 1; i <= n; i++) cum.push(cum[i - 1] + dist(pts[i - 1], pts[i]));
  const total = cum[n] || 1;
  return pts.slice(0, n).map((p, i) => add(p, scale(err, -cum[i] / total)));
}

/** Diagonal hitungan untuk 4 titik: [P1–P3, P2–P4] (penomoran mulai 1 = titik awal). */
export function quadDiagonals(pts: V[]): [number, number] | null {
  if (pts.length < 4) return null;
  return [dist(pts[0], pts[2]), dist(pts[1], pts[3])];
}

const acosDeg = (c: number) => (Math.acos(Math.max(-1, Math.min(1, c))) * 180) / Math.PI;

/**
 * Sudut dalam yang disarankan (derajat) di titik P1..P4 dari 4 panjang sisi dan diagonal ukur.
 * sides[i] = sisi dari P(i+1) ke P(i+2). d13 = diagonal P1–P3, d24 = diagonal P2–P4.
 * Aturan kosinus: d² = a² + b² − 2ab·cos θ.
 */
export function suggestQuadAngles(sides: number[], d13: number | null, d24: number | null): (number | null)[] {
  const [a, b, c, d] = sides;
  const law = (x: number, y: number, diag: number) => acosDeg((x * x + y * y - diag * diag) / (2 * x * y));
  const ang: (number | null)[] = [null, null, null, null];
  if (d13 && d13 > 0) {
    ang[1] = law(a, b, d13); // di P2, diapit sisi a (P1–P2) dan b (P2–P3)
    ang[3] = law(c, d, d13); // di P4
  }
  if (d24 && d24 > 0) {
    ang[2] = law(b, c, d24); // di P3
    ang[0] = law(d, a, d24); // di P1
  }
  return ang;
}
