import { ShieldCheck, TriangleAlert } from "lucide-react";
import type { RiskFile } from "../../../types/git";
import { cn } from "../lib/cn";
import { Button } from "./Button";
import { RiskFileGroups } from "./RiskFileGroups";

export type CommitRiskActions = {
  openFile: (repo: string, path: string) => void;
  review: (repo: string, files: string[]) => void;
};

type Props = {
  id: string;
  repo: string;
  files: readonly RiskFile[];
  actions: CommitRiskActions;
  busy: boolean;
};

export function CommitRiskNotice({ id, repo, files, actions, busy }: Props) {
  if (!files.length) return null;
  const sensitive = files.some((file) => file.sensitive);

  return (
    <div
      id={id}
      className={cn(
        "rounded-md border px-3 py-2 text-xs",
        sensitive ? "border-rose-800/80 bg-rose-950/30 text-rose-200" : "border-amber-900/70 bg-amber-950/30 text-amber-200",
      )}
    >
      <div id={`${id}-heading`} className="flex flex-wrap items-center justify-between gap-2">
        <p id={`${id}-content`} role="status">
          <TriangleAlert id={`${id}-icon`} aria-hidden="true" className="mr-1.5 inline size-4" />
          <strong id={`${id}-title`} className="font-semibold">{sensitive ? "Possible sensitive data" : "Quick risk review"}</strong>
          <span id={`${id}-hint`} className="ml-2">
            {files.length} {files.length === 1 ? "file" : "files"}{sensitive && " · Remove secrets before committing."}
          </span>
        </p>
        <Button
          id={`${id}-review`}
          size="sm"
          disabled={busy}
          title="Send filenames and filtered excerpts to OpenAI. Private files such as .env are listed by name only."
          className="ml-auto shrink-0 border-violet-700/80 bg-violet-950/50 text-violet-100 hover:bg-violet-900/60"
          onClick={() => actions.review(repo, files.map((file) => file.path))}
        >
          <ShieldCheck id={`${id}-review-icon`} className="size-3.5" />
          <span id={`${id}-review-label`}>AI Security Review</span>
        </Button>
      </div>
      <RiskFileGroups id={id} files={files} busy={busy} onOpenFile={(path) => actions.openFile(repo, path)} />
    </div>
  );
}
