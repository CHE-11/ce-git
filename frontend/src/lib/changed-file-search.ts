import type { FileChange } from "../../../types/git";

export type ChangeSearchMode = "name" | "text";
export type ChangeStatusFilter = "modified" | "deleted" | "new";

const MODE_KEY = "ce-git.changed-files-search-mode";

export function statusBucket(status: string): ChangeStatusFilter {
  if (status === "deleted") {
    return "deleted";
  }
  if (status === "added" || status === "untracked") {
    return "new";
  }
  return "modified";
}

export function fileMatchesStatus(file: FileChange, filters: readonly ChangeStatusFilter[]) {
  return filters.length === 0 || filters.includes(statusBucket(file.status));
}

export function readStoredSearchMode(): ChangeSearchMode {
  try {
    const stored = localStorage.getItem(MODE_KEY);
    if (stored === "text" || stored === "name") {
      return stored;
    }
  } catch {
    // Private mode or a blocked storage API leaves the default mode in place.
  }
  return "name";
}

export function storeSearchMode(mode: ChangeSearchMode) {
  try {
    localStorage.setItem(MODE_KEY, mode);
  } catch {
    // Ignore storage failures.
  }
}

export function searchEmptyCopy(
  query: string,
  mode: ChangeSearchMode,
  filters: readonly ChangeStatusFilter[],
) {
  const scope =
    filters.length === 0
      ? "files"
      : filters.length === 1
        ? `${filters[0]} files`
        : `${filters.slice(0, -1).join(", ")} or ${filters[filters.length - 1]} files`;
  if (!query) {
    return `No ${scope} in this change set.`;
  }
  if (mode === "text") {
    return `No ${scope} contain “${query}” in the change text.`;
  }
  return `No ${scope} match “${query}”.`;
}
