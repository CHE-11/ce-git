import { ArrowRightLeft, FileDiff, GitBranch, GitCommitHorizontal, GitPullRequestCreate, Loader2, RefreshCw } from "lucide-react";
import { useEffect, useState } from "react";
import type { BranchPreview, FileChange, FilePatch, RepoBranch, RepoDiff } from "../../../types/git";
import { branchKey, preferredBase, useBranchPreview } from "../lib/branch-preview";
import { cn } from "../lib/cn";
import { statusMark } from "../lib/file-status";
import { branchFileDiff, fileDiff, repoDiff } from "../lib/git-client";
import { messageOf } from "../lib/tree";
import { Button } from "./Button";
import { DiffView } from "./RepoDetails/DiffView";

type Props = {
  repoPath: string;
  head: RepoBranch;
  branches: RepoBranch[];
  baseKey: string;
  onBaseChange: (key: string) => void;
  onSwap: (base: RepoBranch) => void;
  defaultBranch?: string | null;
  github: boolean;
  locked: boolean;
  onCreatePr: (preview: BranchPreview) => void;
};

type PreviewFile = FileChange & Partial<Pick<BranchPreview["files"][number], "additions" | "deletions">>;

function FileDiffPanel({ repo, preview, file }: { repo: string; preview?: BranchPreview; file: FileChange }) {
  const [patch, setPatch] = useState<FilePatch>();
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    const request = preview ? branchFileDiff(repo, preview.mergeBase, preview.comparison.headSha, file) : fileDiff(repo, file);
    void request
      .then((result) => { if (active) setPatch(result); })
      .catch((failure) => { if (active) setError(messageOf(failure)); });
    return () => { active = false; };
  }, [repo, preview, file, attempt]);

  if (error) {
    return (
      <div id="branch-file-error" role="alert" className="p-3 text-xs text-red-300">
        {error}
        <Button id="branch-file-retry" size="xs" className="ml-2" onClick={() => { setError(""); setAttempt(attempt + 1); }}>Retry</Button>
      </div>
    );
  }
  if (!patch) return <p id="branch-file-loading" role="status" className="p-3 text-xs text-zinc-400">Loading diff…</p>;
  return <DiffView idPrefix="branch-" patch={patch.patch} truncated={patch.truncated} filePath={patch.path} />;
}

