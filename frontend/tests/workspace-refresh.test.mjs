import assert from "node:assert/strict";
import test from "node:test";
import {
  activeCheck, BACKGROUND, FETCH_BATCH_SIZE, FOCUSED, LOCAL_BATCH_SIZE, RefreshQueue,
} from "../src/lib/workspace-refresh.ts";

const paths = Array.from({ length: 46 }, (_, i) => "repo-" + i);

test("automatic fetch prioritizes the active repo and visits all 46 once, two at a time", () => {
  const queue = new RefreshQueue();
  queue.reset(paths, paths.at(-1));
  const visited = [];
  for (let i = 0; i < 23; i++) {
    const batch = queue.take(paths, FETCH_BATCH_SIZE);
    assert.equal(batch.length, 2);
    visited.push(...batch);
    queue.finishBatch();
  }
  assert.equal(visited[0], paths.at(-1));
  assert.deepEqual(new Set(visited), new Set(paths));
  assert.deepEqual(queue.take(paths, FETCH_BATCH_SIZE), []);
});

test("a slow fetch waits a full interval after completion, including while unfocused", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 0 });
  const queue = new RefreshQueue();
  queue.reset(["a"]);
  queue.take(["a"], FETCH_BATCH_SIZE);
  t.mock.timers.tick(BACKGROUND.remote * 2);
  assert.equal(queue.due(FOCUSED.remote), false);
  queue.finishBatch();
  t.mock.timers.tick(FOCUSED.remote);
  assert.equal(queue.due(FOCUSED.remote), true);
  assert.equal(queue.due(BACKGROUND.remote), false);
  t.mock.timers.tick(BACKGROUND.remote - FOCUSED.remote);
  assert.equal(queue.due(BACKGROUND.remote), true);
});

test("local batches keep room for selection changes and skip removed repos", () => {
  const queue = new RefreshQueue();
  queue.reset(paths);
  assert.deepEqual(queue.take(paths, LOCAL_BATCH_SIZE, paths[4]), [paths[4], ...paths.slice(0, 3)]);
  queue.finishBatch();
  const remaining = paths.slice(5);
  assert.deepEqual(queue.take(remaining, LOCAL_BATCH_SIZE, paths[6]), [paths[6], paths[5], paths[7], paths[8]]);
  queue.finishBatch();
  queue.reset(); // A manual refresh supersedes pending checks.
  assert.deepEqual(queue.take(remaining, LOCAL_BATCH_SIZE), []);
});

test("checking the active repo alone does not postpone a workspace pass", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 0 });
  const queue = new RefreshQueue();
  for (let time = 0; time < BACKGROUND.tree; time += BACKGROUND.tick) {
    assert.deepEqual(queue.take(paths, LOCAL_BATCH_SIZE, paths[0]), [paths[0]]);
    queue.finishBatch();
    t.mock.timers.tick(BACKGROUND.tick);
  }
  assert.equal(queue.due(BACKGROUND.tree), true);
});

test("idle checks skip clean diffs but see same-count edits, clean transitions and focus changes", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 0 });
  const clean = { key: "clean", at: 0 };
  const dirty = { key: "dirty", at: 0 };
  assert.equal(activeCheck(clean, "clean", false, FOCUSED.details, false), "none");
  assert.equal(activeCheck(dirty, "dirty", true, FOCUSED.details, false), "diff");
  assert.equal(activeCheck(dirty, "clean", false, FOCUSED.details, false), "all");
  assert.equal(activeCheck(clean, "clean", false, FOCUSED.details, true), "all");
  t.mock.timers.tick(FOCUSED.details);
  assert.equal(activeCheck(clean, "clean", false, FOCUSED.details, false), "all");
  assert.equal(activeCheck(clean, "clean", false, BACKGROUND.details, false), "none");
});
