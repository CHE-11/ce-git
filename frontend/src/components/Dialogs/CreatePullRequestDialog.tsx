import { GitPullRequestCreate, Loader2, Sparkles } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import type { BranchPreview, BranchRef, CreatePullRequestRequest, RepoBranch, RepoStatus } from "../../../../types/git";
import { suggestedPullRequest, useBranchPreview } from "../../lib/branch-preview";
import { cn } from "../../lib/cn";
import { generatePullRequestDescription, listBranches, openGithubUrl } from "../../lib/git-client";
import { messageOf } from "../../lib/tree";
import { usePushReview } from "../../lib/use-push-review";
import { Button } from "../Button";
import { PushRiskNotice } from "../PushRiskNotice";
import { PullRequestMarkdown } from "../PullRequests/PullRequestMarkdown";
import { Dialog } from "./Dialog";

const fieldClass =
  "w-full rounded-md border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 outline-none focus:border-sky-500 disabled:opacity-50";

type CreatePullRequestDialogProps = {
  repoPath: string;
  status: RepoStatus;
  initialPreview?: BranchPreview;
  prompt: string;
  openaiReady: boolean | null;
  onClose: () => void;
  onCreate: (request: CreatePullRequestRequest) => Promise<string | null>;
};

export function CreatePullRequestDialog({ repoPath, status, initialPreview, prompt, openaiReady, onClose, onCreate }: CreatePullRequestDialogProps) {
  const [head] = useState<BranchRef>(() => initialPreview?.comparison.head ?? { kind: "local", name: status.branch });
  const [branches, setBranches] = useState<RepoBranch[]>();
  const [baseName, setBaseName] = useState(() => `origin/${status.defaultBranch || "main"}`);
  const [editedTitle, setTitle] = useState<string>();
  const [editedBody, setBody] = useState<string>();
  const [markdown, setMarkdown] = useState(false);
  const [draft, setDraft] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [working, setWorking] = useState<"create" | "ai" | null>(null);

  useEffect(() => {
    if (initialPreview) return;
    let cancelled = false;
    void listBranches(repoPath, true)
      .then((next) => {
        if (!cancelled) setBranches(next.filter((branch) =>
          branch.kind === "remote" && branch.name.startsWith("origin/") && branch.name !== `origin/${head.name}`,
        ));
      })
      .catch((caught) => {
        if (!cancelled) setError(messageOf(caught));
      });
    return () => { cancelled = true; };
  }, [repoPath, head, initialPreview]);

  const base = initialPreview?.comparison.base ?? branches?.find((branch) => branch.name === baseName);
  const { preview, error: compareError, reload } = useBranchPreview(repoPath, head, base, initialPreview);
  const target = preview?.target;
  const suggestion = preview && suggestedPullRequest(preview);
  const title = editedTitle ?? suggestion?.title ?? "";
  const body = editedBody ?? suggestion?.body ?? "";
  const needsPush = target && target.remoteSha !== preview?.comparison.headSha;
  const review = usePushReview(needsPush ? [repoPath] : [], preview?.comparison.headSha);
  const locked = working !== null;
  const canSubmit = !locked && !review.checking && !!target && title.trim().length > 0;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!canSubmit || !preview || !target) return;
    setWorking("create");
    setError(null);
    try {
      setError(await onCreate({ comparison: preview.comparison, target, title: title.trim(), body, draft }));
    } catch (caught) {
      setError(messageOf(caught));
    } finally {
      setWorking(null);
    }
  };

  const writeWithAi = async () => {
    if (!preview || !target || locked) return;
    setWorking("ai");
    setError(null);
    try {
      const generated = await generatePullRequestDescription(repoPath, preview.comparison, prompt);
      setTitle(generated.subject);
      setBody(generated.description);
    } catch (caught) {
      setError(messageOf(caught));
    } finally {
      setWorking(null);
    }
  };

  return (
    <Dialog
      id="create-pr-dialog"
      title="Open a pull request"
      open
      onClose={() => { if (!locked) onClose(); }}
      panelClassName="max-w-3xl"
    >
      <form id="create-pr-form" className="flex flex-col gap-3" onSubmit={(event) => void submit(event)}>
        <div id="create-pr-branches" className="flex flex-wrap items-center gap-2 text-sm">
          <label id="create-pr-base-label" htmlFor="create-pr-base" className="text-zinc-400">Merge into</label>
          <select
            id="create-pr-base"
            value={base?.name ?? ""}
            disabled={locked || !!initialPreview || !branches?.length}
            onChange={(event) => { setBaseName(event.target.value); setError(null); }}
            className="h-8 max-w-[45%] truncate rounded-md border border-zinc-700 bg-zinc-950 px-2 text-sm text-zinc-100"
          >
            {!base && <option id="create-pr-base-placeholder" value="" disabled>Choose a base</option>}
            {initialPreview ? (
              <option id="create-pr-selected-base" value={base?.name}>{target?.base ?? base?.name}</option>
            ) : branches?.map((branch, i) => (
              <option id={`create-pr-base-${i}`} key={branch.name} value={branch.name}>{branch.name.slice(7)}</option>
            ))}
          </select>
          <span id="create-pr-from" className="text-zinc-400">from</span>
          <span id="create-pr-head" className="rounded bg-zinc-800 px-1.5 py-0.5 wrap-anywhere text-sky-300">{head.name}</span>
          {preview && <span id="create-pr-stats" className="ml-auto text-xs text-zinc-400">
            {preview.ahead} {preview.ahead === 1 ? "commit" : "commits"} · {preview.files.length} {preview.files.length === 1 ? "file" : "files"}
          </span>}
        </div>
        {target && preview ? (
          <p id="create-pr-push-note" className={cn("rounded-md border px-3 py-2 text-xs wrap-anywhere", needsPush ? "border-amber-900 bg-amber-950/40 text-amber-200" : "border-sky-900 bg-sky-950/40 text-sky-200")}>
            {needsPush
              ? `This will push ${head.name} at ${preview.comparison.headSha.slice(0, 7)} to origin/${target.head} before opening the PR into ${target.base}.`
              : `Open from origin/${target.head} at ${preview.comparison.headSha.slice(0, 7)} into ${target.base}. No push needed.`}
            {status.dirty && " Uncommitted changes are excluded."}
          </p>
        ) : (
          <div id="create-pr-comparison-status" role="status" className="text-sm text-zinc-400">
            {compareError ?? preview?.blockedReason ?? (branches?.length === 0 ? "Fetch a base branch from origin first."
              : branches && !base ? "Select a destination branch on origin." : !error && "Comparing branches…")}
            {compareError && <Button id="create-pr-retry" size="xs" onClick={reload} className="ml-2">Retry</Button>}
          </div>
        )}
        <PushRiskNotice id="create-pr-risk" review={review} />
        <div id="create-pr-title-row" className="flex flex-col gap-1">
          <div id="create-pr-title-head" className="flex items-center justify-between">
            <label id="create-pr-title-label" htmlFor="create-pr-title" className="text-xs font-semibold tracking-wide text-zinc-500 uppercase">
              Title
            </label>
            <Button
              id="create-pr-ai"
              variant="ghost"
              size="xs"
              disabled={locked || !target || openaiReady === false}
              title={openaiReady === false ? "Add an OpenAI key in AI settings to write this with AI" : `Write the title and description from the commits on ${head.name} since ${base?.name}`}
              onClick={() => void writeWithAi()}
            >
              {working === "ai" ? <Loader2 id="create-pr-ai-spinner" className="size-3.5 animate-spin" /> : <Sparkles id="create-pr-ai-icon" className="size-3.5" />}
              <span id="create-pr-ai-label">{working === "ai" ? "Writing…" : "Write with AI"}</span>
            </Button>
          </div>
          <input id="create-pr-title" autoFocus value={title} disabled={locked} onChange={(event) => setTitle(event.target.value)} className={fieldClass} />
        </div>
        <div id="create-pr-body-row" className="flex flex-col gap-1">
          <div id="create-pr-body-head" className="flex items-center justify-between">
            <label id="create-pr-body-label" htmlFor="create-pr-body" className="text-xs font-semibold tracking-wide text-zinc-500 uppercase">
              Description
            </label>
            <Button id="create-pr-markdown-toggle" size="xs" variant="ghost" disabled={locked} onClick={() => setMarkdown(!markdown)}>
              {markdown ? "Edit description" : "Preview Markdown"}
            </Button>
          </div>
          {markdown ? (
            <PullRequestMarkdown id="create-pr-rendered" source={body || "_No description._"} className="min-h-40 rounded-md border border-zinc-700 bg-zinc-950 p-3" onOpenUrl={(url) => void openGithubUrl(url).catch((caught) => setError(messageOf(caught)))} />
          ) : (
            <textarea
              id="create-pr-body"
              value={body}
              disabled={locked}
              onChange={(event) => setBody(event.target.value)}
              rows={10}
              placeholder="What changed and why. Markdown works."
              className={cn(fieldClass, "resize-y font-mono text-xs")}
            />
          )}
        </div>
        <label id="create-pr-draft-label" className="flex items-center gap-2 text-sm text-zinc-300">
          <input id="create-pr-draft" type="checkbox" className="size-4 accent-sky-500" checked={draft} disabled={locked} onChange={(event) => setDraft(event.target.checked)} />
          Open as a draft
        </label>
        {error ? (
          <p id="create-pr-error" role="alert" className="text-sm wrap-anywhere text-red-400">
            {error}
            {base && (
              <Button id="create-pr-refresh" size="xs" className="ml-2" disabled={locked} onClick={() => { setError(null); reload(); }}>
                Refresh comparison
              </Button>
            )}
          </p>
        ) : null}
        <div id="create-pr-actions" className="flex justify-end gap-2">
          <Button id="create-pr-cancel" onClick={onClose} disabled={locked}>
            {initialPreview ? "Back to preview" : "Cancel"}
          </Button>
          <Button id="create-pr-submit" type="submit" variant="primary" disabled={!canSubmit}>
            {working === "create" ? <Loader2 id="create-pr-submit-spinner" className="size-4 animate-spin" /> : <GitPullRequestCreate id="create-pr-submit-icon" className="size-4" />}
            <span id="create-pr-submit-label">{needsPush ? (draft ? "Push and open draft" : "Push and open PR") : draft ? "Open draft" : "Open pull request"}</span>
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
