// Each tick can start one local batch and one remote batch. A fetch can launch
// several helper processes of its own, especially on Windows.
export const LOCAL_BATCH_SIZE = 4;
export const FETCH_BATCH_SIZE = 2;

export const FOCUSED = { tick: 5_000, details: 30_000, tree: 60_000, remote: 300_000 };
export const BACKGROUND = { tick: 20_000, details: 120_000, tree: 180_000, remote: 900_000 };

export type DetailSnapshot = { key: string; at: number };

export function activeCheck(previous: DetailSnapshot | null, key: string, dirty: boolean, interval: number, resumed: boolean) {
  if (resumed || !previous || previous.key !== key || Date.now() - previous.at >= interval) {
    return "all";
  }
  // Edits to an already dirty file can leave every status count unchanged.
  return dirty ? "diff" : "none";
}

/** Drain one pass over the workspace across ticks. Only start the cooldown
 * after the last batch settles, even if a fetch outlasts the interval. */
export class RefreshQueue {
  private pending: string[] = [];
  private finishedAt: number | null = Date.now();

  due(interval: number) {
    return this.pending.length === 0 && this.finishedAt !== null && Date.now() - this.finishedAt >= interval;
  }

  reset(paths: readonly string[] = [], first: string | null = null) {
    this.pending = [...paths];
    const index = first ? this.pending.indexOf(first) : -1;
    if (first && index > 0) {
      this.pending.splice(index, 1);
      this.pending.unshift(first);
    }
    this.finishedAt = Date.now();
  }

  take(visible: readonly string[], limit: number, active?: string) {
    const batch = active ? [active] : [];
    if (this.pending.length) {
      const current = new Set(visible);
      this.pending = this.pending.filter((path) => path !== active && current.has(path));
      batch.push(...this.pending.splice(0, limit - batch.length));
      this.finishedAt = null;
    }
    return batch;
  }

  finishBatch() {
    if (!this.pending.length && this.finishedAt === null) {
      this.finishedAt = Date.now();
    }
  }
}
