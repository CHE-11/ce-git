import { CirclePlay } from "lucide-react";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import type { ActionRun, RepoStatus, TreeNode } from "../../../../types/git";
import { cn } from "../../lib/cn";
import { latestActionRun } from "../../lib/git-client";
import { domId } from "../../lib/tree";
import { Dialog } from "../Dialogs/Dialog";

// Expanding a large folder should only launch a few CLI processes at once.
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

export function RepoActions({ node, status }: { node: TreeNode; status?: RepoStatus }) {
  const [open, setOpen] = useState(false);
  const [result, setResult] = useState<ActionRun | string | null>();
  const eligible = status?.github === true && !status.gist;
  const path = node.path;

  useEffect(() => {
    setResult(undefined);
    if (!eligible) return;
    let disposed = false;
    let timer: number | undefined;
    function enqueue() {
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
      setResult(next);
      const active = next && typeof next !== "string" && next.status !== "completed";
      timer = window.setTimeout(enqueue, active ? 30_000 : 300_000);
    }
    enqueue();
    return () => {
      disposed = true;
      queue.delete(refresh);
      window.clearTimeout(timer);
    };
  }, [path, eligible]);

  const run = eligible && typeof result === "object" ? result : null;
  const outcome = run?.conclusion || run?.status;
  const message = !status ? "Checking repository…"
    : !eligible ? status.error || "GitHub Actions requires a GitHub repository origin."
    : typeof result === "string" ? result
    : result === null ? "No workflow runs yet."
    : "Loading latest workflow run…";
  const summary = run ? `${run.workflowName} #${run.number} · ${outcome?.replaceAll("_", " ")}` : message;
  const id = domId("tree-actions", path);

  return (
    <>
      <button
        id={id}
        type="button"
        title={`GitHub Actions · ${summary}`}
        aria-label={`GitHub Actions for ${node.name}: ${summary}`}
        aria-haspopup="dialog"
        className={cn(
          "inline-flex size-5 shrink-0 cursor-pointer items-center justify-center rounded text-zinc-500 hover:bg-zinc-800",
          outcome === "success" && "text-emerald-400",
          (outcome === "failure" || outcome === "timed_out" || outcome === "startup_failure") && "text-red-400",
          run && run.status !== "completed" && "text-amber-300",
        )}
        onClick={(event) => {
          event.stopPropagation();
          setOpen(true);
        }}
        onDoubleClick={(event) => event.stopPropagation()}
      >
        <CirclePlay id={`${id}-icon`} className="size-3.5" />
      </button>
      {open && createPortal(
        <div id={`${id}-portal`} onClick={(event) => event.stopPropagation()} onDoubleClick={(event) => event.stopPropagation()}>
          <Dialog id={`${id}-dialog`} title={`GitHub Actions · ${node.name}`} open onClose={() => setOpen(false)}>
            <p id={`${id}-summary`} className="text-sm font-medium wrap-anywhere text-zinc-100">{summary}</p>
            {run && (
              <>
                <p id={`${id}-title`} className="mt-2 text-sm wrap-anywhere text-zinc-300">{run.displayTitle}</p>
                <p id={`${id}-meta`} className="mt-1 text-xs wrap-anywhere text-zinc-400">
                  {[run.event, run.headBranch, new Date(run.createdAt).toLocaleString()].filter(Boolean).join(" · ")}
                </p>
              </>
            )}
          </Dialog>
        </div>,
        document.body,
      )}
    </>
  );
}
