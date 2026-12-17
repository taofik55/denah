let counter = 0;

/** Id pendek acak, misalnya "w_k3j9x2a1". */
export function newId(prefix: string): string {
  counter = (counter + 1) % 1296;
  const rand = Math.random().toString(36).slice(2, 8).padEnd(6, '0');
  return `${prefix}_${rand}${counter.toString(36).padStart(2, '0')}`;
}
