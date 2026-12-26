import type { ChangeTextSnippet } from "../../../types/git";
import type { SplitRow } from "./split-diff";

export type DiffReveal = ChangeTextSnippet & {
  token: number;
};

const HUNK = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/;

export function unifiedRevealIndex(patch: string, reveal: ChangeTextSnippet): number | null {
  const lines = patch.split("\n");
  let oldLine = 0;
  let newLine = 0;
  let inHunk = false;
  let untracked = false;

  for (let index = 0; index < lines.length; index += 1) {
    const raw = lines[index];
    if (raw.startsWith("# untracked ")) {
      untracked = true;
      inHunk = false;
      newLine = 0;
      continue;
    }
    if (untracked) {
      newLine += 1;
      if (reveal.kind === "untracked" && newLine === reveal.line) {
        return index;
      }
      continue;
    }
    const hunk = HUNK.exec(raw);
    if (hunk) {
      inHunk = true;
      oldLine = Number(hunk[1]);
      newLine = Number(hunk[2]);
      continue;
    }
    if (!inHunk || raw.startsWith("\\")) {
      continue;
    }
    if (raw.startsWith("+") && !raw.startsWith("+++")) {
      if (reveal.kind !== "removed" && newLine === reveal.line) {
        return index;
      }
      newLine += 1;
      continue;
    }
    if (raw.startsWith("-") && !raw.startsWith("---")) {
      if (reveal.kind === "removed" && oldLine === reveal.line) {
        return index;
      }
      oldLine += 1;
      continue;
    }
    oldLine += 1;
    newLine += 1;
  }

  return fallbackIndex(lines, reveal.text);
}

export function splitRevealIndex(rows: SplitRow[], reveal: ChangeTextSnippet): number | null {
  for (let index = 0; index < rows.length; index += 1) {
    const row = rows[index];
    if (row.kind === "meta" || row.kind === "hunk") {
      continue;
    }
    if (reveal.kind === "removed" && row.left?.line === reveal.line) {
      return index;
    }
    if (reveal.kind !== "removed" && row.right?.line === reveal.line) {
      return index;
    }
  }
  const needle = reveal.text.trim();
  if (!needle) {
    return null;
  }
  return rows.findIndex((row) => {
    if (row.kind === "meta" || row.kind === "hunk") {
      return row.text.includes(needle);
    }
    return Boolean(row.left?.text.includes(needle) || row.right?.text.includes(needle));
  });
}

function fallbackIndex(lines: string[], text: string) {
  const needle = text.trim();
  if (!needle) {
    return null;
  }
  const index = lines.findIndex((line) => line.includes(needle) || line.slice(1).includes(needle));
  return index >= 0 ? index : null;
}
