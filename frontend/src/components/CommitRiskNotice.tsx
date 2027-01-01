import { ChevronDown, ShieldCheck, TriangleAlert } from "lucide-react";
import { useState } from "react";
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
  const [expanded, setExpanded] = useState(false);
  if (!files.length) return null;
  const sensitive = files.some((file) => file.sensitive);
  const count = `${files.length} flagged ${files.length === 1 ? "file" : "files"}`;
  const toggleLabel = `${expanded ? "Collapse" : "Expand"} ${count}`;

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
          <span id={`${id}-total`} className="sr-only"> {count}</span>
          {sensitive && <span id={`${id}-hint`} className="ml-2">Remove secrets before committing.</span>}
        </p>
        <div id={`${id}-actions`} className="ml-auto flex items-center gap-1.5">
          <Button
            id={`${id}-review`}
            size="sm"
            disabled={busy}
            title="Send filenames and filtered excerpts to OpenAI. Private files such as .env are listed by name only."
            className="border-violet-700/80 bg-violet-950/50 text-violet-100 hover:bg-violet-900/60"
            onClick={() => actions.review(repo, files.map((file) => file.path))}
          >
            <ShieldCheck id={`${id}-review-icon`} className="size-3.5" />
            <span id={`${id}-review-label`}>AI Security Review</span>
          </Button>
          <Button
            id={`${id}-toggle`}
            variant="ghost"
            size="sm"
            title={toggleLabel}
            aria-label={toggleLabel}
            aria-expanded={expanded}
            aria-controls={expanded ? `${id}-files` : undefined}
            className="gap-1 px-1.5 text-inherit hover:bg-white/10"
            onClick={() => setExpanded((open) => !open)}
          >
            <span id={`${id}-count`} className="min-w-5 rounded-full bg-white/10 px-1.5 text-center font-semibold tabular-nums">
              {files.length}
            </span>
            <ChevronDown
              id={`${id}-toggle-icon`}
              aria-hidden="true"
              className={cn("size-4 transition-transform", !expanded && "-rotate-90")}
            />
          </Button>
        </div>
      </div>
      {expanded && <RiskFileGroups id={id} files={files} busy={busy} onOpenFile={(path) => actions.openFile(repo, path)} />}
    </div>
  );
}
