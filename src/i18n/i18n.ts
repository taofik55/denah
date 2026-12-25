// Bahasa tampilan: Indonesia (sumber) atau Inggris.
//
// Teks UI ditulis dalam Bahasa Indonesia di kode. Saat bahasa Inggris dipilih, teks diterjemahkan
// lewat kamus EN (kunci = teks Indonesia):
// - tr(s): untuk teks yang tidak lewat DOM (PDF, nama bawaan, confirm()).
// - startDomTranslation(): menerjemahkan teks & atribut (title, placeholder, aria-label, alt) di halaman
//   secara otomatis, termasuk yang digambar ulang (panel, toast, dialog, denah SVG).
// Kunci boleh berisi {x} = bagian yang berubah (angka, nama). Teks yang tidak ada di kamus tetap
// tampil apa adanya (Bahasa Indonesia).
import { EN } from './en';

export type Lang = 'id' | 'en';
const KEY = 'denah3d.lang';

function detect(): Lang {
  try {
    const v = localStorage.getItem(KEY);
    if (v === 'id' || v === 'en') return v;
  } catch {
    /* tanpa localStorage (tes / mode privat) */
  }
  if (typeof navigator !== 'undefined' && navigator.language) return navigator.language.toLowerCase().startsWith('id') ? 'id' : 'en';
  return 'id';
}

let lang: Lang = typeof window === 'undefined' ? 'id' : detect();

export const getLang = (): Lang => lang;

/** Ganti bahasa (disimpan di browser). `reload` = muat ulang halaman supaya semua teks ikut berganti. */
export function setLang(l: Lang, reload = true) {
  try {
    localStorage.setItem(KEY, l);
  } catch {
    /* abaikan */
  }
  lang = l;
  cache.clear();
  done.clear();
  patterns = null;
  if (reload && typeof location !== 'undefined') location.reload();
}

/** Hanya untuk tes: pakai bahasa tanpa menyimpan. */
export function useLang(l: Lang) {
  lang = l;
  cache.clear();
  done.clear();
  patterns = null;
}

/** Teks dua bahasa langsung di kode (untuk teks baru seperti halaman awal). */
export const L = (id: string, en: string): string => (lang === 'en' ? en : id);

// ---------------------------------------------------------------- pencocokan

type Pattern = { re: RegExp; en: string; weight: number; dot: boolean };
let patterns: Pattern[] | null = null;
const exact = new Map<string, string>();
const cache = new Map<string, string>();
const MAX_CACHE = 6000;
/** Hasil terjemahan yang sudah dipasang: jangan diterjemahkan/dicatat ulang saat DOM melaporkannya kembali. */
const done = new Set<string>();
/** Teks yang tidak ditemukan di kamus (untuk melengkapi terjemahan; lihat window.__i18nMissing). */
export const missing = new Set<string>();

const norm = (s: string) => s.replace(/\s+/g, ' ').trim();
const escRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function build() {
  patterns = [];
  for (const [k, v] of Object.entries(EN)) {
    const key = norm(k);
    if (!key.includes('{x}')) {
      exact.set(key, v);
      done.add(norm(v));
      continue;
    }
    const parts = key.split('{x}');
    const lit = parts.join('');
    if (!/[A-Za-zÀ-ž]{2}/.test(lit)) continue; // mis. "{x} cm": tidak perlu diterjemahkan
    patterns.push({ re: new RegExp('^' + parts.map(escRe).join('([\\s\\S]*?)') + '$'), en: v, weight: lit.length, dot: lit.includes(' · ') });
  }
  // Pola dengan bagian tetap terpanjang dicoba lebih dulu (lebih spesifik).
  patterns.sort((a, b) => b.weight - a.weight);
}

/** Isi {x} (berurutan) atau {1}, {2}, … (urutan bebas) dengan nilai tertangkap. */
function fill(en: string, vals: string[]): string {
  let i = 0;
  return en.replace(/\{(x|\d)\}/g, (_, k: string) => {
    const v = k === 'x' ? vals[i++] : vals[Number(k) - 1];
    return v === undefined ? '' : translateCore(v, false);
  });
}

