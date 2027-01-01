import { Cloud, GitBranch, RefreshCw, Trash2, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import type { BranchDeletion, BranchPreview, RepoBranch, RepoStatus, WorktreeRemoval } from "../../../../types/git";
import { BranchPreviewPanel } from "../BranchPreviewPanel";
import { branchKey } from "../../lib/branch-preview";
import { listBranches } from "../../lib/git-client";
import { messageOf, pathEquals } from "../../lib/tree";
import { cn } from "../../lib/cn";
import { Button } from "../Button";
import { Dialog } from "./Dialog";

const fieldClass =
  "min-w-0 flex-1 rounded-md border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 outline-none focus:border-sky-500 disabled:opacity-50";

type Pending = { kind: "checkout" | "open-worktree" | "delete" | "remove-worktree"; name: string } | { kind: "create" };

type Deleting =
  | { kind: "branch"; branch: RepoBranch; step: "confirm" | "force"; remote: boolean }
  | { kind: "worktree"; branch: RepoBranch; path: string; includeIgnored: boolean; force: boolean };

type BranchDialogProps = {
  repoPath: string;
  status?: RepoStatus;
  open: boolean;
  onCreatePr: (preview: BranchPreview) => void;
  busy: boolean;
  onClose: () => void;
  onCheckout: (name: string) => Promise<void>;
  onOpenWorktree: (path: string, branch: string) => Promise<void>;
  onRemoveWorktree: (worktree: WorktreeRemoval) => Promise<string | null>;
  onCreate: (name: string) => Promise<void>;
  onDelete: (name: string, force: boolean, remote: boolean) => Promise<BranchDeletion>;
};

function branchDomId(branch: RepoBranch, index: number) {
  const slug = branch.name.replace(/[^A-Za-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "");
  return `branch-option-${branch.kind}-${slug || "unnamed"}-${index}`;
}

function sameBranch(left: RepoBranch, right: RepoBranch) {
  return left.kind === right.kind && left.name === right.name;
}

function pendingLabel(pending: Pending) {
  if (pending.kind === "create") {
    return "Creating branch…";
  }
  if (pending.kind === "delete") {
    return `Deleting ${pending.name}…`;
  }
  if (pending.kind === "open-worktree") {
    return `Opening the worktree for ${pending.name}…`;
  }
  if (pending.kind === "remove-worktree") {
    return `Removing the worktree for ${pending.name}…`;
  }
  return `Switching to ${pending.name}…`;
}

export function BranchDialog({ repoPath, open, status, onCreatePr, busy, onClose, onCheckout, onOpenWorktree, onRemoveWorktree, onCreate, onDelete }: BranchDialogProps) {
  const { dirty, detached } = status ?? {};
  const [selectedKey, setSelectedKey] = useState("");
  const [baseKey, setBaseKey] = useState("");
  const [branches, setBranches] = useState<RepoBranch[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [name, setName] = useState("");
  const [pending, setPending] = useState<Pending | null>(null);
  const [deleting, setDeleting] = useState<Deleting | null>(null);
  const filterRef = useRef<HTMLInputElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const preferName = useRef(dirty);
  const loadToken = useRef(0);
  const shownError = actionError ?? loadError;
  const locked = busy || pending !== null;

  useEffect(() => {
    const node = preferName.current ? nameRef.current : filterRef.current;
    node?.focus();
  }, [open]);

  const loadBranches = useCallback(async () => {
    const token = ++loadToken.current;
    setLoading(true);
    setDeleting(null);
    setLoadError(null);
    try {
      const next = await listBranches(repoPath, true);
      if (token === loadToken.current) {
        setBranches(next);
      }
    } catch (caught) {
      if (token === loadToken.current) {
        setBranches([]);
        setLoadError(messageOf(caught));
      }
    } finally {
      if (token === loadToken.current) {
        setLoading(false);
      }
    }
  }, [repoPath]);

  useEffect(() => {
    void loadBranches();
    return () => {
      loadToken.current += 1;
    };
  }, [loadBranches]);

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) {
      return branches;
    }
    return branches.filter((branch) => {
      const upstream = branch.upstream ?? "";
      return branch.name.toLowerCase().includes(needle) || upstream.toLowerCase().includes(needle);
    });
  }, [branches, query]);

  const locals = useMemo(() => new Set(branches.filter((branch) => branch.kind === "local").map((branch) => branch.name)), [branches]);
  const selected = visible.find((branch) => branchKey(branch) === selectedKey) ?? visible[0];

  const requestClose = () => {
    if (pending) {
      return;
    }
    onClose();
  };

  const openBranch = async (branch: RepoBranch) => {
    if (branch.current || locked) {
      return;
    }
    setActionError(null);
    setPending({ kind: branch.worktreePath ? "open-worktree" : "checkout", name: branch.name });
    try {
      if (branch.worktreePath) {
        await onOpenWorktree(branch.worktreePath, branch.name);
      } else {
        await onCheckout(branch.name);
      }
      onClose();
    } catch (caught) {
      setActionError(messageOf(caught));
      setPending(null);
    }
  };

  const create = async (event: FormEvent) => {
    event.preventDefault();
    const next = name.trim();
    if (!next || locked) {
      return;
    }
    setActionError(null);
    setPending({ kind: "create" });
    try {
      await onCreate(next);
      onClose();
    } catch (caught) {
      setActionError(messageOf(caught));
      setPending(null);
    }
  };

  const askDelete = (branch: RepoBranch) => {
    if (locked) return;
    setActionError(null);
    if (branch.linkedWorktree && branch.worktreePath) {
      setSelectedKey(branchKey(branch));
      setDeleting({ kind: "worktree", branch, path: branch.worktreePath, includeIgnored: true, force: false });
    } else if (!branch.current && !branch.worktreePath) {
      setDeleting({ kind: "branch", branch, step: "confirm", remote: false });
    }
  };

  const runDelete = async () => {
    if (!deleting || locked) {
      return;
    }
    const { branch } = deleting;
    setActionError(null);
    setPending({ kind: deleting.kind === "worktree" ? "remove-worktree" : "delete", name: branch.name });
    try {
      if (deleting.kind === "worktree") {
        const notice = await onRemoveWorktree({
          branch: branch.name,
          path: deleting.path,
          includeIgnored: deleting.includeIgnored,
          force: deleting.force,
        });
        setActionError(notice);
        if (pathEquals(repoPath, deleting.path)) {
          onClose();
          return;
        }
      } else {
        const result = await onDelete(branch.name, deleting.step === "force", branch.kind === "remote" || deleting.remote);
        if (result.unmerged) {
          setDeleting({ ...deleting, step: "force" });
          return;
        }
      }
      await loadBranches();
    } catch (caught) {
      setActionError(messageOf(caught));
    } finally {
      setPending(null);
    }
  };

  return (
    <Dialog
      id="branch-dialog"
      title="Branches"
      open={open}
      onClose={requestClose}
      panelClassName="h-[86vh] max-h-[92vh] max-w-7xl"
      bodyClassName="grid grid-cols-1 p-0 md:grid-cols-[19rem_minmax(0,1fr)] md:grid-rows-[minmax(0,1fr)]"
      headerActions={
        <>
          <Button id="branch-reload" variant="ghost" size="sm" disabled={locked || loading} title="Reload local and remote-tracking branches" onClick={() => void loadBranches()}>
            <RefreshCw id="branch-reload-icon" className="size-3.5" /> Reload
          </Button>
          <Button id="branch-close" variant="ghost" size="sm" aria-label="Close branches" disabled={!!pending} onClick={requestClose}>
            <X id="branch-close-icon" className="size-4" />
          </Button>
        </>
      }
    >
      <section id="branch-sidebar" className="flex min-w-0 flex-col overflow-auto border-b border-zinc-800 p-3 md:border-r md:border-b-0">
        <p id="branch-dialog-copy" className="text-xs leading-5 text-zinc-400">
          Select a branch to preview commits or view its worktree changes. Remote branches reflect the last fetch.
        </p>
        {dirty && <p id="branch-dirty-note" className="mt-1 text-xs text-amber-300">Commit comparisons and PRs include committed changes only.</p>}
        {detached ? (
          <p id="branch-dialog-detached" className="mt-2 text-sm text-amber-300">
            HEAD is detached. A new branch keeps this commit and your changes.
          </p>
        ) : null}
        <label
          id="branch-filter-label"
          htmlFor="branch-filter"
          className="mt-3 mb-1 block text-xs font-semibold tracking-wide text-zinc-500 uppercase"
        >
          Branches
        </label>
        <input
          id="branch-filter"
          ref={filterRef}
          value={query}
          onChange={(event) => { setQuery(event.target.value); setDeleting(null); }}
          disabled={locked}
          autoComplete="off"
          spellCheck={false}
          placeholder="Filter branches"
          className={cn(fieldClass, "w-full flex-none")}
        />
        {loading ? (
          <p id="branch-list-loading" className="mt-3 text-sm text-zinc-500">
            Loading branches…
          </p>
        ) : (
          <div id="branch-list" className="mt-2 max-h-52 min-h-28 flex-1 overflow-auto rounded-md border border-zinc-800 md:max-h-none">
            {visible.length === 0 ? (
              <p id="branch-list-empty" className="px-2 py-3 text-sm text-zinc-500">
                {query.trim() ? "No branches match." : "No branches yet."}
              </p>
            ) : (
              <ul id="branch-list-items" className="p-1">
                {visible.map((branch, index) => {
                  const id = branchDomId(branch, index);
                  const marked = deleting !== null && sameBranch(deleting.branch, branch);
                  const active = branch === selected;
                  // Checkout and delete take a short name. Never route a remote action to a local namesake.
                  const collision = branch.kind === "remote" && locals.has(branch.name);
                  const canSwitch = !branch.current && !collision &&
                    (branch.kind === "local" || !locals.has(branch.name.slice(branch.name.indexOf("/") + 1)));
                  const deleteLabel = branch.linkedWorktree ? `Remove worktree for ${branch.name}`
                    : branch.kind === "remote" ? `Delete ${branch.name} from the remote` : `Delete ${branch.name}`;
                  const deleteId = `${id}-${branch.linkedWorktree ? "remove-worktree" : "delete"}`;
                  return (
                    <li
                      id={`${id}-item`}
                      key={branchKey(branch)}
                      className={cn("group flex items-center gap-1 rounded-md px-1 hover:bg-zinc-800", active && "bg-sky-950/70 hover:bg-sky-950", marked && "bg-red-950/40")}
                    >
                      <button
                        id={id}
                        type="button"
                        aria-pressed={active}
                        disabled={locked}
                        title={`Preview ${branch.name}${branch.upstream ? " · tracks " + branch.upstream : ""}`}
                        onClick={() => { setSelectedKey(branchKey(branch)); setDeleting(null); setActionError(null); }}
                        className="flex min-w-0 flex-1 items-center gap-2 rounded px-1 py-2 text-left text-sm disabled:opacity-50"
                      >
                        {branch.kind === "remote" ? <Cloud id={`${id}-kind`} aria-label="Remote" className="size-3.5 shrink-0 text-zinc-400" /> : (
                          <GitBranch id={`${id}-kind`} aria-label="Local" className={cn("size-3.5 shrink-0", branch.current ? "text-emerald-400" : "text-zinc-400")} />
                        )}
                        <span id={`${id}-name`} className={cn("min-w-0 truncate", active ? "text-sky-200" : "text-zinc-200")}>{branch.name}</span>
                        {branch.current && <span id={`${id}-current`} className="ml-auto text-xs text-emerald-400">Current</span>}
                      </button>
                      {canSwitch && (
                        <Button
                          id={`${id}-switch`}
                          size="xs"
                          aria-label={branch.worktreePath ? `Open worktree for ${branch.name}` : `Switch to ${branch.name}`}
                          title={branch.worktreePath ?? `Switch to ${branch.name}. Uncommitted changes come along when they fit.`}
                          disabled={locked}
                          onClick={() => void openBranch(branch)}
                        >
                          {branch.worktreePath ? "Open worktree" : "Switch"}
                        </Button>
                      )}
                      {(branch.linkedWorktree || (!branch.current && !branch.worktreePath && !collision)) && (
                        <Button
                          id={deleteId}
                          size="xs"
                          variant="ghost"
                          className={cn("shrink-0 text-zinc-500 hover:text-red-400", marked && "text-red-400")}
                          disabled={locked}
                          title={deleteLabel}
                          aria-label={deleteLabel}
                          onClick={() => askDelete(branch)}
                        >
                          <Trash2 id={`${deleteId}-icon`} className="size-3.5" />
                        </Button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}
        {deleting ? (
          <div id="branch-delete-panel" className="mt-3 rounded-md border border-red-900/60 bg-red-950/20 p-3">
            <p id="branch-delete-copy" className="text-sm wrap-anywhere text-zinc-200">
              {deleting.kind === "worktree"
                ? `Remove the checkout at ${deleting.path}? This keeps ${deleting.branch.name} and its commits.`
                : deleting.branch.kind === "remote"
                ? `Delete ${deleting.branch.name} from the remote? This affects everyone using it.`
                : deleting.step === "force"
                  ? `${deleting.branch.name} has commits that aren't merged. Force delete loses them unless they are pushed elsewhere.`
                  : `Delete branch ${deleting.branch.name}?`}
            </p>
            {deleting.kind === "worktree" ? (
              <>
                <label id="branch-remove-worktree-ignored-label" htmlFor="branch-remove-worktree-ignored" className="mt-2 flex items-center gap-2 text-sm text-zinc-300">
                  <input
                    id="branch-remove-worktree-ignored"
                    type="checkbox"
                    checked={deleting.includeIgnored}
                    disabled={locked}
                    onChange={(event) => {
                      setActionError(null);
                      setDeleting({ ...deleting, includeIgnored: event.target.checked });
                    }}
                    className="accent-red-500"
                  />
                  Also remove ignored files
                </label>
                <label id="branch-remove-worktree-force-label" htmlFor="branch-remove-worktree-force" className="mt-2 flex items-start gap-2 text-sm text-red-300">
                  <input
                    id="branch-remove-worktree-force"
                    type="checkbox"
                    checked={deleting.force}
                    disabled={locked}
                    onChange={(event) => {
                      setActionError(null);
                      setDeleting({ ...deleting, force: event.target.checked });
                    }}
                    className="mt-1 accent-red-500"
                  />
                  Force removal and permanently discard uncommitted changes and untracked files
                </label>
              </>
            ) : deleting.branch.kind === "local" && deleting.branch.upstream ? (
              <label id="branch-delete-remote-label" htmlFor="branch-delete-remote" className="mt-2 flex items-center gap-2 text-sm text-zinc-300">
                <input
                  id="branch-delete-remote"
                  type="checkbox"
                  checked={deleting.remote}
                  disabled={locked}
                  onChange={(event) => setDeleting({ ...deleting, remote: event.target.checked })}
                  className="accent-red-500"
                />
                <span id="branch-delete-remote-text">
                  Also delete {deleting.branch.name} on the remote ({deleting.branch.upstream})
                </span>
              </label>
            ) : null}
            <div id="branch-delete-actions" className="mt-3 flex justify-end gap-2">
              <Button id="branch-delete-cancel" variant="ghost" size="sm" disabled={pending !== null} onClick={() => setDeleting(null)}>
                <span id="branch-delete-cancel-label">Cancel</span>
              </Button>
              <Button
                id="branch-delete-confirm"
                variant="destructive"
                size="sm"
                disabled={locked}
                onClick={() => void runDelete()}
              >
                <span id="branch-delete-confirm-label">
                  {deleting.kind === "worktree"
                    ? deleting.force ? "Force remove" : "Remove worktree"
                    : deleting.branch.kind === "remote" ? "Delete from remote" : deleting.step === "force" ? "Force delete" : "Delete"}
                </span>
              </Button>
            </div>
          </div>
        ) : null}
        {pending ? (
          <p id="branch-dialog-pending" className="mt-3 text-xs text-zinc-400">
            {pendingLabel(pending)}
          </p>
        ) : null}
        {shownError ? (
          <p id="branch-dialog-error" className="mt-3 text-sm wrap-anywhere text-red-400">
            {shownError}
          </p>
        ) : null}
        <form id="branch-create-form" className="mt-4 border-t border-zinc-800 pt-3" onSubmit={(event) => void create(event)}>
          <label
            id="branch-create-label"
            htmlFor="branch-create-name"
            className="mb-1 block text-xs font-semibold tracking-wide text-zinc-500 uppercase"
          >
            New branch
          </label>
          <p id="branch-create-hint" className="mb-2 text-xs text-zinc-500">
            {dirty ? "Starts at HEAD and keeps uncommitted changes." : "Starts at HEAD, even when previewing another branch."}
          </p>
          <div id="branch-create-row" className="flex gap-2">
            <input
              id="branch-create-name"
              ref={nameRef}
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                setActionError(null);
              }}
              disabled={locked}
              autoComplete="off"
              spellCheck={false}
              placeholder="Branch name"
              className={fieldClass}
            />
            <Button id="branch-create-submit" variant="primary" type="submit" disabled={locked || name.trim().length === 0}>
              <span id="branch-create-submit-label">{pending?.kind === "create" ? "Creating…" : "Create"}</span>
            </Button>
          </div>
        </form>
      </section>
      {selected && !loading ? (
        <BranchPreviewPanel
          key={branchKey(selected)}
          repoPath={repoPath}
          head={selected}
          branches={branches}
          baseKey={baseKey}
          onBaseChange={setBaseKey}
          onSwap={(base) => {
            setQuery("");
            setBaseKey(branchKey(selected));
            setSelectedKey(branchKey(base));
          }}
          defaultBranch={status?.defaultBranch}
          github={status?.github === true && !status.gist && !status.error}
          locked={locked || !!deleting}
          onCreatePr={onCreatePr}
        />
      ) : (
        <p id="branch-preview-empty" className="m-auto p-5 text-sm text-zinc-400">
          {loading ? "Loading branches…" : loadError ? "Reload branches to try again." : "Select a branch to compare."}
        </p>
      )}
    </Dialog>
  );
}
