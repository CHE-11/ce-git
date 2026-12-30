import { ArrowDownToLine, ArrowUpToLine, CloudDownload, Copy, FolderMinus, FolderSearch, FolderTree, History, Terminal, Text, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import type { RepoStatus, TreeNode, UndoSummary } from "../../../../types/git";
import { fileManagerLabel } from "../../lib/changes";
import { editorTargetTitle, editorsForMenu, gitignoreLabel, openInLabel, type EditorId } from "../../lib/editors";
import { lastUndo } from "../../lib/git-client";
import { pathEquals } from "../../lib/tree";
import { ContextMenu, ContextMenuItem, ContextMenuSeparator } from "../ContextMenu";
import { EditorIcon } from "../EditorIcon";

type TreeContextMenuProps = {
  node: TreeNode;
  x: number;
  y: number;
  rootPaths: string[];
  actionsDisabled: boolean;
  menuEditors: readonly string[];
  onOpen: (editor: EditorId) => void;
  onOpenGitignore: (editor: EditorId) => void;
  onViewRepo: () => void;
  onOpenTerminal: () => void;
  onReveal: () => void;
  onCloseRoot: () => void;
  onDelete: () => void;
  status: RepoStatus | undefined;
  onPull: () => void;
  onPush: () => void;
  onMatchRemote: () => void;
  onUndo: () => void;
  onClose: () => void;
};

export function TreeContextMenu({
  node,
  x,
  y,
  rootPaths,
  actionsDisabled,
  menuEditors,
  onOpen,
  onOpenGitignore,
  onViewRepo,
  onOpenTerminal,
  onReveal,
  onCloseRoot,
  onDelete,
  status,
  onPull,
  onPush,
  onMatchRemote,
  onUndo,
  onClose,
}: TreeContextMenuProps) {
  const isRepo = node.kind === "repo";
  const upstream = status?.upstream;
  const canPull = !actionsDisabled && status?.github != null && !status.error;
  const canPush = canPull && status.github && !status.localOnly && !status.detached &&
    status.hasCommits && (status.ahead > 0 || !upstream);
  const [undo, setUndo] = useState<UndoSummary | null>(null);

  useEffect(() => {
    if (!isRepo) return;
    let cancelled = false;
    lastUndo(node.path)
      .then((next) => {
        if (!cancelled) setUndo(next);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [isRepo, node.path]);
  const isRoot = rootPaths.some((root) => pathEquals(node.path, root));
  const editors = editorsForMenu(menuEditors);
  const fileEditors = editorsForMenu(menuEditors, "file");

  const copy = (text: string) => {
    void navigator.clipboard.writeText(text);
    onClose();
  };

  return (
    <ContextMenu
      id="tree-context-menu"
      label={`Actions for ${node.name}`}
      x={x}
      y={y}
      scrollParentId="repo-tree-scroll"
      onClose={onClose}
    >

      {isRepo ? (
        <ContextMenuItem
          id="tree-context-view-repo"
          icon={<FolderTree id="tree-context-view-repo-glyph" aria-hidden="true" />}
          label="Open"
          title="Browse this repository's files"
          onClick={onViewRepo}
        />
      ) : null}
      {isRoot ? (
        <ContextMenuItem
          id="tree-context-close-root"
          icon={<FolderMinus id="tree-context-close-root-glyph" aria-hidden="true" />}
          label={isRepo ? "Remove repository from tree" : "Remove from tree"}
          title="Remove this entry from the tree. Files stay on disk."
          disabled={actionsDisabled}
          onClick={onCloseRoot}
        />
      ) : null}
      {isRepo || isRoot ? <ContextMenuSeparator id="tree-context-separator-view-repo" /> : null}

      {isRepo ? (
        <>
          <ContextMenuItem
            id="tree-context-pull"
            icon={<ArrowDownToLine id="tree-context-pull-glyph" aria-hidden="true" />}
            label="Pull"
            title="Pull the default branch from origin"
            disabled={!canPull}
            onClick={onPull}
          />
          <ContextMenuItem
            id="tree-context-push"
            icon={<ArrowUpToLine id="tree-context-push-glyph" aria-hidden="true" />}
            label="Push"
            title={upstream ? `Push commits to ${upstream}` : "Push this branch and set its upstream"}
            disabled={!canPush}
            onClick={onPush}
          />
          <ContextMenuSeparator id="tree-context-separator-sync" />
        </>
      ) : null}

      {editors.map((editor) => (
        <ContextMenuItem
          id={`tree-context-open-${editor.id}`}
          key={editor.id}
          icon={<EditorIcon id={`tree-context-open-${editor.id}-glyph`} editor={editor.id} />}
          label={openInLabel(editor)}
          title={editorTargetTitle(editor, "folder")}
          onClick={() => onOpen(editor.id)}
        />
      ))}

      {isRepo && fileEditors.length > 0 ? <ContextMenuSeparator id="tree-context-separator-gitignore" /> : null}
      {isRepo
        ? fileEditors.map((editor) => (
            <ContextMenuItem
              id={`tree-context-gitignore-${editor.id}`}
              key={`gitignore-${editor.id}`}
              icon={<EditorIcon id={`tree-context-gitignore-${editor.id}-glyph`} editor={editor.id} />}
              label={gitignoreLabel(editor)}
              title={editor.id === "default" ? "Open .gitignore in the default editor" : `Open .gitignore in ${editor.label}`}
              onClick={() => onOpenGitignore(editor.id)}
            />
          ))
        : null}

      {editors.length > 0 ? <ContextMenuSeparator id="tree-context-separator-system" /> : null}

      {isRepo ? (
        <ContextMenuItem
          id="tree-context-terminal"
          icon={<Terminal id="tree-context-terminal-glyph" aria-hidden="true" />}
          label="Open in terminal"
          title="Open this repository in a terminal"
          onClick={onOpenTerminal}
        />
      ) : null}
      <ContextMenuItem
        id="tree-context-reveal"
        icon={<FolderSearch id="tree-context-reveal-glyph" aria-hidden="true" />}
        label={fileManagerLabel(true)}
        title="Open this folder in the default file manager"
        onClick={onReveal}
      />

      <ContextMenuSeparator id="tree-context-separator-copy" />

      <ContextMenuItem
        id="tree-context-copy-name"
        icon={<Text id="tree-context-copy-name-glyph" aria-hidden="true" />}
        label="Copy name"
        title={node.name}
        onClick={() => copy(node.name)}
      />
      <ContextMenuItem
        id="tree-context-copy-path"
        icon={<Copy id="tree-context-copy-path-glyph" aria-hidden="true" />}
        label="Copy path"
        title={node.path}
        onClick={() => copy(node.path)}
      />

      {isRepo ? (
        <>
          <ContextMenuSeparator id="tree-context-separator-history" />
          <ContextMenuItem
            id="tree-context-undo"
            icon={<History id="tree-context-undo-glyph" aria-hidden="true" />}
            label={undo ? "Undo last ce-git action" : "Nothing to undo"}
            title={undo ? `Undo: ${undo.label}` : "ce-git has not changed this repository since its last undo"}
            disabled={actionsDisabled || !undo}
            onClick={onUndo}
          />
          <ContextMenuItem
            id="tree-context-match-remote"
            icon={<CloudDownload id="tree-context-match-remote-glyph" aria-hidden="true" />}
            label="Make branch match GitHub"
            title={upstream ? `Throw away local commits and make this branch exactly match ${upstream}` : "This branch isn't on GitHub yet"}
            disabled={actionsDisabled || !upstream}
            danger
            onClick={onMatchRemote}
          />
        </>
      ) : null}

      {!isRoot ? (
        <>
          <ContextMenuSeparator id="tree-context-separator-delete" />
          <ContextMenuItem
            id="tree-context-delete"
            icon={<Trash2 id="tree-context-delete-glyph" aria-hidden="true" />}
            label="Delete"
            title="Move this folder to the Recycle Bin"
            disabled={actionsDisabled}
            danger
            onClick={onDelete}
          />
        </>
      ) : null}
    </ContextMenu>
  );
}
