import type { Setlist, SetlistItem } from "../services/setlistsService";
import type { Song } from "../services/songsService";
import type { SheetMusic } from "../services/songSheetMusicService";
import { applyPlayNextOp, type PlayNextWriteOp } from "../utils/playNext";
import type { PerformanceRows } from "./performanceDataSource";

/**
 * Play next's picks for one performance (docs/specs/perform-play-next.md
 * §1 #6–#7, §3.4). Plain TS, unit-tested; `useSetlistPerformanceData` owns
 * one per target.
 *
 * A pick shows at once: `overlay(rows)` applies every pick not saved yet on
 * top of the session's rows (and supplies the songs and sheet music the
 * session does not have yet). Picks are written one at a time, in order, with
 * a conditional write; a conflict re-reads the setlist and re-applies the
 * operation once. A saved pick is committed to the session, which emits the
 * saved setlist; the overlay re-applying it changes nothing (ops are
 * idempotent). A failed write stops the queue: the picks stay applied on this
 * device and `retry()` writes them.
 */

export type PlayNextWriteStatus = "idle" | "saving" | "failed";

export interface PlayNextControllerDeps {
  /** The session's current setlist (without the overlay), or null before load. */
  getBaseSetlist: () => Setlist | null;
  /** Conditional write of `items` against `base.updated_at`; rejects with a conflict error when it changed. */
  write: (base: Setlist, items: SetlistItem[]) => Promise<Setlist>;
  isConflict: (error: unknown) => boolean;
  /** Fresh setlist row after a conflict. */
  reread: (setlistId: string) => Promise<Setlist>;
  /** Hands a saved setlist to the session (it emits it). */
  commit: (saved: Setlist) => void | Promise<void>;
  /** Sheet music of a song added from the library; a failure only logs. */
  loadSheetMusic: (songId: string) => Promise<SheetMusic[]>;
}

function sortedItems(setlist: Setlist): SetlistItem[] {
  return [...(setlist.songs || [])].sort((a, b) => a.position - b.position);
}

export class PlayNextController {
  private pending: PlayNextWriteOp[] = [];
  private extraSongs: Record<string, Song> = {};
  private extraSheetMusic: Record<string, SheetMusic[]> = {};
  /**
   * Sheet music reloaded after the session read it (a copy from another band
   * finished): wins over the rows' list as long as that list is the one the
   * rows had at reload time (an upload since then replaces it, and wins).
   */
  private reloadedOver = new Map<string, SheetMusic[] | undefined>();
  private status: PlayNextWriteStatus = "idle";
  private running: Promise<void> | null = null;
  private disposed = false;
  private version = 0;
  private readonly listeners = new Set<() => void>();
  private readonly deps: PlayNextControllerDeps;

  // overlay() memo: same rows + same version → same object.
  private memoRows: PerformanceRows | null = null;
  private memoVersion = -1;
  private memoOut: PerformanceRows | null = null;
  private memoSetlistBase: Setlist | null = null;
  private memoSetlistVersion = -1;
  private memoSetlistOut: Setlist | null = null;

  constructor(deps: PlayNextControllerDeps) {
    this.deps = deps;
  }

  getStatus(): PlayNextWriteStatus {
    return this.status;
  }

  /** Picks applied on this device and not saved yet. */
  getPendingCount(): number {
    return this.pending.length;
  }