function PreviewFiles({ repo, preview, files }: { repo: string; preview?: BranchPreview; files: PreviewFile[] }) {
  const [query, setQuery] = useState("");
  const [path, setPath] = useState("");
  const needle = query.trim().toLowerCase();
  const visible = files.filter((file) => !needle || file.path.toLowerCase().includes(needle) || file.previousPath?.toLowerCase().includes(needle));
  const selected = visible.find((file) => file.path === path) ?? visible[0];
  return (
    <div id="branch-preview-files" className="flex min-h-0 flex-1 flex-col lg:flex-row">
      <div id="branch-files-pane" className="flex max-h-36 shrink-0 flex-col border-b border-zinc-800 lg:max-h-none lg:w-[32%] lg:border-r lg:border-b-0">
        <input
          id="branch-files-filter"
          type="search"
          aria-label="Filter changed files"
          placeholder="Filter files"
          className="m-2 rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-xs outline-none focus:border-sky-500"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <div id="branch-files-list" className="min-h-0 overflow-auto pb-1">
          {visible.length === 0 && <p id="branch-files-empty" className="px-3 py-1 text-xs text-zinc-400">No matching files.</p>}
          {visible.map((file, index) => {
            const id = `branch-file-${index}`;
            const mark = statusMark(file.status);
            const slash = file.path.lastIndexOf("/");
            const label = file.previousPath ? `${file.previousPath} → ${file.path}` : file.path;
            return (
              <button
                id={id}
                key={file.path}
                type="button"
                title={`${file.status} · ${label}`}
                aria-pressed={file === selected}
                className={cn("flex w-full items-center gap-2 px-2 py-1.5 text-left text-xs hover:bg-zinc-800", file === selected && "bg-sky-950/70 text-sky-100")}
                onClick={() => setPath(file.path)}
              >
                <span id={`${id}-mark`} aria-label={mark.label} className={cn("w-3 shrink-0 text-center font-mono", mark.className)}>
                  {mark.letter}
                </span>
                <span id={`${id}-path`} className="min-w-0 flex-1">
                  <span id={`${id}-name`} className="block truncate">{file.path.slice(slash + 1)}</span>
                  {(file.previousPath || slash > 0) && (
                    <span id={`${id}-folder`} className="block truncate text-[11px] text-zinc-400">
                      {file.previousPath ? `from ${file.previousPath}` : file.path.slice(0, slash)}
                    </span>
                  )}
                </span>
                {file.additions === null ? <span id={`${id}-binary`} className="text-zinc-400">Binary</span> : file.additions !== undefined && (
                  <span id={`${id}-counts`} className="shrink-0 text-[11px] tabular-nums">
                    <span id={`${id}-added`} className="text-emerald-400">+{file.additions}</span>{" "}
                    <span id={`${id}-removed`} className="text-red-400">−{file.deletions}</span>
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>
      {selected && <FileDiffPanel key={selected.path} repo={repo} preview={preview} file={selected} />}
    </div>
  );
}

function PreviewDetails({ repo, preview }: { repo: string; preview: BranchPreview }) {
  const { files, commits, ahead, behind } = preview;
  const [showCommits, setShowCommits] = useState(files.length === 0);
  const additions = files.reduce((total, file) => total + (file.additions ?? 0), 0);
  const deletions = files.reduce((total, file) => total + (file.deletions ?? 0), 0);
  const tab = "inline-flex items-center gap-1.5 border-b-2 px-2 py-2 text-xs font-medium";
  const tone = (active: boolean) => active ? "border-sky-400 text-sky-200" : "border-transparent text-zinc-400 hover:text-white";
  return (
    <>
      <div id="branch-summary" className="flex flex-wrap items-center gap-x-2 border-y border-zinc-800 bg-zinc-900/60 px-2">
        <button id="branch-files-tab" type="button" aria-pressed={!showCommits} className={cn(tab, tone(!showCommits))} onClick={() => setShowCommits(false)}>
          <FileDiff id="branch-files-icon" className="size-3.5" /> Files {files.length}
        </button>
        <button id="branch-commits-tab" type="button" aria-pressed={showCommits} className={cn(tab, tone(showCommits))} onClick={() => setShowCommits(true)}>
          <GitCommitHorizontal id="branch-commits-icon" className="size-4" /> Commits {ahead}
        </button>
        <span id="branch-stat-counts" className="flex gap-1 text-xs font-medium tabular-nums">
          <span id="branch-additions" className="text-emerald-400">+{additions}</span>
          <span id="branch-deletions" className="text-red-400">−{deletions}</span>
        </span>
        <span id="branch-divergence" className="ml-auto py-1 pr-1 text-xs text-zinc-400">{ahead} ahead · {behind} behind</span>
      </div>
      {!ahead ? (
        <p id="branch-no-commits" className="m-auto max-w-sm p-6 text-center text-sm text-zinc-400">
          {behind ? "The base already includes all commits from this branch." : "Both branches point to the same commit."}
        </p>
      ) : showCommits ? (
        <div id="branch-preview-commits" className="min-h-0 flex-1 divide-y divide-zinc-800 overflow-auto">
          {commits.length < ahead && <p id="branch-log-limit" className="px-4 py-2 text-xs text-zinc-400">Showing the latest {commits.length} of {ahead} commits.</p>}
          {commits.map((commit) => {
            const id = `branch-commit-${commit.sha}`;
            return (
              <div id={id} key={commit.sha} className="flex items-start gap-3 px-4 py-3">
                <code id={`${id}-hash`} title={commit.sha} className="mt-0.5 text-xs text-sky-300">{commit.sha.slice(0, 7)}</code>
                <div id={`${id}-info`} className="min-w-0 text-sm wrap-anywhere">
                  <p id={`${id}-subject`} className="font-medium">{commit.subject}</p>
                  <p id={`${id}-meta`} className="mt-0.5 text-xs text-zinc-400">{commit.author} · {new Date(commit.committedAt * 1000).toLocaleString()}</p>
                  {commit.body && <p id={`${id}-body`} className="mt-2 text-xs whitespace-pre-wrap text-zinc-300">{commit.body}</p>}
                </div>
              </div>
            );
          })}
        </div>
      ) : files.length ? (
        <PreviewFiles repo={repo} preview={preview} files={files} />
      ) : <p id="branch-no-files" className="p-4 text-sm text-zinc-400">These commits leave no net file changes.</p>}
    </>
  );
}

function WorktreeChanges({ path }: { path: string }) {
  const [result, setResult] = useState<{ diff: RepoDiff } | { error: string }>();
  useEffect(() => {
    let active = true;
    void repoDiff(path)
      .then((diff) => { if (active) setResult({ diff }); })
      .catch((error) => { if (active) setResult({ error: messageOf(error) }); });
    return () => { active = false; };
  }, [path]);

  if (!result) return <p id="branch-worktree-loading" role="status" className="p-4 text-sm text-zinc-400">Loading worktree changes…</p>;
  if ("error" in result) return <p id="branch-worktree-error" role="alert" className="p-4 text-sm wrap-anywhere text-red-300">{result.error}</p>;
  if (!result.diff.files.length) return <p id="branch-worktree-clean" className="p-4 text-sm text-zinc-400">No uncommitted changes in this worktree.</p>;
  return <PreviewFiles repo={path} files={result.diff.files} />;
}

export function BranchPreviewPanel(props: Props) {
  const { head, locked } = props;
  const worktree = !head.current ? head.worktreePath : null;
  const [showWorktree, setShowWorktree] = useState(true);
  const [worktreeRevision, setWorktreeRevision] = useState(0);

  return (
    <section id="branch-preview" aria-label="Branch preview" className="flex h-[65vh] min-h-80 min-w-0 flex-col bg-zinc-950/60 md:h-full">
      {worktree && (
        <div id="branch-worktree-header" className="flex flex-wrap items-center gap-2 border-b border-zinc-800 px-4 py-2">
          <Button id="branch-worktree-tab" size="sm" variant={showWorktree ? "secondary" : "ghost"} aria-pressed={showWorktree} disabled={locked} onClick={() => setShowWorktree(true)}>
            Worktree changes
          </Button>
          <Button id="branch-comparison-tab" size="sm" variant={showWorktree ? "ghost" : "secondary"} aria-pressed={!showWorktree} disabled={locked} onClick={() => setShowWorktree(false)}>
            Compare commits
          </Button>
          {showWorktree && (
            <Button id="branch-worktree-refresh" size="sm" variant="ghost" className="ml-auto" aria-label="Reload worktree changes" title={worktree} disabled={locked} onClick={() => setWorktreeRevision((revision) => revision + 1)}>
              <RefreshCw id="branch-worktree-refresh-icon" className="size-4" />
            </Button>
          )}
        </div>
      )}
      {worktree && showWorktree ? <WorktreeChanges key={`${worktree}:${worktreeRevision}`} path={worktree} /> : <BranchComparison {...props} />}
    </section>
  );
}

function BranchComparison({ repoPath, head, branches, baseKey, onBaseChange, onSwap, defaultBranch, github, locked, onCreatePr }: Props) {
  const options = branches.filter((branch) => branchKey(branch) !== branchKey(head));
  const base = options.find((branch) => branchKey(branch) === baseKey) ?? preferredBase(branches, head, defaultBranch);
  const { preview, error, reload } = useBranchPreview(repoPath, head, base);
  const reason = github ? preview?.blockedReason : "Pull requests require a GitHub origin.";
  const needsPush = preview?.target && preview.target.remoteSha !== preview.comparison.headSha;
  return (
    <>
      <div id="branch-comparison" className="space-y-2 px-4 py-3">
        <div id="branch-compare-row" className="flex flex-wrap items-center gap-2 text-sm">
          <GitBranch id="branch-source-icon" className="size-4 shrink-0 text-sky-400" />
          <span id="branch-source" title={head.name} className="max-w-[40%] truncate font-semibold text-sky-200">{head.name}</span>
          <Button id="branch-swap" size="sm" variant="ghost" disabled={locked || !base} title="Swap source and base" aria-label="Swap source and base" onClick={() => base && onSwap(base)}>
            <ArrowRightLeft id="branch-range-icon" className="size-4" />
          </Button>
          <label id="branch-base-label" htmlFor="branch-base" className="text-xs text-zinc-400">Base</label>
          <select
            id="branch-base"
            className="h-8 min-w-24 flex-1 truncate rounded-md border border-zinc-700 bg-zinc-900 px-2 text-sm focus:border-sky-500"
            value={base ? branchKey(base) : ""}
            disabled={locked || !base}
            onChange={(event) => onBaseChange(event.target.value)}
          >
            {options.map((branch, i) => (
              <option id={`branch-base-${i}`} key={branchKey(branch)} value={branchKey(branch)}>
                {branch.name} · {branch.kind}
              </option>
            ))}
          </select>
          <Button id="branch-preview-refresh" size="sm" variant="ghost" title="Reload local comparison" aria-label="Reload local comparison" disabled={locked || !base} onClick={reload}>
            <RefreshCw id="branch-preview-refresh-icon" className="size-3.5" />
          </Button>
        </div>
        {preview && (
          <div id="branch-pr-row" className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <p id="branch-pr-note" className="min-w-0 flex-1 wrap-anywhere text-zinc-400">
              {reason ?? (needsPush ? `Submitting will push to origin/${preview.target?.head} first.` : "Already pushed to origin.")}
            </p>
            <Button id="branch-create-pr" size="sm" variant="primary" disabled={locked || !github || !preview.target} onClick={() => onCreatePr(preview)}>
              <GitPullRequestCreate id="branch-create-pr-icon" className="size-4" /> Create PR
            </Button>
          </div>
        )}
      </div>
      {!base ? <p id="branch-no-base" className="p-4 text-sm text-zinc-400">Create another branch or fetch remote branches to compare commits.</p>
        : error ? <p id="branch-preview-error" role="alert" className="p-4 text-sm wrap-anywhere text-red-300">{error}</p>
        : preview ? <PreviewDetails key={`${branchKey(base)}:${preview.comparison.headSha}:${preview.comparison.baseSha}`} repo={repoPath} preview={preview} />
        : <p id="branch-preview-loading" role="status" className="m-auto flex items-center gap-2 text-sm text-zinc-400"><Loader2 id="branch-loading-icon" className="size-4 animate-spin" /> Comparing commits…</p>}
    </>
  );
}
