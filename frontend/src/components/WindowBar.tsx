import { getCurrentWindow } from "@tauri-apps/api/window";
import { Activity, CirclePlay, Command, Copy, Folders, GitBranch, LoaderCircle, Minus, RefreshCw, Settings, Square, X } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { cn } from "../lib/cn";
import type { CommandItem } from "./CommandPalette/CommandPalette";

type MenuEntry = Pick<CommandItem, "id" | "label" | "disabled" | "run"> & {
  count?: number;
};

type WindowBarProps = {
  menus: Record<"Workspace" | "Git", MenuEntry[]>;
  settings: MenuEntry;
  onOpenCommands: () => void;
  onOpenActions: () => void;
  activity: { kind: "pull" | "push"; running: boolean; failed: boolean; open: () => void } | null;
  refresh: MenuEntry;
  discovering: boolean;
  children: ReactNode;
};

const menuNames = ["Workspace", "Git"] as const;
const buttonClass = "grid h-[26px] place-items-center rounded px-[8px] hover:bg-zinc-800 hover:text-zinc-50 disabled:opacity-40";
const controlClass = "grid w-[46px] place-items-center hover:bg-zinc-800";

function WindowControls() {
  const appWindow = getCurrentWindow();
  const [maximized, setMaximized] = useState(false);
  useEffect(() => {
    const update = () => void appWindow.isMaximized().then(setMaximized);
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);

  return (
    <div id="window-controls" className="relative z-[60] flex h-full shrink-0">
      <button id="window-minimize" type="button" title="Minimize" className={controlClass} onClick={() => void appWindow.minimize()}>
        <Minus id="window-minimize-icon" size={14} />
      </button>
      <button id="window-maximize" type="button" title={maximized ? "Restore" : "Maximize"} className={controlClass} onClick={() => void appWindow.toggleMaximize()}>
        {maximized ? <Copy id="window-restore-icon" size={12} /> : <Square id="window-maximize-icon" size={12} />}
      </button>
      <button id="window-close" type="button" title="Close" className={cn(controlClass, "hover:bg-red-600 hover:text-white")} onClick={() => void appWindow.close()}>
        <X id="window-close-icon" size={15} />
      </button>
    </div>
  );
}

export function WindowBar({ menus, settings, onOpenCommands, onOpenActions, activity, refresh, discovering, children }: WindowBarProps) {
  const [open, setOpen] = useState<keyof typeof menus | null>(null);
  const nav = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(null);
    const outside = (event: Event) => {
      if (!nav.current?.contains(event.target as Node)) close();
    };
    const escape = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      document.getElementById(`window-menu-${open}`)?.focus();
      close();
    };
    window.addEventListener("pointerdown", outside);
    window.addEventListener("focusin", outside);
    window.addEventListener("blur", close);
    window.addEventListener("keydown", escape);
    return () => {
      window.removeEventListener("pointerdown", outside);
      window.removeEventListener("focusin", outside);
      window.removeEventListener("blur", close);
      window.removeEventListener("keydown", escape);
    };
  }, [open]);

  function navigate(event: KeyboardEvent, name: keyof typeof menus) {
    const { key } = event;
    if (key === "ArrowLeft" || key === "ArrowRight") {
      event.preventDefault();
      const next = menuNames[(menuNames.indexOf(name) + (key === "ArrowRight" ? 1 : -1) + menuNames.length) % menuNames.length];
      document.getElementById(`window-menu-${next}`)?.focus();
      if (open) setOpen(next);
    } else if (key === "ArrowDown" || key === "ArrowUp") {
      event.preventDefault();
      setOpen(name);
      requestAnimationFrame(() => {
        const items = Array.from(nav.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:enabled') ?? []);
        const index = items.findIndex((item) => item === document.activeElement);
        const next = key === "ArrowDown" ? index + 1 : index <= 0 ? items.length - 1 : index - 1;
        items[next % items.length]?.focus();
      });
    }
  }

  return (
    <header id="window-bar" data-tauri-drag-region className="relative flex h-[36px] shrink-0 items-center border-b border-zinc-800 bg-zinc-900 text-[12px] text-zinc-200 select-none">
      <img id="window-icon" src="/icon.png" alt="ce-git" draggable={false} className="pointer-events-none mx-[9px] size-[17px]" />
      <nav id="window-menus" ref={nav} aria-label="Application" className="relative z-[35] flex items-center">
        {menuNames.map((name) => (
          <div id={`window-group-${name}`} key={name} className="relative" onKeyDown={(event) => navigate(event, name)}>
            <button
              id={`window-menu-${name}`}
              type="button"
              aria-label={name}
              title={name}
              aria-haspopup="menu"
              aria-expanded={open === name}
              onClick={() => setOpen(open === name ? null : name)}
              onMouseEnter={() => { if (open) setOpen(name); }}
              className={cn(buttonClass, open === name && "bg-zinc-700 text-zinc-50")}
            >
              {name === "Workspace" ? <Folders id="window-workspace-icon" size={16} /> : <GitBranch id="window-git-icon" size={16} />}
            </button>
            {open === name && (
              <div id={`window-dropdown-${name}`} role="menu" aria-label={name} className="absolute top-full left-0 min-w-[212px] rounded-md border border-zinc-700 bg-zinc-900 p-1 shadow-xl">
                {menus[name].map((entry) => (
                  <button
                    id={`window-item-${entry.id}`}
                    key={entry.id}
                    role="menuitem"
                    type="button"
                    disabled={entry.disabled}
                    onClick={() => { setOpen(null); entry.run(); }}
                    className="flex w-full items-center justify-between gap-4 rounded px-3 py-1.5 text-left whitespace-nowrap enabled:hover:bg-zinc-700 focus-visible:bg-zinc-700 disabled:opacity-40"
                  >
                    {entry.label}
                    {entry.count !== undefined && (
                      <span id={`window-count-${entry.id}`} className="text-zinc-400 tabular-nums">({entry.count})</span>
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>
        ))}
        <button
          id="window-settings"
          type="button"
          aria-label={settings.label}
          title={settings.label}
          disabled={settings.disabled}
          className={buttonClass}
          onClick={() => { setOpen(null); settings.run(); }}
        >
          <Settings id="window-settings-icon" size={16} />
        </button>
        <button
          id="window-actions"
          type="button"
          aria-label="Actions"
          title="GitHub Actions"
          className={buttonClass}
          onClick={() => { setOpen(null); onOpenActions(); }}
        >
          <CirclePlay id="window-actions-icon" size={16} />
        </button>
        <button
          id="command-palette-button"
          type="button"
          aria-label="Command Palette"
          title="Command Palette (Ctrl+K)"
          className={buttonClass}
          onClick={() => { setOpen(null); onOpenCommands(); }}
        >
          <Command id="command-palette-button-icon" size={16} />
        </button>
        <button
          id="window-refresh"
          type="button"
          aria-label={refresh.label}
          title={refresh.label}
          className={buttonClass}
          disabled={refresh.disabled}
          onClick={() => { setOpen(null); refresh.run(); }}
        >
          <RefreshCw id="window-refresh-icon" className={cn("size-4", discovering && "animate-spin")} />
        </button>
      </nav>
      {children}
      <button
        id="sync-activity-button"
        type="button"
        disabled={!activity}
        onClick={() => { setOpen(null); activity?.open(); }}
        aria-busy={activity?.running}
        title={activity
          ? `Show ${activity.running ? "ongoing" : "last"} ${activity.kind}${activity.failed ? ". A repository failed." : ""}`
          : "No pull or push activity yet"}
        className={cn(
          "mr-3 ml-auto flex h-[26px] shrink-0 items-center gap-1.5 rounded border px-2 enabled:hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-40",
          activity?.failed ? "border-red-500 text-red-400" : activity?.running ? "border-sky-800 text-sky-300" : "border-zinc-700",
        )}
      >
        {activity?.running ? (
          <LoaderCircle id="sync-activity-spinner" className="size-4 animate-spin" />
        ) : (
          <Activity id="sync-activity-icon" size={16} />
        )}
        <span id="sync-activity-kind" className="capitalize">{activity?.kind ?? "Activity"}</span>
      </button>
      <WindowControls />
    </header>
  );
}
