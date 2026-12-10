import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { AppWindow, ChevronDown, FolderSearch, Loader2, SquareTerminal } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { LaunchProgram } from "../../../../../types/git";
import { cn } from "../../../lib/cn";
import { launchProgramIcon } from "../../../lib/git-client";
import {
  commandProgram,
  describeLaunchCommand,
  fileStem,
  loadLaunchPrograms,
  parentFolderName,
  peekLaunchPrograms,
  programDialogFilters,
  programOpenCommand,
} from "../../../lib/launch-programs";
import { messageOf } from "../../../lib/tree";

type OpenInProgramComboProps = {
  id: string;
  command: string;
  programs: readonly LaunchProgram[];
  loading: boolean;
  error: string | null;
  disabled: boolean;
  onPick: (program: LaunchProgram) => void;
  onCommand: (command: string) => void;
};

export function useLaunchPrograms() {
  const [programs, setPrograms] = useState<LaunchProgram[]>(() => peekLaunchPrograms() ?? []);
  const [loading, setLoading] = useState(() => peekLaunchPrograms() === null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    loadLaunchPrograms()
      .then((items) => {
        if (!cancelled) {
          setPrograms(items);
          setError(null);
        }
      })
      .catch((caught) => {
        if (!cancelled) {
          setError(messageOf(caught));
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return { programs, loading, error };
}

export function OpenInProgramCombo({
  id,
  command,
  programs,
  loading,
  error,
  disabled,
  onPick,
  onCommand,
}: OpenInProgramComboProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [fetchedIcon, setFetchedIcon] = useState("");
  const [box, setBox] = useState({ top: 0, left: 0, width: 320 });
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const described = describeLaunchCommand(command, programs);
  const icon = described.icon || fetchedIcon;
  const needle = query.trim().toLowerCase();
  const filtered = programs.filter((program) => {
    if (!needle) {
      return true;
    }
    return program.name.toLowerCase().includes(needle) || program.path.toLowerCase().includes(needle);
  });
  const activeIndex = Math.min(active, filtered.length + 1);

  useEffect(() => {
    const exe = commandProgram(command);
    if (!described.plain || described.icon || !isFilePath(exe)) {
      setFetchedIcon("");
      return;
    }
    let cancelled = false;
    setFetchedIcon("");
    launchProgramIcon(exe)
      .then((next) => {
        if (!cancelled) {
          setFetchedIcon(next);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setFetchedIcon("");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [command, described.icon, described.plain]);

  useEffect(() => {
    if (!open) {
      return;
    }
    const selection = describeLaunchCommand(command, programs);
    const initialQuery = selection.plain ? "" : command;
    setQuery(initialQuery);
    setActive(initialActive(command, programs, initialQuery));
    const frame = requestAnimationFrame(() => {
      const input = document.getElementById(`${id}-search`);
      if (input instanceof HTMLInputElement) {
        input.focus();
        if (!selection.plain && command.trim()) {
          input.select();
        }
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [open]);

  useEffect(() => {
    if (!open) {
      return;
    }
    const place = () => {
      const button = buttonRef.current;
      if (!button) {
        return;
      }
      const rect = button.getBoundingClientRect();
      const width = Math.max(rect.width, 320);
      const left = Math.min(rect.left, Math.max(8, window.innerWidth - width - 8));
      const estimated = 360;
      const below = rect.bottom + 4;
      const top = below + estimated > window.innerHeight - 8 && rect.top > estimated ? Math.max(8, rect.top - 4 - estimated) : below;
      setBox({ top, left, width });
    };
    place();
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
    };
    const onPointer = (event: MouseEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) {
        return;
      }
      if (buttonRef.current?.contains(target) || menuRef.current?.contains(target)) {
        return;
      }
      setOpen(false);
    };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    window.addEventListener("mousedown", onPointer);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("mousedown", onPointer);
    };
  }, [open]);

  useEffect(() => {
    if (!open) {
      return;
    }
    const list = document.getElementById(`${id}-list`);
    const row = document.getElementById(rowId(id, activeIndex));
    if (!(list instanceof HTMLElement) || !(row instanceof HTMLElement) || !list.contains(row)) {
      return;
    }
    const rowTop = row.offsetTop;
    const rowBottom = rowTop + row.offsetHeight;
    if (rowTop < list.scrollTop) {
      list.scrollTop = rowTop;
    } else if (rowBottom > list.scrollTop + list.clientHeight) {
      list.scrollTop = rowBottom - list.clientHeight;
    }
  }, [open, activeIndex, id, filtered.length]);

  const choose = (index: number) => {
    if (index <= 0) {
      const next = query.trim();
      if (!next) {
        setQuery(command);
        setActive(0);
        const input = document.getElementById(`${id}-search`);
        if (input instanceof HTMLInputElement) {
          input.focus();
          input.select();
        }
        return;
      }
      onCommand(next);
      setOpen(false);
      return;
    }
    if (index === 1) {
      void browse();
      return;
    }
    const program = filtered[index - 2];
    if (!program) {
      return;
    }
    onPick(program);
    setOpen(false);
  };

  const browse = async () => {
    setOpen(false);
    const filters = programDialogFilters();
    let picked: unknown;
    try {
      picked = await openDialog({
        directory: false,
        multiple: false,
        title: "Choose a program",
        ...(filters ? { filters } : {}),
      });
    } catch {
      return;
    }
    if (typeof picked !== "string" || picked.trim().length === 0) {
      return;
    }
    const path = picked.trim();
    onPick({
      name: fileStem(path),
      path,
      command: programOpenCommand(path),
      icon: "",
    });
  };

  const shown = described.plain ? described.name : command.trim();
  const activeDescendant = open ? rowId(id, activeIndex) : undefined;

  return (
    <div id={`${id}-field`} className="relative min-w-0 flex-1">
      <button
        id={id}
        ref={buttonRef}
        type="button"
        role="combobox"
        aria-expanded={open}
        aria-controls={`${id}-menu`}
        aria-haspopup="listbox"
        disabled={disabled}
        title={command.trim() || "Choose a program"}
        onClick={() => setOpen((current) => !current)}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown") {
            event.preventDefault();
            setOpen(true);
          }
        }}
        className="flex h-7 w-full items-center gap-1.5 rounded-md border border-zinc-700 bg-zinc-950 px-2 text-left outline-none focus:border-sky-500 disabled:opacity-50"
      >
        <ProgramGlyph id={`${id}-icon`} icon={icon} plain={described.plain} command={command} />
        <span
          id={`${id}-value`}
          className={cn("min-w-0 flex-1 truncate", described.plain || !shown ? "text-sm" : "font-mono text-xs", shown ? "text-zinc-100" : "text-zinc-500")}
        >
          {shown || (loading ? "Loading programs…" : "Choose a program")}
        </span>
        {loading ? (
          <Loader2 id={`${id}-spinner`} className="size-3.5 shrink-0 animate-spin text-zinc-500" aria-hidden="true" />
        ) : (
          <ChevronDown id={`${id}-chevron`} className="size-3.5 shrink-0 text-zinc-500" aria-hidden="true" />
        )}
      </button>
      {open
        ? createPortal(
            <div
              id={`${id}-menu`}
              ref={menuRef}
              role="listbox"
              aria-label="Programs"
              style={{ position: "fixed", top: box.top, left: box.left, width: box.width }}
              className="z-50 overflow-hidden rounded-md border border-zinc-700 bg-zinc-950 shadow-xl"
              onMouseDown={(event) => {
                const target = event.target;
                if (target instanceof HTMLElement && target.id === `${id}-search`) {
                  return;
                }
                event.preventDefault();
              }}
            >
              <div id={`${id}-search-field`} className="border-b border-zinc-800 p-1">
                <input
                  id={`${id}-search`}
                  value={query}
                  disabled={disabled}
                  spellCheck={false}
                  autoComplete="off"
                  placeholder="Search programs or type a command"
                  aria-label="Search programs or type a command"
                  aria-activedescendant={activeDescendant}
                  aria-controls={`${id}-list`}
                  onChange={(event) => {
                    const value = event.target.value;
                    setQuery(value);
                    setActive(activeForQuery(value, programs));
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "ArrowDown") {
                      event.preventDefault();
                      setActive((current) => Math.min(current + 1, filtered.length + 1));
                    } else if (event.key === "ArrowUp") {
                      event.preventDefault();
                      setActive((current) => Math.max(current - 1, 0));
                    } else if (event.key === "Enter") {
                      event.preventDefault();
                      choose(activeIndex);
                    } else if (event.key === "Escape") {
                      event.preventDefault();
                      event.stopPropagation();
                      setOpen(false);
                    }
                  }}
                  className="h-7 w-full rounded-md border border-zinc-700 bg-zinc-950 px-2 font-mono text-sm text-zinc-100 outline-none focus:border-sky-500"
                />
              </div>
              <div id={`${id}-actions`} className="border-b border-zinc-800 py-1">
                <MenuOption
                  id={`${id}-custom`}
                  selected={activeIndex === 0}
                  onHover={() => setActive(0)}
                  onChoose={() => choose(0)}
                >
                  <SquareTerminal id={`${id}-custom-icon`} className="size-4 shrink-0 text-zinc-400" aria-hidden="true" />
                  <span id={`${id}-custom-label`} className="min-w-0 flex-1 truncate">
                    {query.trim() ? "Use as custom command" : "Custom command"}
                  </span>
                </MenuOption>
                <MenuOption
                  id={`${id}-browse`}
                  selected={activeIndex === 1}
                  onHover={() => setActive(1)}
                  onChoose={() => choose(1)}
                >
                  <FolderSearch id={`${id}-browse-icon`} className="size-4 shrink-0 text-zinc-400" aria-hidden="true" />
                  <span id={`${id}-browse-label`} className="min-w-0 flex-1 truncate">
                    Browse for a program…
                  </span>
                </MenuOption>
              </div>
              <div id={`${id}-list`} className="relative max-h-60 overflow-auto py-1">
                {loading ? (
                  <p id={`${id}-loading`} className="px-2 py-2 text-xs text-zinc-500">
                    Looking up installed programs…
                  </p>
                ) : null}
                {error ? (
                  <p id={`${id}-error`} className="px-2 py-2 text-xs text-amber-200">
                    {error}
                  </p>
                ) : null}
                {!loading && filtered.length === 0 ? (
                  <p id={`${id}-empty`} className="px-2 py-2 text-xs text-zinc-500">
                    No matching programs. Use a custom command or browse.
                  </p>
                ) : null}
                {filtered.map((program, index) => {
                  const optionId = `${id}-option-${index}`;
                  const selected = activeIndex === index + 2;
                  return (
                    <MenuOption
                      key={program.path}
                      id={optionId}
                      selected={selected}
                      title={program.path}
                      onHover={() => setActive(index + 2)}
                      onChoose={() => choose(index + 2)}
                    >
                      <ProgramGlyph id={`${optionId}-icon`} icon={program.icon} plain command={program.command} />
                      <span id={`${optionId}-name`} className="min-w-0 flex-1 truncate">
                        {program.name}
                      </span>
                      <span id={`${optionId}-dir`} className="max-w-36 shrink-0 truncate text-xs text-zinc-500">
                        {parentFolderName(program.path)}
                      </span>
                    </MenuOption>
                  );
                })}
              </div>
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}

function MenuOption({
  id,
  selected,
  title,
  onHover,
  onChoose,
  children,
}: {
  id: string;
  selected: boolean;
  title?: string;
  onHover: () => void;
  onChoose: () => void;
  children: ReactNode;
}) {
  return (
    <button
      id={id}
      type="button"
      role="option"
      aria-selected={selected}
      title={title}
      onMouseEnter={onHover}
      onClick={onChoose}
      className={cn(
        "flex w-full items-center gap-2 px-2 py-1.5 text-left text-sm",
        selected ? "bg-sky-600/30 text-zinc-50" : "text-zinc-100 hover:bg-zinc-800",
      )}
    >
      {children}
    </button>
  );
}

function ProgramGlyph({ id, icon, plain, command }: { id: string; icon: string; plain: boolean; command: string }) {
  if (icon) {
    return <img id={id} src={icon} alt="" className="size-4 shrink-0" />;
  }
  if (plain || command.trim().length === 0) {
    return <AppWindow id={id} className="size-4 shrink-0 text-zinc-500" aria-hidden="true" />;
  }
  return <SquareTerminal id={id} className="size-4 shrink-0 text-zinc-400" aria-hidden="true" />;
}

function rowId(id: string, index: number) {
  if (index <= 0) {
    return `${id}-custom`;
  }
  if (index === 1) {
    return `${id}-browse`;
  }
  return `${id}-option-${index - 2}`;
}

function initialActive(command: string, programs: readonly LaunchProgram[], query: string) {
  if (query.trim()) {
    return activeForQuery(query, programs);
  }
  const index = programs.findIndex((program) => program.command.trim() === command.trim());
  return index >= 0 ? index + 2 : 0;
}

function activeForQuery(value: string, programs: readonly LaunchProgram[]) {
  const trimmed = value.trim();
  if (!trimmed || prefersCustom(trimmed)) {
    return 0;
  }
  const needle = trimmed.toLowerCase();
  const matches = programs.some((program) => program.name.toLowerCase().includes(needle) || program.path.toLowerCase().includes(needle));
  return matches ? 2 : 0;
}

function prefersCustom(value: string) {
  return value.includes("{path}") || /(^|\s)-{1,2}[A-Za-z]/u.test(value);
}

function isFilePath(value: string) {
  return value.includes("\\") || value.includes("/");
}
