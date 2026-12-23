import { useEffect, useRef, useState } from "react";
import { ArrowDownToLine, ArrowUpToLine, ChevronDown, Sparkles } from "lucide-react";
import type { AiPrompts } from "../../../types/git";
import { Button } from "./Button";

type SyncActionsProps = {
  repoCount: number;
  selectionCount: number;
  hasSyncRepos: boolean;
  prompts: AiPrompts;
  busy: boolean;
  generating: boolean;
  onAiCommitPrompt: (slot: number) => void;
  onCommitClear: () => void;
  promptMenuOpen: boolean;
  setPromptMenuOpen: React.Dispatch<React.SetStateAction<boolean>>;
  pullCount: number;
  pushCount: number;
  dirtyCount: number;
  onPullAll: () => void;
  onPushAll: () => void;
};

function syncTitle(action: "pull" | "push", count: number) {
  if (count === 0) {
    return action === "pull" ? "No repositories are behind the remote default branch" : "No repositories are ahead of their upstream";
  }
  const repos = count === 1 ? "repository is" : "repositories are";
  return action === "pull" ? `${count} ${repos} behind the remote default branch` : `${count} ${repos} ahead of their upstream`;
}

function SyncBadge({ id, count, tone }: { id: string; count: number; tone: "pull" | "push" | "dirty" }) {
  if (count <= 0) {
    return null;
  }
  return (
    <span
      id={id}
      className={`inline-flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] leading-none font-semibold tabular-nums ${
        tone === "pull" ? "bg-sky-950 text-sky-100" : tone === "push" ? "bg-emerald-950 text-emerald-300" : "bg-amber-950 text-amber-200"
      }`}
    >
      {count}
    </span>
  );
}

const PROMPT_SLOTS = [1, 2, 3] as const;

