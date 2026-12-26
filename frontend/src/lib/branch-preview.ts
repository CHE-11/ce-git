import { useEffect, useState } from "react";
import type { BranchPreview, BranchRef, RepoBranch } from "../../../types/git";
import { branchPreview } from "./git-client";
import { messageOf } from "./tree";

export function branchKey(branch: BranchRef) {
  return `${branch.kind}:${branch.name}`;
}

export function preferredBase(branches: RepoBranch[], head: BranchRef, defaultBranch?: string | null) {
  const options = branches.filter((branch) => branchKey(branch) !== branchKey(head));
  const name = defaultBranch || "main";
  const current = options.find((branch) => branch.current);
  return options.find((branch) => branch.kind === "remote" && branch.name === `origin/${name}`)
    ?? options.find((branch) => branch.kind === "local" && branch.name === name)
    ?? current ?? options[0];
}

export function suggestedPullRequest(preview: BranchPreview) {
  const { commits, ahead, files, comparison } = preview;
  const branch = preview.target?.head ?? comparison.head.name;
  const words = branch.replace(/^(?:feature|feat|fix|bugfix|hotfix|chore|refactor|docs)\//i, "").replace(/[-_/]+/g, " ").trim();
  const title = words.charAt(0).toUpperCase() + words.slice(1);
  if (ahead === 1 && commits[0]) {
    const commit = commits[0];
    return { title: commit.subject || title, body: commit.body || `## Summary\n\n${commit.subject}` };
  }
  const subjects = commits.slice(0, 12).map((commit) => `- ${commit.subject}`);
  if (ahead > subjects.length) subjects.push(`- … and ${ahead - subjects.length} earlier commits`);
  return {
    title: title || commits[0]?.subject || "",
    body: `## Changes\n\n${subjects.join("\n")}\n\n${ahead} commits across ${files.length} changed ${files.length === 1 ? "file" : "files"}.`,
  };
}

// Only expose data for the exact pair currently rendered, even before effect cleanup.
export function useBranchPreview(repo: string, head: BranchRef, base: BranchRef | undefined, initial?: BranchPreview) {
  const [revision, setRevision] = useState(0);
  const key = JSON.stringify([repo, branchKey(head), base && branchKey(base), revision]);
  const [result, setResult] = useState<{ key: string; data?: BranchPreview; error?: string }>();
  const supplied = revision === 0 && initial && base && branchKey(initial.comparison.base) === branchKey(base)
    && branchKey(initial.comparison.head) === branchKey(head) ? initial : undefined;
  const headName = head.name;
  const headKind = head.kind;
  const baseName = base?.name;
  const baseKind = base?.kind;
  useEffect(() => {
    if (!baseName || !baseKind || supplied) return;
    let active = true;
    const timer = window.setTimeout(() => {
      void branchPreview(repo, { name: headName, kind: headKind }, { name: baseName, kind: baseKind })
        .then((data) => { if (active) setResult({ key, data }); })
        .catch((error) => { if (active) setResult({ key, error: messageOf(error) }); });
    }, 100);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [repo, headName, headKind, baseName, baseKind, key, supplied]);

  return {
    preview: supplied ?? (result?.key === key ? result.data : undefined),
    error: result?.key === key ? result.error : undefined,
    reload: () => setRevision((value) => value + 1),
  };
}
