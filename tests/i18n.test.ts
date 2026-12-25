import { afterEach, describe, expect, it } from 'vitest';
import { L, missing, tr, useLang } from '../src/i18n/i18n';
import { EN } from '../src/i18n/en';

afterEach(() => useLang('id'));

describe('bahasa', () => {
  it('Indonesia = teks asli', () => {
    useLang('id');
    expect(tr('Hapus semua')).toBe('Hapus semua');
    expect(L('Halo', 'Hello')).toBe('Halo');
  });

  it('Inggris: cocok persis, spasi tepi dipertahankan', () => {
    useLang('en');
    expect(tr('Hapus semua')).toBe('Delete all');
    expect(tr('  Hapus semua ')).toBe('  Delete all ');
    expect(L('Halo', 'Hello')).toBe('Hello');
  });

  it('pola {x}: angka & nama, nilai yang dikenal ikut diterjemahkan', () => {
    useLang('en');
    expect(tr('3 objek dipilih')).toBe('3 objects selected');
    expect(tr('Jendela dipasang. Atur ukurannya di panel.')).toBe('Window placed. Adjust its size in the panel.');
    expect(tr('Proyek "Rumah Bogor" dibuka.')).toBe('Project "Rumah Bogor" opened.');
    expect(tr('Lembar 2 / 3 · Denah Lantai 1')).toBe('Sheet 2 / 3 · Floor 1 plan');
  });

  it('gabungan dengan pemisah · diterjemahkan per potong', () => {
    useLang('en');
    expect(tr('x 12,5 · y 40 cm · nempel: ujung tembok')).toBe('x 12,5 · y 40 cm · snap: wall end');
  });

  it('teks tak dikenal tetap, dicatat sebagai belum diterjemahkan', () => {
    useLang('en');
    expect(tr('Kalimat yang tidak ada di kamus')).toBe('Kalimat yang tidak ada di kamus');
    expect(missing.has('Kalimat yang tidak ada di kamus')).toBe(true);
    expect(tr('123,5')).toBe('123,5');
  });

  it('kamus: setiap {x} di kunci punya pasangan di terjemahan', () => {
    for (const [k, v] of Object.entries(EN)) {
      const n = (k.match(/\{x\}/g) ?? []).length;
      const m = (v.match(/\{(x|\d)\}/g) ?? []).length;
      expect(m, k).toBe(n);
    }
  });
});
