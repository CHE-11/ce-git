import { ArrowDownToLine, ArrowUpToLine, ChevronDown, ChevronsDownUp, ChevronsUpDown, GitGraph as GitGraphIcon, GitPullRequest, GitPullRequestCreate, Loader2, RefreshCw, Shield, Upload } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { AiPrompts, ChangeTextSnippet, LastCommit, PublishRequest, PullRequestCounts, RepoDiff, RepoStatus, StashEntry, StashFile, StashFileView, StashKeepSource, UndoSummary } from "../../../../types/git";
import type { DiffReveal } from "../../lib/diff-reveal";
import type { EditorId } from "../../lib/editors";
import { fileDiff, stashFileSides, stashFiles as listStashFiles } from "../../lib/git-client";
import { patchForPath } from "../../lib/diff";
import { pullRequestAvailability, type RunPullRequestAction } from "../../lib/pull-requests";
import { baseName, isUnpublished, messageOf } from "../../lib/tree";
import { Badge } from "../Badge";
import { Button } from "../Button";
import { ChangedFiles, type ChangeFileHandlers } from "./ChangedFiles/ChangedFiles";
import type { CommitRiskActions } from "../CommitRiskNotice";
import { CommitBox } from "./CommitBox";
import { PublishDialog } from "../Dialogs/PublishDialog";
import { DiffView } from "./DiffView";
import { StashFileCompare } from "./ChangedFiles/StashFileCompare";
import { GitGraph } from "../GitGraph/GitGraph";
import { PullRequests } from "../PullRequests/PullRequests";
import { UndoBanner } from "../Toolbar/UndoBanner";

function CommitCountBadge({ id, count, tone }: { id: string; count: number; tone: "pull" | "push" }) {
  if (count <= 0) {
    return null;
  }
  return (
    <span
      id={id}
      className={`inline-flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] leading-none font-semibold tabular-nums ${
        tone === "pull" ? "bg-sky-950 text-sky-100" : "bg-emerald-950 text-emerald-300"
      }`}
    >
      {count}
    </span>
  );
}

type LoadedFilePatch = {
  key: string;
  diff: RepoDiff | null;
  patch: string;
  truncated: boolean;
};

function commitCountLabel(count: number) {
  return `${count} ${count === 1 ? "commit" : "commits"}`;
}

type RepoDetailProps = {
  path: string | null;
  status: RepoStatus | null;
  diff: RepoDiff | null;
  diffLoading: boolean;
  commitMessage: string;
  commitDescription: string;
  commitPrompts: AiPrompts;
  selectedPrompt: number;
  busy: boolean;
  generating: boolean;
  openaiReady: boolean | null;
  onCommitMessage: (message: string) => void;
  onCommitDescription: (description: string) => void;
  onSelectedPrompt: (slot: number) => void;
  onGenerate: () => void;
  onCommit: () => void;
  onRefresh: () => void | Promise<void>;
  refreshing: boolean;
  onPull: () => void;
  onPush: () => void;
  onPublish: (request: PublishRequest) => Promise<void>;
  fileHandlers: ChangeFileHandlers;
  riskActions: CommitRiskActions;
  focusPath: string | null;
  onFocusHandled: () => void;
  stashes: StashEntry[];
  onRestoreStash: (id: string) => void;
  onApplyStash: (id: string) => void;
  onDropStash: (id: string) => void;
  onRestoreAllStashes: () => void;
  onDropAllStashes: () => void;
  onKeepStashFile: (id: string, path: string, source: StashKeepSource) => void;
  menuEditors: readonly EditorId[];
  graphOpen: boolean;
  onToggleGraph: () => void;
  prsOpen: boolean;
  onTogglePrs: () => void;
  prCounts: PullRequestCounts | null;
  prFocus: { number: number | null; nonce: number };
  onOpenPr: (number: number) => void;
  onCreatePr: () => void;
  runPr: RunPullRequestAction;
  onPrChanged: () => void;
  onOpenBranches: () => void;
  undo: UndoSummary | null;
  onUndo: () => void;
  headCommit: LastCommit | null;
  onAmend: () => void;
  onUncommit: () => void;
  securityOpen: boolean;
  onToggleSecurity: () => void;
};

