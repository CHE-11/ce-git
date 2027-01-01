import { useEffect, useState } from "react";
import type { PushReview } from "../../../types/git";
import { reviewPush } from "./git-client";

type Report = PushReview & { repo: string };

export function usePushReview(paths: string[], head?: string) {
  // Draft edits create new arrays even when the set of repositories hasn't changed.
  const key = paths.join("\0");
  const [result, setResult] = useState<{ key: string; head?: string; reports: Report[] } | null>(null);

  useEffect(() => {
    setResult(null);
    if (!key) return;
    let cancelled = false;
    const queue = key.split("\0");
    const reports: Report[] = [];
    async function run() {
      while (!cancelled && queue.length) {
        const repo = queue.shift()!;
        try {
          const review = await reviewPush(repo, head);
          if (review.files.length || review.incomplete) reports.push({ repo, ...review });
        } catch {
          reports.push({ repo, files: [], incomplete: true });
        }
      }
    }
    void Promise.all(Array.from({ length: Math.min(4, queue.length) }, run)).then(() => {
      if (!cancelled) setResult({ key, head, reports: reports.sort((a, b) => a.repo.localeCompare(b.repo)) });
    });
    return () => { cancelled = true; };
  }, [key, head]);

  const reports = result?.key === key && result.head === head ? result.reports : null;
  return { checking: Boolean(key) && !reports, reports: reports ?? [] };
}
