// State aplikasi: plan + seleksi + undo/redo + simpan otomatis (lewat fungsi simpan proyek aktif).
import type { Plan, Selection } from './types';
import { syncRooms } from '../geometry/rooms';
import { fitLotToBuilding } from '../geometry/outline';

const MAX_HISTORY = 200;

export type Reason = 'plan' | 'selection' | 'project';
export type Picked = Exclude<Selection, null>;
const same = (a: Selection, b: Selection) => !!a && !!b && a.kind === b.kind && a.id === b.id;
/** Jenis objek yang bisa dipilih bersama (Shift+klik) dan digeser sekaligus. */
export const MULTI_KINDS = new Set<Picked['kind']>(['opening', 'furniture']);
type Listener = (reason: Reason) => void;
export type Saver = (plan: Plan) => boolean;

export class Store {
  plan: Plan;
  selection: Selection = null;
  /** Objek tambahan yang ikut terpilih (Shift+klik), selain `selection` (pilihan utama). */
  extra: Picked[] = [];
  private past: string[] = [];
  private future: string[] = [];
  private listeners = new Set<Listener>();
  private transient: string | null = null;
  private saveTimer = 0;
  lastSaved: Date | null = null;

  constructor(plan: Plan, private saver: Saver) {
    this.plan = plan;
  }

  /** Ganti proyek: plan baru, riwayat undo dikosongkan, simpan ke tempat baru. */
  load(plan: Plan, saver: Saver) {
    clearTimeout(this.saveTimer);
    this.plan = plan;
    this.saver = saver;
    this.past = [];
    this.future = [];
    this.transient = null;
    this.selection = null;
    this.extra = [];
    this.emit('project');
    this.emit('plan');
    this.emit('selection');
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(reason: Reason) {
    for (const fn of this.listeners) fn(reason);
  }

  /** Sedang ada perubahan sementara (seret)? */
  get busy() {
    return this.transient != null;
  }

  get canUndo() {
    return this.past.length > 0;
  }
  get canRedo() {
    return this.future.length > 0;
  }

  /**
   * Ubah plan dalam satu langkah undo. Bila fn mengembalikan string (pesan kesalahan),
   * perubahan dibatalkan dan pesan dikembalikan.
   */
  commit(fn: (p: Plan) => void | string | null): string | null {
    const snap = JSON.stringify(this.plan);
    let res: void | string | null;
    try {
      res = fn(this.plan);
    } catch (e) {
      this.plan = JSON.parse(snap);
      console.error(e);
      return e instanceof Error ? e.message : String(e);
    }
    if (typeof res === 'string') {
      this.plan = JSON.parse(snap);
      return res;
    }
    this.finish(snap);
    return null;
  }

  private finish(snap: string) {
    syncRooms(this.plan);
    // Kavling mengikuti bangunan (bila diaktifkan).
    if (this.plan.lot.follow) fitLotToBuilding(this.plan, this.plan.lot.follow.margin);
    if (JSON.stringify(this.plan) === snap) {
      this.emit('plan');
      return;
    }
    this.past.push(snap);
    if (this.past.length > MAX_HISTORY) this.past.shift();
    this.future = [];
    this.plan.meta.updated = new Date().toISOString();
    this.validateSelection();
    this.scheduleSave();
    this.emit('plan');
  }

  /** Mulai perubahan beruntun (mis. seret titik) yang nanti jadi satu langkah undo. */
  beginTransient() {
    if (this.transient == null) this.transient = JSON.stringify(this.plan);
  }
  updateTransient(fn: (p: Plan) => void) {
    fn(this.plan);
    this.emit('plan');
  }
  endTransient(fn?: (p: Plan) => void) {
    const snap = this.transient;
    this.transient = null;
    if (snap == null) return;
    fn?.(this.plan);
    this.finish(snap);
  }
  cancelTransient() {
    if (this.transient == null) return;
    this.plan = JSON.parse(this.transient);
    this.transient = null;
    this.emit('plan');
  }

  undo() {
    const prev = this.past.pop();
    if (!prev) return;
    this.future.push(JSON.stringify(this.plan));
    this.plan = JSON.parse(prev);
    this.validateSelection();
    this.scheduleSave();
    this.emit('plan');
  }

  redo() {
    const next = this.future.pop();
    if (!next) return;
    this.past.push(JSON.stringify(this.plan));
    this.plan = JSON.parse(next);
    this.validateSelection();
    this.scheduleSave();
    this.emit('plan');
  }

  /** Ganti seluruh plan (impor / muat contoh). Tetap bisa di-undo. */
  replace(plan: Plan) {
    this.past.push(JSON.stringify(this.plan));
    this.future = [];
    this.plan = plan;
    this.selection = null;
    this.extra = [];
    this.scheduleSave();
    this.emit('plan');
    this.emit('selection');
  }

  select(sel: Selection) {
    if (JSON.stringify(sel) === JSON.stringify(this.selection) && !this.extra.length) return;
    this.selection = sel;
    this.extra = [];
    this.emit('selection');
  }

  /** Semua objek terpilih: pilihan utama lalu tambahan. */
  get picked(): Picked[] {
    return this.selection ? [this.selection, ...this.extra] : [];
  }

  isSelected(s: Selection): boolean {
    return same(s, this.selection) || this.extra.some((x) => same(x, s));
  }

  /**
   * Shift+klik: tambahkan objek ke pilihan, atau lepaskan bila sudah terpilih. Hanya untuk
   * bukaan & perabot; objek lain (atau pilihan utama jenis lain) diganti seperti klik biasa.
   * Kembalikan false bila objek tidak bisa dipilih bersama.
   */
  toggle(sel: Picked): boolean {
    const cur = this.selection;
    if (!MULTI_KINDS.has(sel.kind) || (cur && !MULTI_KINDS.has(cur.kind))) {
      this.select(sel);
      return false;
    }
    if (!cur) this.selection = sel;
    else if (same(cur, sel)) {
      // Lepas pilihan utama: tambahan pertama naik jadi utama.
      this.selection = this.extra.shift() ?? null;
    } else if (this.extra.some((x) => same(x, sel))) this.extra = this.extra.filter((x) => !same(x, sel));
    else this.extra = [...this.extra, sel];
    this.emit('selection');
    return true;
  }

  private exists(s: Picked): boolean {
    const p = this.plan;
    return (
      (s.kind === 'wall' && p.walls.some((w) => w.id === s.id)) ||
      (s.kind === 'node' && p.nodes.some((n) => n.id === s.id)) ||
      (s.kind === 'room' && p.rooms.some((r) => r.id === s.id)) ||
      (s.kind === 'opening' && p.openings.some((o) => o.id === s.id)) ||
      (s.kind === 'furniture' && p.furniture.some((f) => f.id === s.id))
    );
  }

  private validateSelection() {
    const all = this.picked;
    if (!all.length) return;
    const ok = all.filter((s) => this.exists(s));
    if (ok.length === all.length) return;
    this.selection = ok[0] ?? null;
    this.extra = ok.slice(1);
    this.emit('selection');
  }

  private scheduleSave() {
    clearTimeout(this.saveTimer);
    this.saveTimer = window.setTimeout(() => this.saveNow(), 400);
  }

  saveNow() {
    clearTimeout(this.saveTimer);
    if (this.saver(this.plan)) this.lastSaved = new Date();
  }
}