function translateCore(core: string, record = true): string {
  if (!patterns) build();
  if (!/[A-Za-z]{2}/.test(core)) return core;
  const hit = exact.get(core);
  if (hit !== undefined) return hit;
  for (const p of patterns!) {
    const m = p.re.exec(core);
    // Pola tanpa " · " tidak boleh menelan gabungan beberapa potong teks (ditangani di bawah).
    if (m && (p.dot || !m.slice(1).some((v) => v.includes(' · ')))) return fill(p.en, m.slice(1));
  }
  // Awalan "+ " (tombol tambah) dan akhiran ukuran " (160×200)" (daftar perabot): terjemahkan intinya.
  const pre = /^([+•\-↑↓←→] )([\s\S]+)$/.exec(core);
  if (pre) {
    const t = translateCore(pre[2], false);
    if (t !== pre[2]) return pre[1] + t;
  }
  const suf = /^([\s\S]+?)( \([\d.,]+ ?× ?[\d.,]+(?: cm)?\))$/.exec(core);
  if (suf) {
    const t = translateCore(suf[1], false);
    if (t !== suf[1]) return t + suf[2];
  }
  // Gabungan beberapa potong teks dengan pemisah " · " (mis. baris status): terjemahkan per potong.
  if (core.includes(' · ')) {
    const parts = core.split(' · ');
    const out = parts.map((x) => (x ? translateCore(x, record) : x));
    if (out.some((x, i) => x !== parts[i])) return out.join(' · ');
  }
  if (record) missing.add(core);
  return core;
}

/** Terjemahkan teks UI (Indonesia) ke bahasa aktif. Spasi di awal/akhir dipertahankan. */
export function tr(s: string): string {
  if (lang === 'id' || !s) return s;
  const c = cache.get(s);
  if (c !== undefined) return c;
  if (!patterns) build();
  const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(s)!;
  const core = norm(m[2]);
  if (done.has(core)) return s;
  const t = core ? translateCore(core) : core;
  const out = t === core ? s : m[1] + t + m[3];
  if (cache.size > MAX_CACHE) cache.clear();
  cache.set(s, out);
  if (out !== s) {
    if (done.size > MAX_CACHE * 3) done.clear();
    done.add(norm(t));
  }
  return out;
}

// ---------------------------------------------------------------- DOM

const ATTRS = ['title', 'placeholder', 'aria-label', 'alt'];
const SKIP = new Set(['SCRIPT', 'STYLE', 'TEXTAREA', 'CODE', 'PRE']);

function skipEl(el: Element | null): boolean {
  for (let e = el; e; e = e.parentElement) {
    if (SKIP.has(e.tagName)) return true;
    if (e.getAttribute('translate') === 'no' || e.classList.contains('notranslate')) return true;
  }
  return false;
}

function translateText(n: Text) {
  const v = n.data;
  if (!v || !/[A-Za-z]{2}/.test(v)) return;
  if (skipEl(n.parentElement)) return;
  const t = tr(v);
  if (t !== v) n.data = t;
}

function translateAttrs(el: Element) {
  for (const a of ATTRS) {
    const v = el.getAttribute(a);
    if (!v) continue;
    const t = tr(v);
    if (t !== v) el.setAttribute(a, t);
  }
}

/** Terjemahkan isi elemen (teks & atribut) sekali. */
export function translateTree(root: Node) {
  if (lang === 'id') return;
  if (root.nodeType === Node.TEXT_NODE) return translateText(root as Text);
  if (root.nodeType !== Node.ELEMENT_NODE && root.nodeType !== Node.DOCUMENT_NODE && root.nodeType !== Node.DOCUMENT_FRAGMENT_NODE) return;
  if (root.nodeType === Node.ELEMENT_NODE) {
    if (skipEl(root as Element)) return;
    translateAttrs(root as Element);
  }
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (n.nodeType === Node.TEXT_NODE) translateText(n as Text);
    else translateAttrs(n as Element);
  }
}

let observer: MutationObserver | null = null;

/**
 * Mulai menerjemahkan halaman otomatis (bila bahasa Inggris): isi sekarang + semua perubahan berikutnya.
 * Juga menerjemahkan pesan confirm()/alert()/prompt() bawaan browser.
 */
export function startDomTranslation() {
  document.documentElement.lang = lang;
  (window as unknown as { __i18nMissing: Set<string> }).__i18nMissing = missing;
  if (lang === 'id' || observer) return;
  const c = window.confirm.bind(window);
  const a = window.alert.bind(window);
  const p = window.prompt.bind(window);
  window.confirm = (m?: string) => c(m === undefined ? m : tr(String(m)));
  window.alert = (m?: string) => a(m === undefined ? m : tr(String(m)));
  window.prompt = (m?: string, d?: string) => p(m === undefined ? m : tr(String(m)), d);
  translateTree(document);
  observer = new MutationObserver((list) => {
    for (const m of list) {
      if (m.type === 'characterData') translateText(m.target as Text);
      else if (m.type === 'attributes') {
        if (m.target.nodeType === Node.ELEMENT_NODE && !skipEl(m.target as Element)) translateAttrs(m.target as Element);
      } else m.addedNodes.forEach((n) => translateTree(n));
    }
  });
  observer.observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
}
