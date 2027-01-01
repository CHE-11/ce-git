import { Loader2 } from "lucide-react";
import type { SecurityReview } from "../../../../types/git";
import { baseName } from "../../lib/tree";
import { Button } from "../Button";
import { Dialog } from "./Dialog";

export type ReviewState = {
  repo: string;
  files: string[];
  result?: SecurityReview;
  error?: string;
};

type Props = {
  review: ReviewState;
  onClose: () => void;
  onRetry: () => void;
  onSettings: () => void;
};

export function AiSecurityReviewDialog({ review, onClose, onRetry, onSettings }: Props) {
  const { repo, files, result, error } = review;
  return (
    <Dialog id="security-review" title="AI Security Review" open onClose={onClose}>
      <div id="security-review-scope" className="mb-4 border-b border-zinc-800 pb-3">
        <p id="security-review-repo" title={repo} className="truncate text-sm font-medium text-zinc-200">
          {baseName(repo)} · {files.length} {files.length === 1 ? "file" : "files"}
        </p>
        <p id="security-review-files" className="mt-1 max-h-20 overflow-auto font-mono text-xs wrap-anywhere text-zinc-400">
          {files.join(" · ")}
        </p>
        <p id="security-review-privacy" className="mt-2 text-xs text-zinc-400">
          Private files such as .env are listed by name only. Detected credentials are masked in other excerpts.
        </p>
      </div>
      {error ? (
        <p id="security-review-error" role="alert" className="text-sm wrap-anywhere text-red-400">{error}</p>
      ) : result ? (
        <div id="security-review-result">
          <p id="security-review-text" className="text-sm leading-relaxed whitespace-pre-wrap wrap-anywhere text-zinc-200">
            {result.text}
          </p>
          <p id="security-review-model" className="mt-4 text-xs text-zinc-400">
            {result.model} · Thinking {result.thinking} · Based on diff excerpts
          </p>
        </div>
      ) : (
        <p id="security-review-loading" role="status" className="flex items-center gap-2 text-sm text-zinc-300">
          <Loader2 id="security-review-spinner" aria-hidden="true" className="size-4 animate-spin text-violet-400" />
          Reviewing the listed changes with OpenAI…
        </p>
      )}
      <div id="security-review-actions" className="mt-5 flex justify-end gap-2">
        {error && (
          <>
            <Button id="security-review-settings" variant="ghost" onClick={onSettings} className="mr-auto">AI settings</Button>
            <Button id="security-review-retry" onClick={onRetry}>Retry</Button>
          </>
        )}
        <Button id="security-review-close" autoFocus onClick={onClose}>Close</Button>
      </div>
    </Dialog>
  );
}