  /** Bumped on every change the overlay depends on. */
  getVersion(): number {
    return this.version;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /**
   * Applies `op` now (through `overlay`) and queues its write. `song`: the
   * library row of an inserted song, so it renders before any read.
   */
  pick(op: PlayNextWriteOp, song?: Song): void {
    if (this.disposed) return;
    if (song && op.type === "insert") {
      if (!this.extraSongs[song.id]) this.extraSongs = { ...this.extraSongs, [song.id]: song };
      if (!this.extraSheetMusic[song.id]) this.loadSheetMusicFor(song.id);
    }
    this.pending = [...this.pending, op];
    this.changed();
    void this.run();
  }

  /**
   * Reads a song's sheet music again (the PDFs copied from another band have
   * arrived) and shows it, even when the session already has a list for it.
   */
  reloadSheetMusic(songId: string): void {
    if (this.disposed) return;
    const before = this.memoRows?.sheetMusicBySongId[songId];
    this.loadSheetMusicFor(songId, () => this.reloadedOver.set(songId, before));
  }

  /** After a failed write: writes the picks still pending. */
  retry(): void {
    if (this.status !== "failed" || this.disposed) return;
    void this.run();
  }

  /** `rows` with the pending picks applied and the songs they need. Memoized per (rows, version). */
  overlay(rows: PerformanceRows): PerformanceRows {
    if (rows === this.memoRows && this.version === this.memoVersion && this.memoOut) return this.memoOut;
    this.memoRows = rows;
    this.memoVersion = this.version;
    this.memoOut = this.computeOverlay(rows);
    return this.memoOut;
  }

  dispose(): void {
    this.disposed = true;
    this.listeners.clear();
  }

  private computeOverlay(rows: PerformanceRows): PerformanceRows {
    const setlist = this.overlaySetlist(rows.setlist);

    const missingSongs = Object.keys(this.extraSongs).filter((id) => !(id in rows.songsById));
    const songsById =
      missingSongs.length === 0
        ? rows.songsById
        : { ...rows.songsById, ...Object.fromEntries(missingSongs.map((id) => [id, this.extraSongs[id]])) };

    const missingSheetMusic = Object.keys(this.extraSheetMusic).filter(
      (id) =>
        !(id in rows.sheetMusicBySongId) ||
        (this.reloadedOver.has(id) && this.reloadedOver.get(id) === rows.sheetMusicBySongId[id])
    );
    const sheetMusicBySongId =
      missingSheetMusic.length === 0
        ? rows.sheetMusicBySongId
        : {
            ...rows.sheetMusicBySongId,
            ...Object.fromEntries(missingSheetMusic.map((id) => [id, this.extraSheetMusic[id]])),
          };

    if (setlist === rows.setlist && songsById === rows.songsById && sheetMusicBySongId === rows.sheetMusicBySongId) return rows;
    return { ...rows, setlist, songsById, sheetMusicBySongId };
  }

  private overlaySetlist(base: Setlist): Setlist {
    if (base === this.memoSetlistBase && this.version === this.memoSetlistVersion && this.memoSetlistOut) {
      return this.memoSetlistOut;
    }
    let out = base;
    if (this.pending.length > 0) {
      const sorted = sortedItems(base);
      let items = sorted;
      for (const op of this.pending) items = applyPlayNextOp(items, op);
      if (items !== sorted) out = { ...base, songs: items };
    }
    this.memoSetlistBase = base;
    this.memoSetlistVersion = this.version;
    this.memoSetlistOut = out;
    return out;
  }

  private loadSheetMusicFor(songId: string, onLoaded?: () => void): void {
    this.deps
      .loadSheetMusic(songId)
      .then((list) => {
        if (this.disposed) return;
        onLoaded?.();
        this.extraSheetMusic = { ...this.extraSheetMusic, [songId]: list };
        this.changed();
      })
      .catch((error) => {
        console.warn("Sheet music of the added song not loaded:", error);
      });
  }

  private changed(): void {
    this.version += 1;
    for (const listener of this.listeners) listener();
  }

  private setStatus(status: PlayNextWriteStatus): void {
    if (this.status === status) return;
    this.status = status;
    this.changed();
  }

  private run(): Promise<void> {
    if (this.running) return this.running;
    this.setStatus("saving");
    this.running = (async () => {
      while (this.pending.length > 0 && !this.disposed) {
        await this.writeOne(this.pending[0]);
        if (this.disposed) return;
        this.pending = this.pending.slice(1);
        this.changed();
      }
    })()
      .then(
        () => this.setStatus("idle"),
        (error) => {
          console.warn("Play next not saved; kept on this device:", error);
          this.setStatus("failed");
        }
      )
      .finally(() => {
        this.running = null;
      });
    return this.running;
  }

  private async writeOne(op: PlayNextWriteOp): Promise<void> {
    let base = this.deps.getBaseSetlist();
    if (!base) throw new Error("Performance data not loaded");
    for (let attempt = 0; ; attempt++) {
      const sorted = sortedItems(base);
      const items = applyPlayNextOp(sorted, op);
      try {
        // Already there (another device made the same pick): nothing to write.
        const saved = items === sorted ? base : await this.deps.write(base, items);
        if (this.disposed) return;
        await this.deps.commit(saved);
        return;
      } catch (error) {
        if (attempt > 0 || !this.deps.isConflict(error)) throw error;
        base = await this.deps.reread(base.id);
        if (this.disposed) return;
      }
    }
  }
}
