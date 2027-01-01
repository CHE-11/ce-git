import { TriangleAlert } from "lucide-react";
import { cn } from "../lib/cn";
import { baseName } from "../lib/tree";
import type { usePushReview } from "../lib/use-push-review";
import { RiskFileGroups } from "./RiskFileGroups";

type Props = { id: string; review: ReturnType<typeof usePushReview>; gist?: boolean };

export function PushRiskNotice({ id, review, gist }: Props) {
  if (review.checking) {
    return <p id={id} role="status" className="mt-3 text-xs text-zinc-400">Checking outgoing commits locally…</p>;
  }
  if (!review.reports.length) return null;
  const files = review.reports.flatMap(({ repo, files }) => files.map((file) => ({ repo, ...file })));
  const sensitive = files.some((file) => file.sensitive);
  const partial = review.reports.filter((report) => report.incomplete);

  return (
    <section
      id={id}
      role="status"
      className={cn(
        "mt-3 rounded-md border px-3 py-2 text-xs",
        sensitive ? "border-rose-800/80 bg-rose-950/30 text-rose-200" : "border-amber-900/70 bg-amber-950/30 text-amber-200",
      )}
    >
      <h3 id={`${id}-title`} className="flex items-center gap-1.5 font-semibold">
        <TriangleAlert id={`${id}-icon`} aria-hidden="true" className="size-4" />
        {gist ? "Review files before creating the gist" : sensitive ? "Possible sensitive data in outgoing commits" : "Review outgoing commits"}
      </h3>
      {sensitive && (
        <p id={`${id}-hint`} className="mt-1">
          {gist ? "Check for secrets before sharing. Anyone with the link can read a secret gist." : "Check these commits before pushing. Later deletions leave earlier versions in Git history."}
        </p>
      )}
      {partial.length > 0 && (
        <p id={`${id}-partial`} className="mt-1 wrap-anywhere">
          Could not check all changes in {partial.map(({ repo }) => baseName(repo)).join(", ")}. Review the history manually.
        </p>
      )}
      <RiskFileGroups id={id} files={files} />
    </section>
  );
}