function SecurityBadge({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  return (
    <Badge id="badge-security" tone={open ? "violet" : "grey"} title="Security checks" pressed={open} onClick={onToggle}>
      <Shield id="badge-security-icon" className="size-3.5" />
      <span id="badge-security-label" className="ml-1 text-[8px]">
        Security
      </span>
    </Badge>
  );
}

export function RepoDetail({
  path,
  status,
  diff,
  diffLoading,
  commitMessage,
  commitDescription,
  commitPrompts,
  selectedPrompt,
  busy,
  generating,
  openaiReady,
  onCommitMessage,
  onCommitDescription,
  onSelectedPrompt,
  onGenerate,
  onCommit,
  onRefresh,
  refreshing,
  onPull,
  onPush,
  onPublish,
  fileHandlers,
  riskActions,
  focusPath,
  onFocusHandled,
  stashes,
  onRestoreStash,
  onApplyStash,
  onDropStash,
  onRestoreAllStashes,
  onDropAllStashes,
  onKeepStashFile,
  menuEditors,
  graphOpen,
  onToggleGraph,
  prsOpen,
  onTogglePrs,
  prCounts,
  prFocus,
  onOpenPr,
  onCreatePr,
  runPr,
  onPrChanged,
  onOpenBranches,
  undo,
  onUndo,
  headCommit,
  onAmend,
  onUncommit,
  securityOpen,
  onToggleSecurity,
}: RepoDetailProps) {
  const files = diff?.files ?? [];
  const untrackedCount = files.filter((file) => file.status === "untracked").length;
  const changedCount = files.length - untrackedCount;
  const [dismissedUndo, setDismissedUndo] = useState<string | null>(null);
  const undoKey = undo ? `${undo.createdAt}:${undo.label}` : null;
  const visitStartedAt = useRef(Math.floor(Date.now() / 1000));
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const [diffReveal, setDiffReveal] = useState<DiffReveal | null>(null);
  const [publishOpen, setPublishOpen] = useState(false);
  const [headerCollapsed, setHeaderCollapsed] = useState(false);
  const [stashId, setStashId] = useState<string | null>(null);
  const [stashFileList, setStashFileList] = useState<StashFile[]>([]);
  const [stashFilePath, setStashFilePath] = useState<string | null>(null);
  const [stashFilesLoading, setStashFilesLoading] = useState(false);
  const [stashView, setStashView] = useState<StashFileView | null>(null);
  const [stashViewLoading, setStashViewLoading] = useState(false);
  const reportErrorRef = useRef(fileHandlers.reportError);
  reportErrorRef.current = fileHandlers.reportError;
  const [selectionRepo, setSelectionRepo] = useState(path);
  if (selectionRepo !== path) {
    setSelectionRepo(path);
    visitStartedAt.current = Math.floor(Date.now() / 1000);
    setDismissedUndo(null);
    setSelectedPath(null);
    setDiffReveal(null);
    setPublishOpen(false);
    setStashId(null);
    setStashFileList([]);
    setStashFilePath(null);
    setStashView(null);
  }
  // The notice is for an undo recorded during this visit. Older steps stay in the repository menu.
  const showUndoBanner = undo !== null && undo.createdAt >= visitStartedAt.current && undoKey !== dismissedUndo;
  useEffect(() => {
    if (!showUndoBanner || undo?.action !== "discard-change") {
      return;
    }
    const timer = window.setTimeout(() => setDismissedUndo(undoKey), 10_000);
    return () => window.clearTimeout(timer);
  }, [path, showUndoBanner, undo?.action, undoKey]);

  useEffect(() => {
    if (stashId && !stashes.some((stash) => stash.id === stashId)) {
      setStashId(null);
    }
  }, [stashes, stashId]);
  const selectedStash = stashes.find((stash) => stash.id === stashId) ?? null;
  useEffect(() => {
    setStashFileList([]);
    setStashFilePath(null);
    setStashView(null);
  }, [path, stashId]);
  useEffect(() => {
    if (!path || !stashId) {
      setStashFileList([]);
      setStashFilePath(null);
      setStashFilesLoading(false);
      return;
    }
    let cancelled = false;
    const requested = stashId;
    setStashFilesLoading(true);
    void listStashFiles(path, requested)
      .then((next) => {
        if (cancelled) {
          return;
        }
        setStashFileList(next);
        setStashFilePath((current) => (current && next.some((file) => file.path === current) ? current : (next[0]?.path ?? null)));
      })
      .catch((caught) => {
        if (!cancelled) {
          setStashFileList([]);
          setStashFilePath(null);
          reportErrorRef.current(messageOf(caught));
        }
      })
      .finally(() => {
        if (!cancelled) {
          setStashFilesLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [path, stashId, selectedStash?.committedAt, selectedStash?.message]);
  useEffect(() => {
    if (!path || !stashId || !stashFilePath) {
      setStashView(null);
      setStashViewLoading(false);
      return;
    }
    let cancelled = false;
    const requestedId = stashId;
    const requestedPath = stashFilePath;
    setStashViewLoading(true);
    void stashFileSides(path, requestedId, requestedPath)
      .then((next) => {
        if (!cancelled) {
          setStashView(next);
        }
      })
      .catch((caught) => {
        if (!cancelled) {
          setStashView(null);
          reportErrorRef.current(messageOf(caught));
        }
      })
      .finally(() => {
        if (!cancelled) {
          setStashViewLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [path, stashId, stashFilePath, selectedStash?.committedAt, selectedStash?.message]);
  const selectedFile = files.find((file) => file.path === selectedPath) ?? files[0] ?? null;
  const selectedPatch = patchForPath(diff?.patch ?? "", selectedFile?.path ?? null);
  const sliceUsable = selectedPatch.text.length > 0 && !selectedPatch.truncated;
  const fileKey = path && selectedFile ? `${path}\u0000${selectedFile.status}\u0000${selectedFile.path}` : null;
  const needsFetch = fileKey !== null && !sliceUsable;
  const [loadedFile, setLoadedFile] = useState<LoadedFilePatch | null>(null);
  useEffect(() => {
    if (!path || !selectedFile || !fileKey || !needsFetch) {
      return;
    }
    let cancelled = false;
    const requestedDiff = diff;
    void fileDiff(path, selectedFile)
      .then((next) => {
        if (!cancelled) {
          setLoadedFile({ key: fileKey, diff: requestedDiff, patch: next.patch, truncated: next.truncated });
        }
      })
      .catch((caught) => {
        if (!cancelled) {
          setLoadedFile({ key: fileKey, diff: requestedDiff, patch: "", truncated: false });
          reportErrorRef.current(messageOf(caught));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [path, fileKey, needsFetch, diff]);
  const fetched = needsFetch && loadedFile?.key === fileKey && loadedFile.diff === diff ? loadedFile : null;
  const viewPatch = fetched ? { text: fetched.patch, truncated: fetched.truncated } : selectedPatch;
  const viewLoading = needsFetch && !fetched;

  if (!path) {
    return (
      <section id="repo-detail" className="flex min-w-0 flex-1 flex-col bg-zinc-950">
        <header id="repo-detail-empty-header" className="border-b border-zinc-800 px-4 py-3 select-none">
          <div id="repo-detail-empty-badges" className="flex flex-wrap gap-1.5">
            <SecurityBadge open={securityOpen} onToggle={onToggleSecurity} />
          </div>
        </header>
        <div id="repo-detail-empty-wrap" className="flex flex-1 items-center justify-center">
          <p id="repo-detail-empty" className="text-sm text-zinc-500">
            Select a repository to see its changes.
          </p>
        </div>
      </section>
    );
  }

  const name = status?.name ?? baseName(path);
  const localOnly = status?.localOnly === true && !status?.error;
  const unpublished = status !== null && isUnpublished(status);
  const published = status !== null && status.github !== null && !status.error;
  const canPublish = unpublished && Boolean(status?.hasCommits) && !busy;
  const publishTitle = status !== null && !status.hasCommits ? "Commit something before publishing" : "Publish to GitHub or as a gist";
  const ahead = status?.ahead ?? 0;
  const behind = status?.behind ?? 0;
  const untrackedBranch = Boolean(status?.hasCommits) && status?.upstream == null && !status?.detached;
  const canPush = !busy && !localOnly && (ahead > 0 || untrackedBranch);
  const pushTitle = localOnly
    ? "This repository is local-only"
    : ahead > 0
      ? `Push ${commitCountLabel(ahead)}`
      : untrackedBranch
        ? "Push this branch and set its upstream"
        : "No commits to push";
  const pullTitle =
    behind > 0
      ? `Pull ${commitCountLabel(behind)}. A branch that is ahead is merged.`
      : "Pull the default branch. A branch that is ahead is merged.";
  const graphRefreshToken = status ? `${status.branch}:${status.ahead}:${status.behind}:${status.dirty ? 1 : 0}` : "";
  const githubRepo = status !== null && status.github === true && !status.gist && !status.error;
  const prAvailability = pullRequestAvailability(status);
  const branchPr = prCounts?.currentBranchPr ?? null;
  const openPrs = prCounts?.open ?? 0;

  return (
    <section id="repo-detail" className="flex min-w-0 flex-1 flex-col bg-zinc-950">
      <header id="repo-detail-header" className="border-b border-zinc-800 px-4 py-3 select-none">
        <div id="repo-detail-title-row" className="flex items-center justify-between gap-3">
          <h2 id="repo-detail-name" className="min-w-0 truncate text-lg font-semibold text-zinc-100">
            {name}
          </h2>
          <div id="repo-detail-actions" className="flex shrink-0 items-center gap-1.5">
            <Button
              id="repo-refresh-button"
              variant="secondary"
              size="sm"
              className={refreshing ? "size-7 px-0 disabled:opacity-100" : "size-7 px-0"}
              onClick={onRefresh}
              disabled={busy || refreshing}
              aria-busy={refreshing}
              aria-label="Refresh this repository"
              title="Refresh this repository and check for remote commits that are not local"
            >
              {refreshing ? (
                <Loader2 id="repo-refresh-spinner" className="size-3.5 animate-spin" />
              ) : (
                <RefreshCw id="repo-refresh-icon" className="size-3.5" />
              )}
            </Button>
            {unpublished ? (
              <span id="repo-publish-wrap" className="inline-flex" title={publishTitle}>
                <Button
                  id="repo-publish-button"
                  variant="primary"
                  size="sm"
                  className="bg-violet-600 hover:bg-violet-500 disabled:pointer-events-none"
                  onClick={() => setPublishOpen(true)}
                  disabled={!canPublish}
                  title={publishTitle}
                >
                  <Upload id="repo-publish-icon" className="size-3.5" />
                  <span id="repo-publish-label">Publish</span>
                </Button>
              </span>
            ) : null}
            {githubRepo && branchPr !== null ? (
              <Button
                id="repo-branch-pr-button"
                variant="secondary"
                size="sm"
                className="text-emerald-300"
                onClick={() => onOpenPr(branchPr)}
                title={`Open pull request #${branchPr} for ${status?.branch ?? "this branch"}`}
              >
                <GitPullRequest id="repo-branch-pr-icon" className="size-3.5" />
                <span id="repo-branch-pr-label">PR #{branchPr}</span>
              </Button>
            ) : githubRepo && prAvailability.canCreate ? (
              <Button id="repo-create-pr-button" variant="secondary" size="sm" onClick={onCreatePr} disabled={busy} title={prAvailability.reason}>
                <GitPullRequestCreate id="repo-create-pr-icon" className="size-3.5" />
                <span id="repo-create-pr-label">Create PR</span>
              </Button>
            ) : null}
            {published ? (
              <>
                <Button id="repo-pull-button" variant="primary" size="sm" onClick={onPull} disabled={busy} title={pullTitle}>
                  <ArrowDownToLine id="repo-pull-icon" className="size-3.5" />
                  <span id="repo-pull-label">Pull</span>
                  <CommitCountBadge id="repo-pull-count" count={behind} tone="pull" />
                </Button>
                <Button id="repo-push-button" variant="secondary" size="sm" onClick={onPush} disabled={!canPush} title={pushTitle}>
                  <ArrowUpToLine id="repo-push-icon" className="size-3.5" />
                  <span id="repo-push-label">Push</span>
                  <CommitCountBadge id="repo-push-count" count={ahead} tone="push" />
                </Button>
              </>
            ) : null}
          </div>
        </div>
        {headerCollapsed ? null : (
          <p id="repo-detail-path" className="truncate text-xs text-zinc-500" title={path}>
            {path}
          </p>
        )}
        <div id="repo-detail-badges" className="mt-2 flex flex-wrap gap-1.5">
          <Badge id="badge-graph" tone={graphOpen ? "violet" : "grey"} title="Commit graph" pressed={graphOpen} onClick={onToggleGraph}>
            <GitGraphIcon className="size-3.5" />
            <span className="ml-1 text-[8px] ">Commit Graph</span>
          </Badge>
          {githubRepo ? (
            <Badge id="badge-pull-requests" tone={prsOpen ? "violet" : "grey"} title="Pull requests on GitHub" pressed={prsOpen} onClick={onTogglePrs}>
              <GitPullRequest id="badge-pull-requests-icon" className="size-3.5" />
              <span id="badge-pull-requests-label" className="ml-1 text-[8px]">
                Pull Requests
              </span>
              {openPrs > 0 ? (
                <span id="badge-pull-requests-count" className="ml-1 rounded-full bg-emerald-900 px-1 text-[10px] leading-4 text-emerald-200 tabular-nums">
                  {openPrs}
                </span>
              ) : null}
            </Badge>
          ) : null}
          <SecurityBadge open={securityOpen} onToggle={onToggleSecurity} />
          <button
            id="badge-branch"
            type="button"
            title="Switch branch or create a new one for the current changes"
            aria-haspopup="dialog"
            disabled={busy}
            onClick={onOpenBranches}
            className="inline-flex items-center gap-0.5 rounded bg-sky-950 px-1.5 py-0.5 text-xs font-medium text-sky-300 hover:bg-sky-900 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <span id="badge-branch-name">{status?.branch ?? "…"}</span>
            <ChevronDown id="badge-branch-chevron" className="size-3" />
          </button>
          <button
            id="badge-details-toggle"
            type="button"
            aria-expanded={!headerCollapsed}
            aria-controls="repo-detail-path badge-status-group"
            title={headerCollapsed ? "Show the path and branch status" : "Hide the path and branch status"}
            onClick={() => setHeaderCollapsed((collapsed) => !collapsed)}
            className="inline-flex items-center gap-1 rounded bg-zinc-800 px-1.5 py-0.5 text-xs font-medium text-zinc-300 hover:bg-zinc-700 hover:text-zinc-200"
          >
            {headerCollapsed ? (
              <ChevronsUpDown id="badge-details-toggle-icon" className="size-3" />
            ) : (
              <ChevronsDownUp id="badge-details-toggle-icon" className="size-3" />
            )}
            <span id="badge-details-toggle-label" className="text-[8px]">
              {headerCollapsed ? "Expand" : "Collapse"}
            </span>
          </button>
          {headerCollapsed ? null : (
            <span id="badge-status-group" className="contents">
              {status?.gist ? (
                <Badge id="badge-gist" tone="violet" title="Origin is a GitHub gist">
                  Gist
                </Badge>
              ) : null}
              {localOnly ? (
                <Badge id="badge-local-only" tone="blue" title="Push is blocked. This repository is local-only.">
                  Local only
                </Badge>
              ) : null}
              {status?.upstream ? (
                <Badge id="badge-upstream">{status.upstream}</Badge>
              ) : (
                <Badge id="badge-upstream">No upstream</Badge>
              )}
              <Badge id="badge-ahead" tone={status && status.ahead > 0 ? "green" : "neutral"}>
                ↑ {status?.ahead ?? 0}
              </Badge>
              <Badge id="badge-behind" tone={status && status.behind > 0 ? "amber" : "neutral"}>
                ↓ {status?.behind ?? 0}
              </Badge>
              {status?.defaultBranch ? <Badge id="badge-default">default {status.defaultBranch}</Badge> : null}
              {status ? (
                status.dirty ? (
                  <Badge id="badge-dirty" tone="amber">
                    Uncommitted
                  </Badge>
                ) : (
                  <Badge id="badge-clean" tone="green">
                    Clean
                  </Badge>
                )
              ) : null}
            </span>
          )}
        </div>
        {status?.error ? (
          <p id="repo-detail-error" className="mt-2 text-sm text-red-400">
            {status.error}
          </p>
        ) : null}
      </header>
      {showUndoBanner && undo ? <UndoBanner undo={undo} busy={busy} onUndo={onUndo} onDismiss={() => setDismissedUndo(undoKey)} /> : null}
      {prsOpen && githubRepo ? (
        <PullRequests
          path={path}
          refreshToken={status ? `${status.branch}:${status.upstream ?? ""}:${status.ahead}` : ""}
          busy={busy}
          focusNumber={prFocus.number}
          focusNonce={prFocus.nonce}
          canCreate={prAvailability.canCreate}
          createTitle={prAvailability.reason}
          onCreate={onCreatePr}
          run={runPr}
          onChanged={onPrChanged}
        />
      ) : graphOpen ? (
        <GitGraph
          path={path}
          refreshToken={graphRefreshToken}
          branch={status?.detached ? null : (status?.branch ?? null)}
          changedCount={changedCount}
          untrackedCount={untrackedCount}
          busy={busy}
          onFilesRestored={async () => {
            await onRefresh();
            onToggleGraph();
          }}
          onBranchMoved={onRefresh}
          onUncommit={onUncommit}
        />
      ) : (
        <>
          <div id="repo-detail-body" className="flex min-h-0 flex-1">
            {diffLoading && !diff ? (
              <p id="repo-detail-loading" className="px-4 py-6 text-sm text-zinc-500">
                Loading changes…
              </p>
            ) : (
              <>
                <ChangedFiles
                  repoPath={path}
                  files={files}
                  selectedPath={selectedFile?.path ?? null}
                  focusPath={focusPath}
                  onFocusHandled={onFocusHandled}
                  busy={busy}
                  handlers={fileHandlers}
                  menuEditors={menuEditors}
                  stashes={stashes}
                  selectedStashId={stashId}
                  stashFiles={stashFileList}
                  stashFilesLoading={stashFilesLoading}
                  selectedStashPath={stashFilePath}
                  onSelect={(next, reveal?: ChangeTextSnippet) => {
                    setSelectedPath(next);
                    setDiffReveal(reveal ? { ...reveal, token: Date.now() } : null);
                  }}
                  onShowFile={() => setStashId(null)}
                  onSelectStash={setStashId}
                  onSelectStashFile={setStashFilePath}
                  onRestoreStash={onRestoreStash}
                  onApplyStash={onApplyStash}
                  onDropStash={onDropStash}
                  onRestoreAllStashes={onRestoreAllStashes}
                  onDropAllStashes={onDropAllStashes}
                />
                {stashId ? (
                  <StashFileCompare
                    path={stashFilePath}
                    view={stashView}
                    loading={stashFilesLoading || stashViewLoading}
                    busy={busy}
                    locked={selectedStash?.pull ?? false}
                    onKeep={(source) => {
                      if (stashId && stashFilePath) {
                        onKeepStashFile(stashId, stashFilePath, source);
                      }
                    }}
                  />
                ) : (
                  <DiffView
                    patch={viewLoading ? "" : viewPatch.text}
                    truncated={viewPatch.truncated}
                    filePath={selectedFile?.path ?? null}
                    placeholder={viewLoading ? "Loading diff…" : undefined}
                    reveal={diffReveal}
                  />
                )}
              </>
            )}
          </div>
          <CommitBox
            repoPath={path}
            riskActions={riskActions}
            message={commitMessage}
            description={commitDescription}
            riskFiles={diff?.riskFiles ?? []}
            prompts={commitPrompts}
            selectedPrompt={selectedPrompt}
            dirty={(status?.dirty ?? false) || files.length > 0}
            busy={busy}
            refreshing={refreshing}
            pending={diffLoading && !diff}
            generating={generating}
            openaiReady={openaiReady}
            onChange={onCommitMessage}
            onDescription={onCommitDescription}
            onPrompt={onSelectedPrompt}
            onGenerate={onGenerate}
            onCommit={onCommit}
            headCommit={headCommit}
            onAmend={onAmend}
            onUncommit={onUncommit}
          />
        </>
      )}
      <PublishDialog
        open={publishOpen}
        repoName={name}
        repoPath={path ?? ""}
        onClose={() => setPublishOpen(false)}
        onPublish={async (options) => {
          await onPublish(options);
          setPublishOpen(false);
        }}
      />
    </section>
  );
}
