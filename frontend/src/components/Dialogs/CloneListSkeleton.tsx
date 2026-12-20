import { Loader2 } from "lucide-react";
import { cn } from "../../lib/cn";

export function CloneListSkeleton({ kind, initial }: { kind: "repo" | "gist"; initial: boolean }) {
  const id = `clone-${kind}-${initial ? "loading" : "list-loading"}`;
  return (
    <div
      id={id}
      role="status"
      className={cn("overflow-hidden rounded-md border border-zinc-700 bg-zinc-950", initial ? "mt-4" : "mt-2")}
    >
      <div id={`${id}-label`} className="flex items-center gap-2 bg-sky-500/10 px-3 py-2.5 text-sm font-semibold text-sky-300">
        <Loader2 id={`${id}-spinner`} aria-hidden="true" className="size-4 motion-safe:animate-spin" />
        {kind === "repo" ? "Loading repositories…" : "Loading gists…"}
      </div>
      <div id={`${id}-rows`} aria-hidden="true" className="motion-safe:animate-pulse">
        {[
          ["w-2/5", "w-3/4"],
          ["w-1/3", "w-1/2"],
          ["w-1/2", "w-2/3"],
        ].map(([nameWidth, descriptionWidth], index) => {
          const rowId = `${id}-row-${index}`;
          return (
            <div id={rowId} key={rowId} className="flex flex-col gap-2 px-3 py-3">
              <div id={`${rowId}-name`} className={cn("h-3 rounded bg-zinc-700", nameWidth)} />
              <div id={`${rowId}-description`} className={cn("h-2.5 rounded bg-zinc-800", descriptionWidth)} />
            </div>
          );
        })}
      </div>
    </div>
  );
}
