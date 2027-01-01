import Fuse from "fuse.js";
import { ChevronDown, Undo2 } from "lucide-react";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import type { ChangeTextHit, ChangeTextSnippet, FileChange, StashEntry, StashFile } from "../../../../../types/git";
import {
  fileMatchesStatus,
  readStoredSearchMode,
  searchEmptyCopy,
  storeSearchMode,
  type ChangeSearchMode,
  type ChangeStatusFilter,
} from "../../../lib/changed-file-search";
import { cn } from "../../../lib/cn";
import { fileOpenMode, type EditorId } from "../../../lib/editors";
import { statusMark } from "../../../lib/file-status";
import { searchChangeText, type ChangeOpenMode, type IgnoreKind } from "../../../lib/git-client";
import { domId, messageOf } from "../../../lib/tree";
import { Button } from "../../Button";
import { ActionConfirmDialog } from "../../Dialogs/ActionConfirmDialog";
import { StashChangesDialog } from "../../Dialogs/StashChangesDialog";
import { ChangedFileContextMenu } from "./ChangedFileContextMenu";
import { ChangedFilesSearch, HighlightMatch } from "./ChangedFilesSearch";
import { StashList } from "./StashList";

export type ChangeFileHandlers = {
  discard: (files: FileChange[]) => void;
  ignore: (kind: IgnoreKind, target: string) => void;
  ignoreFiles: (paths: string[]) => void;
  reveal: (relativePath: string) => void;
  open: (relativePath: string, mode: ChangeOpenMode) => void;
  stash: (paths: string[], message: string) => void;
  reportError: (message: string) => void;
};

const DEFAULT_WIDTH = 256;
const MIN_WIDTH = 160;
const MAX_WIDTH = 960;
const WIDTH_KEY = "ce-git.changed-files-width";

function panelLimit() {
  return Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, Math.floor(window.innerWidth * 0.55)));
}

function clampWidth(width: number) {
  return Math.min(panelLimit(), Math.max(MIN_WIDTH, Math.round(width)));
}

function readStoredWidth() {
  try {
    const raw = localStorage.getItem(WIDTH_KEY);
    if (raw === null) return DEFAULT_WIDTH;
    const stored = Number(raw);
    if (Number.isFinite(stored)) return clampWidth(stored);
  } catch {
    // Private mode or a blocked storage API leaves the default width in place.
  }
  return DEFAULT_WIDTH;
}

function storeWidth(width: number) {
  try {
    localStorage.setItem(WIDTH_KEY, String(width));
  } catch {
    // Ignore storage failures.
  }
}

type ChangedFilesProps = {
  repoPath: string;
  files: FileChange[];
  selectedPath: string | null;
  focusPath: string | null;
  onFocusHandled: () => void;
  busy: boolean;
  handlers: ChangeFileHandlers;
  menuEditors: readonly EditorId[];
  stashes: StashEntry[];
  selectedStashId: string | null;
  stashFiles: StashFile[];
  stashFilesLoading: boolean;
  selectedStashPath: string | null;
  onSelect: (path: string, reveal?: ChangeTextSnippet) => void;
  onShowFile: () => void;
  onSelectStash: (id: string) => void;
  onSelectStashFile: (path: string) => void;
  onRestoreStash: (id: string) => void;
  onApplyStash: (id: string) => void;
  onDropStash: (id: string) => void;
  onRestoreAllStashes: () => void;
  onDropAllStashes: () => void;
};

type FileMenu = {
  file: FileChange;
  targets: FileChange[];
  x: number;
  y: number;
};

function removesOnDiscard(file: FileChange) {
  return file.status === "untracked" || file.status === "added";
}

