import { File, FileSearch, LoaderCircle, Search, X } from "lucide-react";
import type { KeyboardEvent as ReactKeyboardEvent } from "react";
import { cn } from "../../../lib/cn";
import type { ChangeSearchMode, ChangeStatusFilter } from "../../../lib/changed-file-search";
import { statusMark } from "../../../lib/file-status";
import { Button } from "../../Button";

const STATUS_FILTERS: {
  id: ChangeStatusFilter;
  label: string;
  letter: string;
  color: string;
  active: string;
}[] = [
  {
    id: "modified",
    label: "Modified",
    letter: statusMark("modified").letter,
    color: statusMark("modified").className,
    active: "bg-amber-400/15",
  },
  {
    id: "deleted",
    label: "Deleted",
    letter: statusMark("deleted").letter,
    color: statusMark("deleted").className,
    active: "bg-rose-400/15",
  },
  {
    id: "new",
    label: "Untracked",
    letter: statusMark("untracked").letter,
    color: statusMark("untracked").className,
    active: "bg-lime-400/15",
  },
];

type ChangedFilesSearchProps = {
  query: string;
  mode: ChangeSearchMode;
  filters: readonly ChangeStatusFilter[];
  searching: boolean;
  onQueryChange: (query: string) => void;
  onModeChange: (mode: ChangeSearchMode) => void;
  onToggleFilter: (filter: ChangeStatusFilter) => void;
};

export function ChangedFilesSearch({
  query,
  mode,
  filters,
  searching,
  onQueryChange,
  onModeChange,
  onToggleFilter,
}: ChangedFilesSearchProps) {
  const placeholder = mode === "text" ? "Search change text" : "Search file names";

  function onKeyDown(event: ReactKeyboardEvent<HTMLInputElement>) {
    if (event.key !== "Escape" || !query) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    onQueryChange("");
  }

  return (
    <form
      id="changed-files-search"
      className="flex flex-wrap items-center gap-1 border-b border-zinc-800 px-1.5 py-1.5"
      onSubmit={(event) => event.preventDefault()}
    >
      {searching ? (
        <LoaderCircle
          id="changed-files-search-icon"
          className="size-3.5 shrink-0 animate-spin text-sky-400"
        />
      ) : mode === "text" ? (
        <FileSearch id="changed-files-search-icon" className="size-3.5 shrink-0 text-zinc-500" />
      ) : (
        <Search id="changed-files-search-icon" className="size-3.5 shrink-0 text-zinc-500" />
      )}
      <input
        id="changed-files-search-input"
        type="text"
        value={query}
        onChange={(event) => onQueryChange(event.target.value)}
        onKeyDown={onKeyDown}
        placeholder={placeholder}
        aria-label={placeholder}
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="off"
        spellCheck={false}
        className="h-7 min-w-[4.5rem] flex-1 bg-transparent text-xs text-zinc-100 outline-none placeholder:text-zinc-600"
      />
      {query ? (
        <Button
          id="changed-files-search-clear"
          variant="ghost"
          size="xs"
          className="h-6 px-1"
          title="Clear search"
          aria-label="Clear search"
          onClick={() => onQueryChange("")}
        >
          <X id="changed-files-search-clear-icon" className="size-3.5" />
        </Button>
      ) : null}
      <div id="changed-files-search-filters" className="ml-auto flex shrink-0 items-center gap-0.5">
        {STATUS_FILTERS.map((filter) => {
          const pressed = filters.includes(filter.id);
          return (
            <button
              id={`changed-files-filter-${filter.id}`}
              key={filter.id}
              type="button"
              title={pressed ? `Showing ${filter.label.toLowerCase()} files` : `Filter ${filter.label.toLowerCase()} files`}
              aria-label={`Filter ${filter.label.toLowerCase()} files`}
              aria-pressed={pressed}
              onClick={() => onToggleFilter(filter.id)}
              className={cn(
                "inline-flex size-6 items-center justify-center rounded-md transition-colors hover:bg-zinc-800",
                pressed && filter.active,
              )}
            >
              <span
                id={`changed-files-filter-${filter.id}-letter`}
                className={cn("text-[10px] font-semibold", filter.color)}
              >
                {filter.letter}
              </span>
            </button>
          );
        })}
        <span id="changed-files-search-mode-divider" className="mx-0.5 h-4 w-px bg-zinc-700" />
        <button
          id="changed-files-search-mode-name"
          type="button"
          title="Search file names"
          aria-label="Search file names"
          aria-pressed={mode === "name"}
          onClick={() => onModeChange("name")}
          className={cn(
            "inline-flex size-6 items-center justify-center rounded-md transition-colors",
            mode === "name"
              ? "bg-sky-400/15 text-sky-200"
              : "text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200",
          )}
        >
          <File id="changed-files-search-mode-name-icon" className="size-3.5" />
        </button>
        <button
          id="changed-files-search-mode-text"
          type="button"
          title="Search change text"
          aria-label="Search change text"
          aria-pressed={mode === "text"}
          onClick={() => onModeChange("text")}
          className={cn(
            "inline-flex size-6 items-center justify-center rounded-md transition-colors",
            mode === "text"
              ? "bg-sky-400/15 text-sky-200"
              : "text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200",
          )}
        >
          <FileSearch id="changed-files-search-mode-text-icon" className="size-3.5" />
        </button>
      </div>
    </form>
  );
}

export function HighlightMatch({
  id,
  text,
  query,
  className,
}: {
  id: string;
  text: string;
  query: string;
  className?: string;
}) {
  const needle = query.trim();
  if (!needle) {
    return (
      <span id={id} className={className}>
        {text}
      </span>
    );
  }
  const lower = text.toLowerCase();
  const find = needle.toLowerCase();
  const parts: { text: string; hit: boolean }[] = [];
  let start = 0;
  while (start < text.length) {
    const index = lower.indexOf(find, start);
    if (index < 0) {
      parts.push({ text: text.slice(start), hit: false });
      break;
    }
    if (index > start) {
      parts.push({ text: text.slice(start, index), hit: false });
    }
    parts.push({ text: text.slice(index, index + needle.length), hit: true });
    start = index + needle.length;
  }
  return (
    <span id={id} className={className}>
      {parts.map((part, index) =>
        part.hit ? (
          <mark
            id={`${id}-hit-${index}`}
            key={`${id}-hit-${index}`}
            className="rounded-sm bg-sky-400/30 text-inherit"
          >
            {part.text}
          </mark>
        ) : (
          <span id={`${id}-part-${index}`} key={`${id}-part-${index}`}>
            {part.text}
          </span>
        ),
      )}
    </span>
  );
}
