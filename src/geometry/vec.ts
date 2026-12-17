export interface V {
  x: number;
  y: number;
}

export const vec = (x: number, y: number): V => ({ x, y });
export const add = (a: V, b: V): V => ({ x: a.x + b.x, y: a.y + b.y });
export const sub = (a: V, b: V): V => ({ x: a.x - b.x, y: a.y - b.y });
export const scale = (a: V, s: number): V => ({ x: a.x * s, y: a.y * s });
export const dot = (a: V, b: V) => a.x * b.x + a.y * b.y;
export const cross = (a: V, b: V) => a.x * b.y - a.y * b.x;
export const len = (a: V) => Math.hypot(a.x, a.y);
export const dist = (a: V, b: V) => Math.hypot(a.x - b.x, a.y - b.y);
export const norm = (a: V): V => {
  const l = len(a);
  return l < 1e-12 ? { x: 0, y: 0 } : { x: a.x / l, y: a.y / l };
};
/** Vektor tegak lurus ke kiri (putar +90°). */
export const left = (a: V): V => ({ x: -a.y, y: a.x });
export const lerp = (a: V, b: V, t: number): V => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
/** Arah dari sudut (derajat, 0 = timur, 90 = utara). */
export const fromAngle = (deg: number): V => {
  const r = (deg * Math.PI) / 180;
  return { x: Math.cos(r), y: Math.sin(r) };
};
export const angleOf = (a: V) => (Math.atan2(a.y, a.x) * 180) / Math.PI;

/** Bulatkan ke 0,01 (cm) dan hindari -0. */
export const round2 = (n: number) => {
  const r = Math.round(n * 100) / 100;
  return r === 0 ? 0 : r;
};
export const roundV = (p: V): V => ({ x: round2(p.x), y: round2(p.y) });