function discardCopy(files: FileChange[]) {
  const file = files[0];
  if (!file) {
    return "";
  }
  if (files.length === 1) {
    if (removesOnDiscard(file)) {
      return `Discard ${file.path}? The file will be deleted from disk.`;
    }
    return `Discard ${file.path}? Your changes will be replaced with the last committed version.`;
  }
  const removes = files.filter(removesOnDiscard).length;
  if (removes === files.length) {
    return `Discard ${files.length} files? They will be deleted from disk.`;
  }
  if (removes === 0) {
    return `Discard ${files.length} files? Your changes will be replaced with the last committed version.`;
  }
  const noun = removes === 1 ? "file is" : "files are";
  return `Discard ${files.length} files? Committed files are restored, and ${removes} new ${noun} deleted from disk.`;
}

function stashPathList(files: FileChange[]) {
  const paths: string[] = [];
  for (const file of files) {
    if (!paths.includes(file.path)) {
      paths.push(file.path);
    }
    if (file.previousPath && !paths.includes(file.previousPath)) {
      paths.push(file.previousPath);
    }
  }
  return paths;
}

function fileName(path: string) {
  return path.split(/[/\\]/).pop() ?? path;
}

function fileDir(path: string) {
  return path.slice(0, path.length - fileName(path).length);
}