export function SyncActions(props: SyncActionsProps) {
  const { promptMenuOpen, setPromptMenuOpen } = props;
  const [hoveredPrompt, setHoveredPrompt] = useState<number | null>(null);
  const promptMenuRef = useRef<HTMLDivElement>(null);
  const filledPrompts = PROMPT_SLOTS.filter((slot) => props.prompts[slot - 1]?.trim());
  const aiDisabled = props.busy || props.generating || props.repoCount === 0 || props.dirtyCount === 0;

  useEffect(() => {
    if (!promptMenuOpen) {
      return;
    }
    const onPointer = (event: MouseEvent) => {
      if (!promptMenuRef.current?.contains(event.target as Node)) {
        setPromptMenuOpen(false);
      }
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setPromptMenuOpen(false);
      }
    };
    window.addEventListener("mousedown", onPointer);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onPointer);
      window.removeEventListener("keydown", onKey);
    };
  }, [promptMenuOpen, setPromptMenuOpen]);

  return (
    <div id="window-sync-actions" className="absolute left-1/2 z-30 flex -translate-x-1/2 items-center gap-2 whitespace-nowrap">
      <Button
        id="pull-all-button"
        variant="primary"
        size="sm"
        onClick={props.onPullAll}
        disabled={props.busy || !props.hasSyncRepos}
        title={syncTitle("pull", props.pullCount)}
      >
        <ArrowDownToLine id="pull-all-icon" className="size-3.5" />
        <span id="pull-all-label">Pull {props.selectionCount ? "selected" : "all"}</span>
        <SyncBadge id="pull-all-count" count={props.selectionCount || props.pullCount} tone="pull" />
      </Button>
      <div id="ai-commit-menu" ref={promptMenuRef} className="relative flex">
        <button
          id="ai-commit-button"
          type="button"
          aria-haspopup="menu"
          aria-expanded={promptMenuOpen}
          onClick={() => {
            setHoveredPrompt(null);
            setPromptMenuOpen((open) => !open);
          }}
          disabled={aiDisabled}
          title={
            props.dirtyCount === 0
              ? "No repositories have uncommitted changes"
              : `${props.dirtyCount} ${props.dirtyCount === 1 ? "repository has" : "repositories have"} uncommitted changes`
          }
          className="inline-flex h-7 items-stretch overflow-hidden rounded-md border border-violet-700/80 bg-violet-950/40 text-xs font-medium text-violet-100 transition-colors hover:bg-violet-900/50 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <span id="ai-commit-label" className="inline-flex items-center gap-1.5 px-2">
            <Sparkles id="ai-commit-icon" className="size-3.5" />
            AI{props.selectionCount ? " selected" : ""}
            <SyncBadge id="ai-commit-count" count={props.selectionCount || props.dirtyCount} tone="dirty" />
          </span>
          <span id="ai-commit-chevron-wrap" className="inline-flex items-center border-l border-violet-700/80 px-2">
            <ChevronDown id="ai-commit-chevron" className={`size-3.5 transition-transform ${promptMenuOpen ? "rotate-180" : ""}`} />
          </span>
        </button>
        {promptMenuOpen && !aiDisabled ? (
          <div
            id="ai-commit-prompt-list"
            role="menu"
            onMouseLeave={() => setHoveredPrompt(null)}
            className="absolute top-full left-1/2 z-30 mt-1.5 w-44 -translate-x-1/2 rounded-lg border border-zinc-700 bg-zinc-950 p-1 shadow-2xl"
          >
            <button
              id="commit-clear-button"
              type="button"
              role="menuitem"
              title="Clear all uncommitted commit messages and descriptions"
              onMouseEnter={() => setHoveredPrompt(null)}
              onClick={() => {
                setHoveredPrompt(null);
                setPromptMenuOpen(false);
                props.onCommitClear();
              }}
              className="flex w-full items-center justify-center gap-1.5 rounded-md px-2.5 py-1.5 text-sm text-zinc-200 hover:bg-zinc-800"
            >
              <span id="commit-clear-label" className="text-red-400 font-semibold">Clear All Commits</span>
            </button>
            {filledPrompts.length > 0 ? (
              <div id="ai-commit-menu-separator" className="mx-1 my-1 h-px bg-zinc-700" /> ) : null}
            {filledPrompts.map((slot) => {
              const active = hoveredPrompt === slot;
              return (
                <div id={`ai-commit-prompt-${slot}-row`} key={slot} className="relative">
                  <button
                    id={`ai-commit-prompt-${slot}`}
                    type="button"
                    role="menuitem"
                    onMouseEnter={() => setHoveredPrompt(slot)}
                    onFocus={() => setHoveredPrompt(slot)}
                    onClick={() => {
                      setHoveredPrompt(null);
                      setPromptMenuOpen(false);
                      props.onAiCommitPrompt(slot);
                    }}
                    className={`flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left text-sm ${
                      active ? "bg-violet-600/25 text-zinc-50" : "text-zinc-200 hover:bg-zinc-800"
                    }`}
                  >
                    <span id={`ai-commit-prompt-${slot}-label`}>Prompt {slot}</span>
                    <span id={`ai-commit-prompt-${slot}-number`} className="font-mono text-xs text-zinc-400">
                      {slot}
                    </span>
                  </button>
                  {active ? (
                    <div id={`ai-commit-prompt-${slot}-bridge`} className="absolute top-0 right-full z-40 pr-2">
                      <p
                        id={`ai-commit-prompt-${slot}-preview`}
                        className="max-h-56 w-80 overflow-auto rounded-lg border border-zinc-700 bg-zinc-950 p-3 text-left text-xs leading-5 whitespace-pre-wrap text-zinc-300 shadow-2xl"
                      >
                        {props.prompts[slot - 1].trim()}
                      </p>
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        ) : null}
      </div>
      <Button
        id="push-all-button"
        size="sm"
        onClick={props.onPushAll}
        disabled={props.busy || !props.hasSyncRepos || props.pushCount === 0}
        title={syncTitle("push", props.pushCount)}
      >
        <ArrowUpToLine id="push-all-icon" className="size-3.5" />
        <span id="push-all-label">Push {props.selectionCount ? "selected" : "all"}</span>
        <SyncBadge id="push-all-count" count={props.selectionCount || props.pushCount} tone="push" />
      </Button>
    </div>
  );
}
