// State aplikasi: plan + seleksi + undo/redo + simpan otomatis (lewat fungsi simpan proyek aktif).
import type { Plan, Selection } from './types';
import { syncRooms } from '../geometry/rooms';
import { fitLotToBuilding } from '../geometry/outline';

const MAX_HISTORY = 200;

export type Reason = 'plan' | 'selection' | 'project';
type Listener = (reason: Reason) => void;
export type Saver = (plan: Plan) => boolean;

export class Store {
  plan: Plan;
  selection: Selection = null;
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
    this.scheduleSave();
    this.emit('plan');
    this.emit('selection');
  }

  select(sel: Selection) {
    if (JSON.stringify(sel) === JSON.stringify(this.selection)) return;
    this.selection = sel;
    this.emit('selection');
  }

  private validateSelection() {
    const s = this.selection;
    if (!s) return;
    const p = this.plan;
    const ok =
      (s.kind === 'wall' && p.walls.some((w) => w.id === s.id)) ||
      (s.kind === 'node' && p.nodes.some((n) => n.id === s.id)) ||
      (s.kind === 'room' && p.rooms.some((r) => r.id === s.id)) ||
      (s.kind === 'opening' && p.openings.some((o) => o.id === s.id)) ||
      (s.kind === 'furniture' && p.furniture.some((f) => f.id === s.id));
    if (!ok) {
      this.selection = null;
      this.emit('selection');
    }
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