export function ChangedFiles({
  repoPath,
  files,
  selectedPath,
  focusPath,
  onFocusHandled,
  busy,
  handlers,
  menuEditors,
  stashes,
  selectedStashId,
  stashFiles,
  stashFilesLoading,
  selectedStashPath,
  onSelect,
  onShowFile,
  onSelectStash,
  onSelectStashFile,
  onRestoreStash,
  onApplyStash,
  onDropStash,
  onRestoreAllStashes,
  onDropAllStashes,
}: ChangedFilesProps) {
  const [width, setWidth] = useState(readStoredWidth);
  const [dragging, setDragging] = useState(false);
  const [menu, setMenu] = useState<FileMenu | null>(null);
  const [discarding, setDiscarding] = useState<{
    repo: string;
    targets: FileChange[];
    all: boolean;
  } | null>(null);
  const [stashing, setStashing] = useState<FileChange[] | null>(null);
  const [selectedPaths, setSelectedPaths] = useState<string[]>([]);
  const [changesOpen, setChangesOpen] = useState(true);
  const [stashesOpen, setStashesOpen] = useState(true);
  const anchorRef = useRef<string | null>(null);
  const selectedPathsRef = useRef(selectedPaths);
  selectedPathsRef.current = selectedPaths;
  const [query, setQuery] = useState("");
  const [searchMode, setSearchMode] = useState<ChangeSearchMode>(readStoredSearchMode);
  const [statusFilters, setStatusFilters] = useState<ChangeStatusFilter[]>([]);
  const [textHits, setTextHits] = useState<ChangeTextHit[] | null>(null);
  const [textResultQuery, setTextResultQuery] = useState("");
  const [textSearching, setTextSearching] = useState(false);
  const [textError, setTextError] = useState<string | null>(null);
  const [textTruncated, setTextTruncated] = useState(false);
  const textSearchId = useRef(0);
  const searchQuery = query.trim();
  const filesKey = files.map((file) => `${file.status}:${file.staged}:${file.path}`).join("|");
  const statusFiles = useMemo(
    () => files.filter((file) => fileMatchesStatus(file, statusFilters)),
    [files, statusFilters],
  );
  const textReady = searchMode === "text" && textResultQuery === searchQuery && textHits !== null;
  const hitsByPath = useMemo(() => {
    const map = new Map<string, ChangeTextHit>();
    if (!textReady) {
      return map;
    }
    for (const hit of textHits ?? []) {
      map.set(hit.path, hit);
    }
    return map;
  }, [textHits, textReady]);
  const visibleFiles = useMemo(() => {
    if (!searchQuery) {
      return statusFiles;
    }
    if (searchMode === "text") {
      if (!textReady) {
        return [];
      }
      return statusFiles.filter((file) => hitsByPath.has(file.path));
    }
    const fuse = new Fuse(
      statusFiles.map((file) => ({
        file,
        name: fileName(file.path),
        path: file.path,
        previousPath: file.previousPath ?? "",
        status: file.status,
      })),
      {
        keys: [
          { name: "name", weight: 0.6 },
          { name: "path", weight: 0.25 },
          { name: "previousPath", weight: 0.1 },
          { name: "status", weight: 0.05 },
        ],
        threshold: 0.35,
        ignoreLocation: true,
      },
    );
    return fuse.search(searchQuery).map((result) => result.item.file);
  }, [hitsByPath, searchMode, searchQuery, statusFiles, textReady]);
  const filtering = Boolean(searchQuery) || statusFilters.length > 0;
  const widthRef = useRef(width);
  const dragStart = useRef<{ x: number; width: number } | null>(null);
  const moved = useRef(false);
  widthRef.current = width;

  useEffect(() => {
    setQuery("");
    setStatusFilters([]);
    setTextHits(null);
    setTextResultQuery("");
    setTextError(null);
    setTextTruncated(false);
    setDiscarding(null);
    setMenu(null);
    setSelectedPaths([]);
    anchorRef.current = null;
  }, [repoPath]);

  useEffect(() => {
    if (!focusPath) return;
    const file = files.find((item) => item.path === focusPath);
    if (!file) {
      handlers.reportError(`${focusPath} is no longer in the changed files.`);
      onFocusHandled();
      return;
    }
    if (!changesOpen) setChangesOpen(true);
    if (textError || !visibleFiles.includes(file)) {
      setQuery("");
      setStatusFilters([]);
      setTextError(null);
      return;
    }
    if (!changesOpen) return;

    anchorRef.current = file.path;
    setSelectedPaths([file.path]);
    onShowFile();
    onSelect(file.path);
    const row = document.getElementById(domId("changed-file", `${file.status}-${file.path}`));
    row?.focus({ preventScroll: true });
    row?.scrollIntoView({ block: "nearest" });
    onFocusHandled();
  }, [focusPath, files, visibleFiles, changesOpen, textError, handlers, onShowFile, onSelect, onFocusHandled]);

  useEffect(() => {
    if (searchMode !== "text" || !searchQuery) {
      textSearchId.current += 1;
      setTextHits(null);
      setTextResultQuery("");
      setTextSearching(false);
      setTextError(null);
      setTextTruncated(false);
      return;
    }
    const request = textSearchId.current + 1;
    textSearchId.current = request;
    setTextSearching(true);
    setTextResultQuery("");
    const timer = window.setTimeout(() => {
      void searchChangeText(repoPath, searchQuery)
        .then((result) => {
          if (textSearchId.current !== request) {
            return;
          }
          setTextHits(result.hits);
          setTextResultQuery(searchQuery);
          setTextTruncated(result.truncated);
          setTextError(null);
        })
        .catch((caught) => {
          if (textSearchId.current !== request) {
            return;
          }
          setTextHits([]);
          setTextResultQuery(searchQuery);
          setTextTruncated(false);
          setTextError(messageOf(caught));
        })
        .finally(() => {
          if (textSearchId.current === request) {
            setTextSearching(false);
          }
        });
    }, 180);
    return () => {
      window.clearTimeout(timer);
    };
  }, [filesKey, repoPath, searchMode, searchQuery]);

  function changeSearchMode(mode: ChangeSearchMode) {
    setSearchMode(mode);
    storeSearchMode(mode);
  }

  function toggleStatusFilter(filter: ChangeStatusFilter) {
    setStatusFilters((current) =>
      current.includes(filter) ? current.filter((item) => item !== filter) : [...current, filter],
    );
  }

  useEffect(() => {
    setSelectedPaths((current) => {
      const next = current.filter((path) => files.some((file) => file.path === path));
      return next.length === current.length ? current : next;
    });
  }, [files]);

  useEffect(() => {
    function clearFileSelection() {
      if (selectedPathsRef.current.length === 0) {
        return false;
      }
      anchorRef.current = null;
      setSelectedPaths([]);
      const active = document.activeElement;
      if (active instanceof HTMLElement && active.closest("[data-changed-file]")) {
        active.blur();
      }
      return true;
    }

    function keepsSelection(target: EventTarget | null) {
      const element = target instanceof Element ? target : target instanceof Node ? target.parentElement : null;
      if (!element) {
        return false;
      }
      return Boolean(
        element.closest(
          "[data-changed-file], #changed-file-menu, #discard-change-dialog-backdrop, #stash-changes-dialog-backdrop",
        ),
      );
    }

    function onPointerDown(event: PointerEvent) {
      if (event.button !== 0 || keepsSelection(event.target)) {
        return;
      }
      clearFileSelection();
    }

    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.defaultPrevented || event.repeat) {
        return;
      }
      if (document.querySelector("[role='dialog'], [role='menu']")) {
        return;
      }
      if (clearFileSelection()) {
        event.preventDefault();
      }
    }

    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  useEffect(() => {
    function onResize() {
      setWidth((current) => clampWidth(current));
    }
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  useEffect(() => {
    if (!menu) {
      return;
    }
    if (!files.some((file) => file.path === menu.file.path && file.status === menu.file.status)) {
      setMenu(null);
    }
  }, [files, menu]);

  useEffect(() => {
    if (!dragging) return;
    const { style } = document.body;
    const previousCursor = style.cursor;
    const previousUserSelect = style.userSelect;
    style.cursor = "col-resize";
    style.userSelect = "none";
    return () => {
      style.cursor = previousCursor;
      style.userSelect = previousUserSelect;
    };
  }, [dragging]);

  function commitWidth(next: number) {
    const clamped = clampWidth(next);
    widthRef.current = clamped;
    setWidth(clamped);
    storeWidth(clamped);
  }

  function onPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    dragStart.current = { x: event.clientX, width: widthRef.current };
    moved.current = false;
    setDragging(true);
  }

  function onPointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    if (!dragStart.current) return;
    const next = clampWidth(dragStart.current.width + event.clientX - dragStart.current.x);
    if (Math.abs(event.clientX - dragStart.current.x) > 2) moved.current = true;
    widthRef.current = next;
    setWidth(next);
  }

  function finishDrag() {
    if (!dragStart.current) return;
    dragStart.current = null;
    setDragging(false);
    storeWidth(clampWidth(widthRef.current));
  }

  function chooseFiles(file: FileChange, event: { shiftKey: boolean; metaKey: boolean; ctrlKey: boolean }) {
    const path = file.path;
    const order = visibleFiles.map((item) => item.path);
    let next: string[];
    if (event.shiftKey && anchorRef.current) {
      const start = order.indexOf(anchorRef.current);
      const end = order.indexOf(path);
      if (start >= 0 && end >= 0) {
        const [from, to] = start < end ? [start, end] : [end, start];
        next = order.slice(from, to + 1);
      } else {
        anchorRef.current = path;
        next = [path];
      }
    } else if (event.metaKey || event.ctrlKey) {
      anchorRef.current = path;
      next = selectedPaths.includes(path) ? selectedPaths.filter((item) => item !== path) : [...selectedPaths, path];
    } else {
      anchorRef.current = path;
      next = [path];
    }
    setSelectedPaths(next);
    onShowFile();
    if (next.includes(path)) {
      onSelect(path, revealFor(path));
    } else if (next.length > 0) {
      onSelect(next[next.length - 1], revealFor(next[next.length - 1]));
    }
  }

  function revealFor(path: string) {
    if (searchMode !== "text") {
      return undefined;
    }
    return hitsByPath.get(path)?.snippets[0];
  }

  function openMenu(file: FileChange, event: ReactMouseEvent<HTMLButtonElement>) {
    event.preventDefault();
    event.stopPropagation();
    const keep = selectedPaths.includes(file.path);
    const next = keep ? selectedPaths : [file.path];
    if (!keep) {
      anchorRef.current = file.path;
      setSelectedPaths(next);
    }
    onSelect(file.path, revealFor(file.path));
    onShowFile();
    const chosen = new Set(next);
    const targets = files.filter((item) => chosen.has(item.path));
    setMenu({
      file,
      targets: targets.length > 0 ? targets : [file],
      x: event.clientX,
      y: event.clientY,
    });
  }

  function onKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    const step = event.shiftKey ? 48 : 16;
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      commitWidth(widthRef.current - step);
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      commitWidth(widthRef.current + step);
    } else if (event.key === "Home") {
      event.preventDefault();
      commitWidth(MIN_WIDTH);
    } else if (event.key === "End") {
      event.preventDefault();
      commitWidth(panelLimit());
    }
  }

  return (
    <section
      id="changed-files-panel"
      style={{ width }}
      className="relative flex shrink-0 flex-col border-r border-zinc-800"
      onContextMenu={(event) => event.preventDefault()}
    >
      <ChangedFilesSearch
        query={query}
        mode={searchMode}
        filters={statusFilters}
        searching={textSearching}
        onQueryChange={setQuery}
        onModeChange={changeSearchMode}
        onToggleFilter={toggleStatusFilter}
      />
      <div id="changed-files-header" className="flex items-center pr-2">
        <button
          id="changed-files-toggle"
          type="button"
          aria-expanded={changesOpen}
          aria-controls="changed-files"
          onClick={() => setChangesOpen((open) => !open)}
          className="flex min-w-0 flex-1 items-center gap-1.5 py-2 pl-3 text-left text-xs font-semibold tracking-wide text-zinc-500 uppercase hover:text-zinc-300"
        >
          <ChevronDown
            id="changed-files-toggle-chevron"
            aria-hidden="true"
            className={cn("size-3.5 shrink-0 transition-transform", !changesOpen && "-rotate-90")}
          />
          <span id="changed-files-title" className="truncate">Changes</span>
          <span id="changed-files-count" className="text-zinc-600">
            {filtering ? `${visibleFiles.length}/${files.length}` : files.length}
          </span>
        </button>
        <Button
          id="changed-files-discard-all"
          variant="ghost"
          size="xs"
          className="shrink-0 text-zinc-400 hover:text-red-400"
          title="Discard all changes"
          aria-label="Discard all changes"
          disabled={busy || files.length === 0}
          onClick={() => setDiscarding({ repo: repoPath, targets: files, all: true })}
        >
          <Undo2 id="changed-files-discard-icon" aria-hidden="true" className="size-3.5" />
          {width >= 220 ? "Discard all" : null}
        </Button>
      </div>
      <div id="changed-files-body" className="flex min-h-0 flex-1 flex-col">
      {changesOpen && files.length === 0 ? (
        <p id="changed-files-empty" className="pb-3 text-sm text-zinc-500 text-center">
          Working tree clean
        </p>
      ) : changesOpen && textError ? (
        <p id="changed-files-search-error" className="px-3 pb-3 text-center text-sm text-red-400">
          {textError}
        </p>
      ) : changesOpen && searchMode === "text" && searchQuery && textSearching && visibleFiles.length === 0 ? (
        <p id="changed-files-search-loading" className="pb-3 text-center text-sm text-zinc-500">
          Searching change text…
        </p>
      ) : changesOpen && visibleFiles.length === 0 ? (
        <p id="changed-files-search-empty" className="px-3 pb-3 text-center text-sm text-zinc-500">
          {searchEmptyCopy(searchQuery, searchMode, statusFilters)}
        </p>
      ) : changesOpen ? (
        <ul id="changed-files" className="min-h-0 flex-1 overflow-auto select-none">
          {visibleFiles.map((file) => {
            const selected = selectedPaths.includes(file.path);
            const current = file.path === selectedPath;
            const key = `${file.status}-${file.path}`;
            const mark = statusMark(file.status);
            const hit = searchMode === "text" ? hitsByPath.get(file.path) : undefined;
            return (
              <li id={domId("changed-file-item", key)} key={`${file.status}-${file.staged}-${file.path}`}>
                <button
                  id={domId("changed-file", key)}
                  type="button"
                  data-changed-file=""
                  aria-selected={selected}
                  aria-current={current ? "true" : undefined}
                  onMouseDown={(event) => {
                    if (event.shiftKey) {
                      event.preventDefault();
                    }
                  }}
                  onClick={(event) => chooseFiles(file, event)}
                  onContextMenu={(event) => openMenu(file, event)}
                  className={cn(
                    "flex w-full items-center gap-2 px-3 py-1 text-left text-[11px] hover:bg-zinc-800/80 focus:outline-none focus-visible:outline focus-visible:outline-1 focus-visible:-outline-offset-1 focus-visible:outline-sky-400",
                    selected && "row-selected",
                  )}
                >
                  <span
                    id={domId("changed-file-status", key)}
                    title={mark.label}
                    aria-label={mark.label}
                    className={cn(
                      "w-4 shrink-0 text-center text-[10px] font-semibold",
                      mark.className,
                    )}
                  >
                    {mark.letter}
                  </span>
                  <span
                    id={domId("changed-file-path", key)}
                    className="flex min-w-0 flex-1"
                    title={file.path}
                  >
                    {fileDir(file.path) ? (
                      <HighlightMatch
                        id={domId("changed-file-dir", key)}
                        text={fileDir(file.path)}
                        query={searchMode === "name" ? searchQuery : ""}
                        className="truncate text-zinc-500"
                      />
                    ) : null}
                    <HighlightMatch
                      id={domId("changed-file-name", key)}
                      text={fileName(file.path)}
                      query={searchMode === "name" ? searchQuery : ""}
                      className={cn("shrink-0", selected ? "text-zinc-50" : "text-zinc-200")}
                    />
                  </span>
                  {hit ? (
                    <span
                      id={domId("changed-file-matches", key)}
                      className="shrink-0 text-[10px] text-sky-400"
                      title={`${hit.matchCount} ${hit.matchCount === 1 ? "match" : "matches"}`}
                    >
                      {hit.matchCount}
                    </span>
                  ) : null}
                </button>
                {hit ? (
                  <ul id={domId("changed-file-snippets", key)} className="pb-1">
                    {hit.snippets.map((snippet, index) => (
                      <li
                        id={domId("changed-file-snippet", `${key}-${index}`)}
                        key={`${snippet.kind}-${snippet.line}-${index}`}
                      >
                        <button
                          id={domId("changed-file-snippet-button", `${key}-${index}`)}
                          type="button"
                          data-changed-file=""
                          onClick={() => {
                            onShowFile();
                            onSelect(file.path, snippet);
                          }}
                          className="flex w-full items-start gap-1.5 px-3 py-0.5 pl-9 text-left hover:bg-zinc-800/60"
                        >
                          <span
                            id={domId("changed-file-snippet-kind", `${key}-${index}`)}
                            className={cn(
                              "w-3 shrink-0 text-center font-mono text-[10px]",
                              snippet.kind === "removed" ? "text-rose-400" : "text-emerald-400",
                            )}
                          >
                            {snippet.kind === "removed" ? "−" : "+"}
                          </span>
                          <span
                            id={domId("changed-file-snippet-line", `${key}-${index}`)}
                            className="w-6 shrink-0 text-right font-mono text-[10px] text-zinc-600"
                          >
                            {snippet.line}
                          </span>
                          <HighlightMatch
                            id={domId("changed-file-snippet-text", `${key}-${index}`)}
                            text={snippet.text.trim() || snippet.text}
                            query={searchQuery}
                            className="min-w-0 flex-1 truncate font-mono text-[10px] text-zinc-400"
                          />
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </li>
            );
          })}
          {textTruncated ? (
            <li id="changed-files-search-truncated" className="px-3 py-2 text-center text-[11px] text-zinc-500">
              Showing the first matching files.
            </li>
          ) : null}
        </ul>
      ) : null}
      {stashes.length > 0 ? (
        <StashList
          stashes={stashes}
          selectedId={selectedStashId}
          files={stashFiles}
          filesLoading={stashFilesLoading}
          selectedPath={selectedStashPath}
          busy={busy}
          onSelect={onSelectStash}
          onSelectFile={onSelectStashFile}
          open={stashesOpen}
          fill={!changesOpen || (visibleFiles.length === 0 && !textSearching)}
          onToggle={() => setStashesOpen((open) => !open)}
          onRestore={onRestoreStash}
          onApply={onApplyStash}
          onDrop={onDropStash}
          onRestoreAll={onRestoreAllStashes}
          onDropAll={onDropAllStashes}
        />
      ) : null}
      </div>
      <div
        id="changed-files-resizer"
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize changes panel"
        aria-valuemin={MIN_WIDTH}
        aria-valuemax={panelLimit()}
        aria-valuenow={width}
        tabIndex={0}
        className="group absolute inset-y-0 -right-1.5 z-10 w-3 cursor-col-resize touch-none"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={finishDrag}
        onPointerCancel={finishDrag}
        onLostPointerCapture={finishDrag}
        onDoubleClick={() => {
          if (moved.current) return;
          commitWidth(DEFAULT_WIDTH);
        }}
        onKeyDown={onKeyDown}
      >
        <span
          id="changed-files-resizer-line"
          className={cn(
            "pointer-events-none absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-sky-500 opacity-0 transition-opacity",
            dragging && "opacity-100",
            "group-hover:opacity-100 group-focus-visible:opacity-100",
          )}
        />
      </div>
      {menu ? (
        <ChangedFileContextMenu
          key={`${menu.file.status}-${menu.file.path}-${menu.x}-${menu.y}`}
          file={menu.file}
          targets={menu.targets}
          repoPath={repoPath}
          x={menu.x}
          y={menu.y}
          busy={busy}
          onDiscard={() => setDiscarding({ repo: repoPath, targets: menu.targets, all: false })}
          onStash={() => setStashing(menu.targets)}
          onIgnore={handlers.ignore}
          onIgnoreFiles={() => {
            handlers.ignoreFiles(menu.targets.filter((item) => item.status !== "deleted").map((item) => item.path));
          }}
          onReveal={() => handlers.reveal(menu.file.path)}
          menuEditors={menuEditors}
          onOpenInEditor={(editor) => {
            for (const target of menu.targets) {
              if (target.status === "deleted") {
                continue;
              }
              handlers.open(target.path, fileOpenMode(editor));
            }
          }}
          onOpenGitignore={(editor) => handlers.open(".gitignore", fileOpenMode(editor))}
          onOpenProgram={() => {
            for (const target of menu.targets) {
              if (target.status === "deleted") {
                continue;
              }
              handlers.open(target.path, "default");
            }
          }}
          onCopy={(text) => {
            void navigator.clipboard.writeText(text).catch((caught) => {
              handlers.reportError(messageOf(caught));
            });
          }}
          onClose={() => setMenu(null)}
        />
      ) : null}
      <ActionConfirmDialog
        id="discard-change-dialog"
        title={discarding?.all ? "Discard all changes" : "Discard changes"}
        copy={discarding ? discardCopy(discarding.targets) + (
          discarding.all && visibleFiles.length < files.length ? " This includes files hidden by search." : ""
        ) : ""}
        confirmLabel={discarding?.all ? "Discard all" : "Discard"}
        confirmTone="destructive"
        open={discarding?.repo === repoPath && !busy}
        onClose={() => setDiscarding(null)}
        onConfirm={() => {
          if (!discarding || discarding.repo !== repoPath || busy) {
            return;
          }
          setDiscarding(null);
          handlers.discard(discarding.targets);
        }}
      />
      <StashChangesDialog
        key={stashing ? stashing.map((file) => `${file.status}:${file.path}`).join("|") : "stash-changes"}
        files={stashing ?? []}
        open={stashing !== null}
        onClose={() => setStashing(null)}
        onConfirm={(message) => {
          if (!stashing) {
            return;
          }
          const paths = stashPathList(stashing);
          setStashing(null);
          handlers.stash(paths, message);
        }}
      />
    </section>
  );
}
