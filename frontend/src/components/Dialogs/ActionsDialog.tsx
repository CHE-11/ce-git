import { CirclePlay, RefreshCw, Search } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { ActionRun, RepoStatus, TreeNode } from "../../../../types/git";
import { cn } from "../../lib/cn";
import { latestActionRun } from "../../lib/git-client";
import { domId } from "../../lib/tree";
import { Button } from "../Button";
import { Dialog } from "./Dialog";

const filters = {
  all: "All statuses",
  active: "Active",
  success: "Successful",
  failed: "Failed",
  cancelled: "Cancelled",
  empty: "No runs",
  unavailable: "Unavailable",
  other: "Other outcomes",
};

type Filter = keyof typeof filters;
type Result = ActionRun | string | null | undefined;

function matchesSearch(node: TreeNode, needle: string) {
  return !needle || node.name.toLowerCase().includes(needle) || node.path.toLowerCase().includes(needle);
}

function runStatus(result: Result): Filter | undefined {
  if (typeof result === "string") return "unavailable";
  if (result === undefined) return undefined;
  if (result === null) return "empty";
  if (result.status !== "completed") return "active";
  switch (result.conclusion) {
    case "success": return "success";
    case "cancelled": return "cancelled";
    case "failure":
    case "timed_out":
    case "startup_failure": return "failed";
    default: return "other";
  }
}

// Opening Actions for a large workspace should only launch a few CLI processes at once.
const queue = new Set<() => Promise<void>>();
let running = 0;

function drainQueue() {
  for (const task of queue) {
    if (running >= 3) break;
    queue.delete(task);
    running++;
    void task().finally(() => {
      running--;
      drainQueue();
    });
  }
}

