import { ChevronRight } from "lucide-react";
import type { RiskFile } from "../../../types/git";
import { cn } from "../lib/cn";
import { baseName } from "../lib/tree";

type ListedFile = RiskFile & { repo?: string };

type Props = {
  id: string;
  files: readonly ListedFile[];
  busy?: boolean;
  onOpenFile?: (path: string) => void;
};

function groupByReason(files: readonly ListedFile[]) {
  const groups = new Map<string, { file: ListedFile; index: number }[]>();
  const ordered = [...files].sort((a, b) => Number(b.sensitive) - Number(a.sensitive));
  ordered.forEach((file, index) => {
    const group = groups.get(file.reason);
    if (group) group.push({ file, index });
    else groups.set(file.reason, [{ file, index }]);
  });
  return [...groups];
}

export function RiskFileGroups({ id, files, busy, onOpenFile }: Props) {
  if (!files.length) return null;

  return (
    <div
      id={`${id}-files`}
      className={cn(
        "mt-1.5 divide-y divide-white/10 overflow-y-auto border-t border-white/10",
        onOpenFile ? "max-h-32" : "max-h-48",
      )}
    >
      {groupByReason(files).map(([reason, entries], groupIndex) => (
        <details
          id={`${id}-group-${groupIndex}`}
          key={reason}
          open={files.length <= 6}
          className={cn("group", entries[0].file.sensitive ? "text-rose-200" : "text-amber-200")}
        >
          <summary
            id={`${id}-toggle-${groupIndex}`}
            className="flex cursor-pointer list-none items-center gap-1.5 rounded py-1 font-medium select-none hover:bg-white/5 focus-visible:outline-1 focus-visible:-outline-offset-1"
          >
            <ChevronRight id={`${id}-chevron-${groupIndex}`} aria-hidden="true" className="size-3.5 shrink-0 group-open:rotate-90" />
            <span id={`${id}-reason-${groupIndex}`} className="wrap-anywhere">{reason}</span>
            <span id={`${id}-count-${groupIndex}`} className="min-w-5 rounded-full bg-white/10 px-1.5 text-center text-[11px] tabular-nums">
              {entries.length}
              <span id={`${id}-unit-${groupIndex}`} className="sr-only">{entries.length === 1 ? " file" : " files"}</span>
            </span>
          </summary>
          <ul
            id={`${id}-paths-${groupIndex}`}
            aria-labelledby={`${id}-reason-${groupIndex}`}
            className={cn("pb-1.5 pl-5 font-mono text-zinc-200", onOpenFile ? "flex flex-wrap gap-x-4 gap-y-1" : "space-y-1")}
          >
            {entries.map(({ file, index }) => (
              <li id={`${id}-item-${index}`} key={`${file.repo ?? ""}\0${file.path}`} className="min-w-0 wrap-anywhere">
                {onOpenFile ? (
                  <button
                    id={`${id}-file-${index}`}
                    type="button"
                    title={`Show changes to ${file.path}`}
                    disabled={busy}
                    className="cursor-pointer text-left wrap-anywhere underline-offset-2 hover:underline focus-visible:underline disabled:cursor-default disabled:opacity-60"
                    onClick={() => onOpenFile(file.path)}
                  >
                    {file.previousPath ? `${file.previousPath} → ${file.path}` : file.path}
                  </button>
                ) : (
                  <span id={`${id}-file-${index}`} title={file.repo}>
                    {file.repo && `${baseName(file.repo)}/`}{file.path}
                    {file.commit && <span id={`${id}-commit-${index}`} className="ml-2 text-zinc-400">{file.commit}</span>}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </details>
      ))}
    </div>
  );
}