export function ActionsDialog({ repos, statuses, onClose }: {
  repos: TreeNode[];
  statuses: Record<string, RepoStatus>;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [refreshToken, setRefreshToken] = useState(0);
  const [pending, setPending] = useState(0);
  const [results, setResults] = useState<Record<string, Result>>({});

  const onLoadingChange = useCallback((loading: boolean) => {
    setPending((count) => count + (loading ? 1 : -1));
  }, []);

  const onResult = useCallback((path: string, result: Result) => {
    setResults((prev) => (prev[path] === result ? prev : { ...prev, [path]: result }));
  }, []);

  const needle = query.trim().toLowerCase();
  const candidates = useMemo(
    () => repos.filter((repo) => {
      const status = statuses[repo.path];
      return repo.hasGithubDirectory && status?.github === true && !status.gist && !status.localOnly;
    }),
    [repos, statuses],
  );
  const checking = repos.some((repo) => repo.hasGithubDirectory && !statuses[repo.path]);

  const counts = useMemo(() => {
    const next: Record<Filter, number> = {
      all: 0,
      active: 0,
      success: 0,
      failed: 0,
      cancelled: 0,
      empty: 0,
      unavailable: 0,
      other: 0,
    };
    for (const node of candidates) {
      if (!matchesSearch(node, needle)) continue;
      next.all++;
      const category = runStatus(results[node.path]);
      if (category) next[category]++;
    }
    return next;
  }, [candidates, needle, results]);

  return (
    <Dialog
      id="actions-dialog"
      title="Actions"
      open
      onClose={onClose}
      panelClassName="h-[80vh] max-w-5xl"
      bodyClassName="flex flex-col overflow-hidden p-0"
      headerActions={
        <div id="actions-header-buttons" className="flex flex-row gap-2 align-center">
          <Button
            id="actions-refresh"
            onClick={() => setRefreshToken((token) => token + 1)}
            disabled={pending > 0 || candidates.length === 0}
            aria-busy={pending > 0}
            title="Refresh the latest workflow run for all eligible repositories"
          >
            <RefreshCw id="actions-refresh-icon" className={cn("size-3.5", pending > 0 && "animate-spin")} />
            Refresh
          </Button>
          <button id="actions-close" type="button" onClick={onClose} className="rounded px-2 py-1 text-sm text-zinc-300 hover:bg-zinc-800">
            Close
          </button>
        </div>
      }
    >
      <div id="actions-filters" className="flex shrink-0 flex-col gap-2.5 border-b border-zinc-800 px-4 py-3">
        <label id="actions-search-wrap" className="flex h-8 min-w-0 items-center gap-2 rounded-md border border-zinc-700 bg-zinc-950 px-2 focus-within:border-sky-500">
          <input
            id="actions-search"
            type="search"
            aria-label="Filter repositories by name or path"
            placeholder="Filter by repository name or path"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            className="min-w-0 flex-1 bg-transparent text-sm text-zinc-100 outline-none placeholder:text-zinc-500"
          />
          <Search id="actions-search-icon" className="size-4 shrink-0 text-zinc-500" />
        </label>

        <div
          id="actions-status-filter"
          role="group"
          aria-label="Filter by latest run status"
          className="flex items-center justify-center gap-1 overflow-x-auto"
        >
          {(Object.entries(filters) as [Filter, string][]).map(([value, label]) => {
            const isActive = filter === value;
            const count = counts[value];

            return (
              <button
                id={`actions-status-${value}`}
                key={value}
                type="button"
                aria-pressed={isActive}
                onClick={() => setFilter(value)}
                className={cn(
                  "inline-flex h-6 shrink-0 items-center gap-1 rounded-full border px-2 text-[11px] whitespace-nowrap transition-colors",
                  isActive
                    ? "border-zinc-300 bg-zinc-200 font-medium text-zinc-950"
                    : "border-zinc-700 bg-zinc-950 text-zinc-300 hover:border-zinc-500 hover:text-zinc-100",
                )}
              >
                <span id={`actions-status-${value}-label`}>{label}</span>
                <span
                  id={`actions-status-${value}-count`}
                  className={cn(
                    "rounded-full px-1 text-[10px] tabular-nums",
                    isActive
                      ? "bg-zinc-950/15 text-zinc-900"
                      : "bg-zinc-800 text-zinc-400",
                  )}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <ul id="actions-repos" className="peer min-h-0 divide-y divide-zinc-800 overflow-auto">
        {candidates.map((node) => (
          <ActionRow
            key={node.path}
            node={node}
            needle={needle}
            filter={filter}
            result={results[node.path]}
            refreshToken={refreshToken}
            onLoadingChange={onLoadingChange}
            onResult={onResult}
          />
        ))}
      </ul>
      <p id="actions-empty" className="hidden p-4 text-sm text-zinc-400 peer-empty:block">
        {repos.length === 0 ? "No repositories loaded."
          : checking ? "Checking repositories…"
            : candidates.length === 0 ? "No eligible repositories. Actions requires a .github folder and a GitHub origin. Gists and local-only repositories are excluded."
              : pending > 0 ? "Checking workflow runs…"
                : "No repositories match these filters."}
      </p>
    </Dialog>
  );
}

function ActionRow({ node, needle, filter, result, refreshToken, onLoadingChange, onResult }: {
  node: TreeNode;
  needle: string;
  filter: Filter;
  result: Result;
  refreshToken: number;
  onLoadingChange: (loading: boolean) => void;
  onResult: (path: string, result: Result) => void;
}) {
  const path = node.path;

  useEffect(() => {
    let disposed = false;
    let loading = false;
    let timer: number | undefined;
    function enqueue() {
      loading = true;
      onLoadingChange(true);
      queue.add(refresh);
      drainQueue();
    }
    async function refresh() {
      let next: ActionRun | string | null;
      try {
        next = await latestActionRun(path);
      } catch (error) {
        next = String(error);
      }
      if (disposed) return;
      loading = false;
      onLoadingChange(false);
      onResult(path, next);
      const active = next && typeof next !== "string" && next.status !== "completed";
      timer = window.setTimeout(enqueue, active ? 30_000 : 300_000);
    }
    enqueue();
    return () => {
      disposed = true;
      if (loading) onLoadingChange(false);
      queue.delete(refresh);
      window.clearTimeout(timer);
    };
  }, [path, refreshToken, onLoadingChange, onResult]);

  // Keep polling mounted so changing filters never restarts a workflow request.
  const category = runStatus(result);
  if (filter !== "all" && filter !== category) return null;
  if (!matchesSearch(node, needle)) return null;

  const run = typeof result === "object" ? result : null;
  const outcome = run?.conclusion || run?.status;
  const message = typeof result === "string" ? result
    : result === null ? "No workflow runs yet."
      : "Loading latest workflow run…";
  const summary = run ? `${run.workflowName} #${run.number} · ${outcome?.replaceAll("_", " ")}` : message;
  const id = domId("actions-repo", path);

  return (
    <li id={id} className="grid gap-2 px-4 py-3 text-sm sm:grid-cols-[32%_1fr] sm:gap-5">
      <div id={`${id}-repo`} className="min-w-0">
        <p id={`${id}-name`} className="font-medium wrap-anywhere text-zinc-100">{node.name}</p>
        <p id={`${id}-path`} title={path} dir="rtl" className="truncate text-left text-xs text-zinc-400">{path}</p>
      </div>
      <div id={`${id}-details`} className="min-w-0 wrap-anywhere">
        <div
          id={`${id}-summary`}
          className={cn(
            "flex items-start gap-2 text-zinc-400",
            category === "success" && "text-emerald-400",
            category === "failed" && "text-red-400",
            category === "active" && "text-amber-300",
          )}
        >
          <CirclePlay id={`${id}-icon`} className="mt-0.5 size-4 shrink-0" />
          {summary}
        </div>
        {run && (
          <>
            <p id={`${id}-title`} className="ml-6 text-zinc-200">{run.displayTitle}</p>
            <p id={`${id}-meta`} className="mt-1 ml-6 text-xs text-zinc-400">
              {[run.event, run.headBranch, new Date(run.createdAt).toLocaleString()].filter(Boolean).join(" · ")}
            </p>
          </>
        )}
      </div>
    </li>
  );
}
