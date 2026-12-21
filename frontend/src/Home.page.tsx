import { LoaderCircle } from "lucide-react";
import { useEffect, useState } from "react";
import { ActionConfirmDialog } from "./components/Dialogs/ActionConfirmDialog";
import { ActionsDialog } from "./components/Dialogs/ActionsDialog";
import { AdvancedSearchDialog } from "./components/Dialogs/AdvancedSearchDialog";
import { AiCommitDialog } from "./components/Dialogs/AiCommitDialog";
import { SettingsDialog, type SettingsTab } from "./components/Dialogs/Settings/SettingsDialog";
import { UpdateDialog } from "./components/Dialogs/UpdateDialog";
import { CloneGistDialog } from "./components/Dialogs/CloneGistDialog";
import { CloneRepoDialog } from "./components/Dialogs/CloneRepoDialog";
import { BranchDialog } from "./components/Dialogs/BranchDialog";
import { CreateGistDialog } from "./components/Dialogs/CreateGistDialog";
import { CreatePullRequestDialog } from "./components/Dialogs/CreatePullRequestDialog";
import { CreateRepoDialog } from "./components/Dialogs/CreateRepoDialog";
import { DirtyWorkDialog } from "./components/Dialogs/DirtyWorkDialog";
import { InternetDownBar } from "./components/InternetDownBar";
import { GitPullConfirmationDialog } from "./components/Dialogs/GitPullConfirmationDialog";
import { GitPushConfirmationDialog } from "./components/Dialogs/GitPushConfirmationDialog";
import { FileExplorer } from "./components/FileExplorer/FileExplorer";
import { RepoDetail } from "./components/RepoDetails/RepoDetail";
import { SecurityPanel } from "./components/Security/SecurityPanel";
import { SecurityTerminal } from "./components/Security/SecurityTerminal";
import { RepoTree } from "./components/RepoTree/RepoTree";

import { useDevFeedback } from "./lib/dev-feedback";
import { fileOpenMode, openInLabel, editorById } from "./lib/editors";
import { withDefaultPrompts } from "./lib/commit-prompts";
import { pullRequestAvailability } from "./lib/pull-requests";
import { useAppUpdate } from "./lib/use-app-update";
import { useWorkspace } from "./lib/use-workspace";
import { pathEquals, type RepoTreeFilter } from "./lib/tree";
import { ActivityLog } from "./components/ActivityPanel/ActivityLog";
import { CommandItem, CommandPalette } from "./components/CommandPalette/CommandPalette";
import { StatusBar } from "./components/StatusBar/StatusBar";
import { Toolbar } from "./components/Toolbar/Toolbar";

export function HomePage() {
  const workspace = useWorkspace();
  const updates = useAppUpdate();
  const [settingsTab, setSettingsTab] = useState<SettingsTab | null>(null);
  const [createRepoOpen, setCreateRepoOpen] = useState(false);
  const [createGistOpen, setCreateGistOpen] = useState(false);
  const [cloneRepoOpen, setCloneRepoOpen] = useState(false);
  const [cloneGistOpen, setCloneGistOpen] = useState(false);
  const [advancedSearchOpen, setAdvancedSearchOpen] = useState(false);
  const [treeFilter, setTreeFilter] = useState<RepoTreeFilter | null>(null);
  const [pendingAction, setPendingAction] = useState<"clear" | null>(null);
  const [actionsOpen, setActionsOpen] = useState(false);
  const [commandsOpen, setCommandsOpen] = useState(false);
  const [graphOpen, setGraphOpen] = useState(false);
  const [securityOpen, setSecurityOpen] = useState(false);
  const [securityPlanToken, setSecurityPlanToken] = useState(0);
  const [terminalReady, setTerminalReady] = useState(false);
  const [prsOpen, setPrsOpen] = useState(false);
  const [prFocus, setPrFocus] = useState<{ number: number | null; nonce: number }>({ number: null, nonce: 0 });
  const [createPrRepo, setCreatePrRepo] = useState<string | null>(null);
  const [explorerPath, setExplorerPath] = useState<string | null>(null);
  const [branchRepo, setBranchRepo] = useState<string | null>(null);
  const [pullPhase, setPullPhase] = useState<"confirm" | "running" | "done">("confirm");
  const [pushPhase, setPushPhase] = useState<"confirm" | "running" | "done">("confirm");
  const [matchRepo, setMatchRepo] = useState<string | null>(null);
  const [matchWorking, setMatchWorking] = useState(false);

  useEffect(() => {
    document.title = import.meta.env.DEV ? "ce-git (DEV MODE)" : "ce-git";
  }, []);

  useDevFeedback({
    rootPaths: workspace.rootPaths,
    repoCount: workspace.repos.length,
    selectedPaths: workspace.selectedPaths,
    activePath: workspace.activePath,
    activeStatus: workspace.activeStatus,
    statuses: workspace.statuses,
    busyAction: workspace.busyAction,
    error: workspace.error,
    discovering: workspace.discovering,
    statusLoading: workspace.statusLoading,
    diffLoading: workspace.diffLoading,
    gitReady: workspace.gitReady,
    diffFiles: workspace.diff?.files ?? [],
    diffTruncated: workspace.diff?.truncated ?? false,
    logs: workspace.logs,
    dialogs: {
      settings: settingsTab,
      createRepo: createRepoOpen,
      createGist: createGistOpen,
      cloneRepo: cloneRepoOpen,
      cloneGist: cloneGistOpen,
      advancedSearch: advancedSearchOpen,
      actions: actionsOpen,
      commands: commandsOpen,
      graph: graphOpen,
      pullRequests: prsOpen,
      createPullRequest: createPrRepo,
      explorer: explorerPath,
      branch: branchRepo,
      aiReview: workspace.aiOpen,
      pullConfirm: workspace.pullDialogOpen && workspace.pullPaths !== null,
      pushConfirm: workspace.pushDialogOpen && workspace.pushPaths !== null,
      clearCommits: pendingAction === "clear",
      update: updates.open,
    },
  });

  useEffect(() => {
    if (!explorerPath) {
      return;
    }
    const match = workspace.repos.find((repo) => pathEquals(repo.path, explorerPath));
    if (!match) {
      setExplorerPath(null);
      return;
    }
    if (match.path !== explorerPath) {
      setExplorerPath(match.path);
    }
  }, [explorerPath, workspace.repos]);

  useEffect(() => {
    if (!branchRepo) {
      return;
    }
    if (!workspace.repos.some((repo) => pathEquals(repo.path, branchRepo))) {
      setBranchRepo(null);
    }
  }, [branchRepo, workspace.repos]);

  useEffect(() => {
    if (!workspace.selectedPaths.length) return;
    function onEscape(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing) return;
      if (document.querySelector('[aria-modal="true"], [role="menu"]')) return;
      if (event.target instanceof HTMLElement && event.target.closest('input, textarea, [contenteditable="true"]')) return;
      setExplorerPath(null);
      workspace.clearSelection();
    }
    window.addEventListener("keydown", onEscape);
    return () => window.removeEventListener("keydown", onEscape);
  }, [workspace.selectedPaths, workspace.clearSelection]);

  const busy = workspace.busyAction !== null;
  const openBranches = (path: string) => {
    if (busy) {
      return;
    }
    setExplorerPath(null);
    workspace.selectRepo(path, "replace");
    setBranchRepo(path);
  };
  const openMatchRemote = (path: string) => {
    if (!busy) {
      setMatchRepo(path);
    }
  };
  const matchStatus = matchRepo ? workspace.statuses[matchRepo] : undefined;
  const activePrs = pullRequestAvailability(workspace.activeStatus);
  const activeOnGithub = workspace.activeStatus?.github === true && !workspace.activeStatus.gist;
  const openPullRequests = (number: number | null) => {
    setExplorerPath(null);
    setGraphOpen(false);
    setPrsOpen(true);
    setPrFocus((current) => ({ number, nonce: current.nonce + 1 }));
  };
  const openCreatePullRequest = () => {
    if (!busy && workspace.activePath && activePrs.canCreate) {
      setCreatePrRepo(workspace.activePath);
    }
  };
  const createPrStatus = createPrRepo ? workspace.statuses[createPrRepo] : undefined;
  const hasRoots = workspace.rootPaths.length > 0;
  const hasRepos = workspace.repos.length > 0;
  const hasSyncRepos = workspace.syncPaths.length > 0;
  const hasActive = workspace.activePath !== null;
  let pullCount = 0;
  let pushCount = 0;
  const dirtyCount = workspace.dirtyPaths.length;
  for (const path of workspace.syncPaths) {
    const status = workspace.statuses[path];
    if (!status || status.error) {
      continue;
    }
    if (status.behind > 0) {
      pullCount += 1;
    }
    if (status.ahead > 0) {
      pushCount += 1;
    }
  }
  const syncRunning = pullPhase === "running" || pushPhase === "running";
  const syncActivity: "pull" | "push" | null =
    pullPhase === "running"
      ? "pull"
      : pushPhase === "running"
        ? "push"
        : pullPhase === "done" && workspace.pullPaths !== null
          ? "pull"
          : pushPhase === "done" && workspace.pushPaths !== null
            ? "push"
            : null;
  const syncFailed =
    syncActivity !== null && workspace.logs.some((entry) => entry.action === syncActivity && entry.status === "failed");
  const openSyncActivity = () => {
    if (syncActivity === "pull") {
      workspace.showPullDialog();
    } else if (syncActivity === "push") {
      workspace.showPushDialog();
    }
  };
  const commands: CommandItem[] = [
    {
      id: "open-folder",
      label: "Open folder",
      group: "Workspace",
      keywords: "choose tree",
      disabled: busy,
      run: () => void workspace.chooseFolder(),
    },
    {
      id: "add-folder",
      label: "Add folder",
      group: "Workspace",
      keywords: "root tree",
      disabled: busy,
      run: () => void workspace.addRootFolder(),
    },
    {
      id: "create-repo",
      label: "Create repository",
      group: "Workspace",
      keywords: "new repo",
      disabled: busy,
      run: () => setCreateRepoOpen(true),
    },
    {
      id: "create-gist",
      label: "Create gist",
      group: "Workspace",
      keywords: "new gist",
      disabled: busy,
      run: () => setCreateGistOpen(true),
    },
    {
      id: "clone-repo",
      label: "Clone repository",
      group: "Workspace",
      keywords: "git clone",
      disabled: busy,
      run: () => setCloneRepoOpen(true),
    },
    {
      id: "clone-gist",
      label: "Clone gist",
      group: "Workspace",
      keywords: "git clone gist",
      disabled: busy,
      run: () => setCloneGistOpen(true),
    },
    {
      id: "advanced-search",
      label: "Advanced search",
      group: "Workspace",
      keywords: "find file",
      disabled: busy || !hasRoots,
      run: () => setAdvancedSearchOpen(true),
    },
    {
      id: "refresh",
      label: "Refresh repositories",
      group: "Workspace",
      keywords: "scan reload fetch remote behind",
      disabled: busy || !hasRoots,
      run: () => void workspace.refresh(),
    },
    {
      id: "clear-commits",
      label: "Clear commit messages",
      group: "Workspace",
      keywords: "drafts",
      disabled: busy,
      run: () => setPendingAction("clear"),
    },
    {
      id: "pull-all",
      label: workspace.selectionCount ? "Pull selected repositories" : "Pull all repositories",
      group: "Git",
      disabled: busy || !hasSyncRepos,
      run: () => workspace.requestPullAll(),
    },
    {
      id: "push-all",
      label: workspace.selectionCount ? "Push selected repositories" : "Push all repositories",
      group: "Git",
      disabled: busy || !hasSyncRepos || pushCount === 0,
      run: () => workspace.requestPushAll(),
    },
    {
      id: "pull-active",
      label: "Pull active repository",
      group: "Git",
      disabled: busy || !hasActive,
      run: () => workspace.requestPullActive(),
    },
    {
      id: "push-active",
      label: "Push active repository",
      group: "Git",
      disabled: busy || !hasActive,
      run: () => workspace.requestPushActive(),
    },
    {
      id: "check-updates",
      label: "Check for updates",
      group: "Settings",
      keywords: "upgrade whats new release",
      disabled: updates.checking || updates.installing,
      run: () => void updates.checkForUpdate(),
    },
    {
      id: "settings-app",
      label: "App settings",
      group: "Settings",
      keywords: "theme zoom folder",
      disabled: busy,
      run: () => setSettingsTab("app"),
    },
    {
      id: "settings-git",
      label: "Git settings",
      group: "Settings",
      keywords: "name email sign in",
      disabled: busy,
      run: () => setSettingsTab("git"),
    },
    {
      id: "settings-ai",
      label: "AI settings",
      group: "Settings",
      keywords: "openai prompt model",
      disabled: busy,
      run: () => setSettingsTab("ai"),
    },
    {
      id: "settings-ignore",
      label: "Ignore settings",
      group: "Settings",
      keywords: "folder ignore",
      disabled: busy,
      run: () => setSettingsTab("ignore"),
    },
    {
      id: "switch-branch",
      label: "Switch or create branch",
      group: "Active repo",
      keywords: "checkout new branch changes",
      disabled: busy || !hasActive,
      run: () => {
        if (workspace.activePath) {
          openBranches(workspace.activePath);
        }
      },
    },
    {
      id: "open-editor",
      label: openInLabel(editorById(workspace.defaultEditor, workspace.openInCommands)),
      group: "Active repo",
      disabled: busy || !hasActive,
      run: () => {
        if (workspace.activePath) {
          void workspace.openInEditor(workspace.activePath, workspace.defaultEditor);
        }
      },
    },
    {
      id: "open-terminal",
      label: "Open in terminal",
      group: "Active repo",
      disabled: busy || !hasActive,
      run: () => {
        if (workspace.activePath) {
          void workspace.openInTerminal(workspace.activePath);
        }
      },
    },
    {
      id: "reveal-explorer",
      label: "Reveal in Explorer",
      group: "Active repo",
      keywords: "folder show",
      disabled: busy || !hasActive,
      run: () => {
        if (workspace.activePath) {
          void workspace.revealInExplorer(workspace.activePath);
        }
      },
    },
    {
      id: "undo-last",
      label: workspace.undo ? `Undo: ${workspace.undo.label}` : "Undo last ce-git action",
      group: "Active repo",
      keywords: "undo revert back restore",
      disabled: busy || !hasActive || !workspace.undo,
      run: () => {
        if (workspace.activePath) {
          void workspace.undoLast(workspace.activePath);
        }
      },
    },
    {
      id: "undo-commit",
      label: "Undo last commit",
      group: "Active repo",
      keywords: "uncommit reset soft remove commit",
      disabled: busy || !hasActive || !workspace.headCommit?.canUncommit || workspace.headCommit.pushed,
      run: () => void workspace.uncommitActive(),
    },
    {
      id: "match-remote",
      label: "Make branch match GitHub",
      group: "Active repo",
      keywords: "reset hard origin remote throw away local",
      disabled: busy || !hasActive || !workspace.activeStatus?.upstream,
      run: () => {
        if (workspace.activePath) {
          openMatchRemote(workspace.activePath);
        }
      },
    },
    {
      id: "view-pull-requests",
      label: "View pull requests",
      group: "Active repo",
      keywords: "pr github review merge approve",
      disabled: !hasActive || !activeOnGithub,
      run: () => openPullRequests(null),
    },
    {
      id: "create-pull-request",
      label: "Create pull request",
      group: "Active repo",
      keywords: "pr github open new review",
      disabled: busy || !hasActive || !activePrs.canCreate,
      run: openCreatePullRequest,
    },
    {
      id: "commit-graph",
      label: "Go back to an older commit",
      group: "Active repo",
      keywords: "history graph reset revert cherry pick branch from commit",
      disabled: !hasActive,
      run: () => {
        setPrsOpen(false);
        setGraphOpen(true);
      },
    },
    ...([1, 2, 3] as const).flatMap((slot) => {
      const prompt = workspace.commitPrompts[slot - 1]?.trim();
      if (!prompt) {
        return [];
      }
      return [
        {
          id: `ai-prompt-${slot}`,
          label: `AI commit${workspace.selectionCount ? " selected" : ""} with prompt ${slot}`,
          group: "AI" as const,
          keywords: prompt,
          disabled: busy || workspace.generating || workspace.generatingBox || !hasRepos || dirtyCount === 0,
          run: () => workspace.startAiForDirty(slot),
        },
      ];
    }),
  ];

  return (
    <div id="app-shell" className="flex h-full flex-col bg-zinc-950 text-zinc-100">
      <Toolbar
        rootPaths={workspace.rootPaths}
        repoCount={workspace.repos.length}
        selectionCount={workspace.selectionCount}
        hasSyncRepos={hasSyncRepos}
        prompts={workspace.commitPrompts}
        busy={busy}
        generating={workspace.generating || workspace.generatingBox}
        discovering={workspace.discovering}
        showLabels={workspace.toolbarLabels}
        onOpenAppSettings={() => setSettingsTab("app")}
        onChooseFolder={() => void workspace.chooseFolder()}
        onRefresh={() => void workspace.refresh()}
        onAiCommitPrompt={workspace.startAiForDirty}
        onAddRoot={() => void workspace.addRootFolder()}
        onCreateNewRepo={() => setCreateRepoOpen(true)}
        onCloneRepo={() => setCloneRepoOpen(true)}
        onCreateNewGist={() => setCreateGistOpen(true)}
        onCloneGist={() => setCloneGistOpen(true)}
        onCommitClear={() => setPendingAction("clear")}
        onAdvancedSearch={() => setAdvancedSearchOpen(true)}
        onOpenActions={() => setActionsOpen(true)}
        onOpenCommands={() => setCommandsOpen(true)}
        pullCount={pullCount}
        pushCount={pushCount}
        dirtyCount={dirtyCount}
        onPullAll={workspace.requestPullAll}
        onPushAll={workspace.requestPushAll}
        syncActivity={syncActivity}
        syncRunning={syncRunning}
        syncFailed={syncFailed}
        onOpenActivity={openSyncActivity}
      />
      {workspace.error ? (
        <p id="app-error" className="border-b border-red-900 bg-red-950/60 px-3 py-2 text-sm text-red-300">
          {workspace.error}
        </p>
      ) : null}
      {!workspace.gitReady ? (
        <p id="git-missing" className="border-b border-amber-900 bg-amber-950/50 px-3 py-2 text-sm text-amber-200">
          Install Git and make sure `git` is on your PATH, then restart ce-git.
        </p>
      ) : null}
      <InternetDownBar />
      <div id="workspace" className="flex min-h-0 flex-1">
        <RepoTree
          trees={workspace.trees}
          rootPaths={workspace.rootPaths}
          onAddRoot={() => void workspace.addRootFolder()}
          statuses={workspace.statuses}
          prCounts={workspace.prCounts}
          selectedPaths={workspace.selectedPaths}
          discovering={workspace.discovering}
          onOpen={(path, mode, visiblePaths) => {
            setExplorerPath(null);
            workspace.selectRepo(path, mode, visiblePaths);
          }}
          onOpenBranch={openBranches}
          onOpenPullRequests={(path) => {
            workspace.selectRepo(path, "replace");
            openPullRequests(workspace.prCounts[path]?.currentBranchPr ?? null);
          }}
          onViewRepo={(path) => {
            workspace.selectRepo(path, "replace");
            setExplorerPath(path);
          }}
          busy={busy}
          menuEditors={workspace.menuEditors}
          onOpenInEditor={(path, editor) => void workspace.openInEditor(path, editor)}
          onOpenGitignore={(path, editor) => void workspace.openChange(path, ".gitignore", fileOpenMode(editor))}
          onOpenInTerminal={(path) => void workspace.openInTerminal(path)}
          onRevealInExplorer={(path) => void workspace.revealInExplorer(path)}
          onCloseRoot={(path) => void workspace.closeRoot(path)}
          onDeleteFolder={(path) => void workspace.deleteFolder(path)}
          onMatchRemote={openMatchRemote}
          onUndoLast={(path) => void workspace.undoLast(path)}
          filter={treeFilter}
          onFilter={setTreeFilter}
          treeStyle={workspace.treeStyle}
        />
        {securityOpen ? (
          <>
            <SecurityTerminal path={workspace.activePath} onReady={setTerminalReady} onError={workspace.reportError} />
            <SecurityPanel
              repoPath={workspace.activePath}
              ready={terminalReady}
              planToken={securityPlanToken}
              onClose={() => {
                setTerminalReady(false);
                setSecurityOpen(false);
              }}
              onRunScript={(path, scriptId) => void workspace.openSecurityScript(path, scriptId)}
              onError={workspace.reportError}
            />
          </>
        ) : explorerPath ? (
          <FileExplorer
            key={explorerPath}
            repoPath={explorerPath}
            menuEditors={workspace.menuEditors}
            defaultEditor={workspace.defaultEditor}
            onClose={() => setExplorerPath(null)}
            onOpenInEditor={(path, editor) => void workspace.openInEditor(path, editor)}
            onOpenInTerminal={(path) => void workspace.openInTerminal(path)}
            onRevealInExplorer={(path) => void workspace.revealInExplorer(path)}
            onOpenFile={(relativePath, mode) => void workspace.openChange(explorerPath, relativePath, mode)}
          />
        ) : (
        <RepoDetail
          path={workspace.activePath}
          status={workspace.activeStatus}
          diff={workspace.diff}
          diffLoading={workspace.diffLoading}
          commitMessage={workspace.commitMessage}
          commitDescription={workspace.commitDescription}
          commitPrompts={workspace.commitPrompts}
          selectedPrompt={workspace.selectedPrompt}
          busy={busy}
          generating={workspace.generatingActive}
          openaiReady={workspace.openaiReady}
          onCommitMessage={workspace.setCommitMessage}
          onCommitDescription={workspace.setCommitDescription}
          onSelectedPrompt={workspace.setSelectedPrompt}
          onGenerate={workspace.generateForActive}
          onCommit={() => void workspace.commitActive()}
          onRefresh={() => workspace.refreshActive()}
          refreshing={workspace.refreshingActive}
          onPull={workspace.requestPullActive}
          onPush={workspace.requestPushActive}
          onPublish={workspace.publishActive}
          menuEditors={workspace.menuEditors}
          graphOpen={graphOpen}
          onToggleGraph={() => {
            setPrsOpen(false);
            setGraphOpen((open) => !open);
          }}
          prsOpen={prsOpen}
          onTogglePrs={() => {
            if (prsOpen) {
              setPrsOpen(false);
            } else {
              openPullRequests(null);
            }
          }}
          prCounts={workspace.activePrCounts}
          prFocus={prFocus}
          onOpenPr={(number) => openPullRequests(number)}
          onCreatePr={openCreatePullRequest}
          runPr={(work) => {
            const repo = workspace.activePath;
            return repo ? workspace.runPullRequestAction(repo, work) : Promise.resolve({ ok: false as const, error: "Select a repository first." });
          }}
          onPrChanged={() => {
            if (workspace.activePath) {
              workspace.refreshPrCounts([workspace.activePath]);
            }
          }}
          onOpenBranches={() => {
            if (workspace.activePath) {
              openBranches(workspace.activePath);
            }
          }}
          stashes={workspace.stashes}
          onRestoreStash={(id) => {
            if (workspace.activePath) {
              void workspace.restoreStash(workspace.activePath, id);
            }
          }}
          onApplyStash={(id) => {
            if (workspace.activePath) {
              void workspace.applyStash(workspace.activePath, id);
            }
          }}
          onDropStash={(id) => {
            if (workspace.activePath) {
              void workspace.dropStash(workspace.activePath, id);
            }
          }}
          onRestoreAllStashes={() => {
            if (workspace.activePath) {
              void workspace.restoreAllStashes(workspace.activePath);
            }
          }}
          onDropAllStashes={() => {
            if (workspace.activePath) {
              void workspace.dropAllStashes(workspace.activePath);
            }
          }}
          undo={workspace.undo}
          onUndo={() => {
            if (workspace.activePath) {
              void workspace.undoLast(workspace.activePath);
            }
          }}
          headCommit={workspace.headCommit}
          onAmend={() => void workspace.amendActive()}
          onUncommit={() => void workspace.uncommitActive()}
          securityOpen={securityOpen}
          onToggleSecurity={() => setSecurityOpen((open) => !open)}
          onKeepStashFile={(id, path, source) => {
            if (workspace.activePath) {
              void workspace.keepStashFile(workspace.activePath, id, path, source);
            }
          }}
          fileHandlers={{
            discard: (files) => {
              if (workspace.activePath) {
                void workspace.discardChanges(workspace.activePath, files);
              }
            },
            ignore: (kind, target) => {
              if (workspace.activePath) {
                void workspace.ignoreChange(workspace.activePath, kind, target);
              }
            },
            ignoreFiles: (paths) => {
              if (workspace.activePath) {
                void workspace.ignoreChanges(workspace.activePath, paths);
              }
            },
            reveal: (relativePath) => {
              if (workspace.activePath) {
                void workspace.revealChange(workspace.activePath, relativePath);
              }
            },
            open: (relativePath, mode) => {
              if (workspace.activePath) {
                void workspace.openChange(workspace.activePath, relativePath, mode);
              }
            },
            stash: (paths, message) => {
              if (workspace.activePath) {
                void workspace.stashChanges(workspace.activePath, paths, message);
              }
            },
            reportError: workspace.reportError,
          }}
        />
        )}
      </div>
      <ActivityLog logs={workspace.logs} onClear={workspace.clearLogs} />
      <StatusBar
        rootPaths={workspace.rootPaths}
        branch={workspace.activeStatus?.branch ?? null}
        discovering={workspace.discovering}
        gitReady={workspace.gitReady}
        updateVersion={updates.availableVersion}
        onUpdate={updates.showPending}
        onBranch={
          workspace.activePath
            ? () => {
                const path = workspace.activePath;
                if (path) {
                  openBranches(path);
                }
              }
            : undefined
        }
        branchDisabled={busy}
      />

      {/* Dialogs */}

      {workspace.busyAction === "discard" ? (
        <div
          id="discard-progress"
          role="status"
          className="pointer-events-none fixed right-4 bottom-4 z-50 flex items-center gap-2 rounded-lg border border-zinc-700 bg-zinc-900 px-4 py-3 text-sm text-zinc-100 shadow-lg"
        >
          <LoaderCircle id="discard-progress-spinner" aria-hidden="true" className="size-4 animate-spin text-sky-400" />
          Discarding changes…
        </div>
      ) : null}

      {settingsTab ? (
        <SettingsDialog
          initialTab={settingsTab}
          selectedPrompt={workspace.selectedPrompt}
          onClose={() => setSettingsTab(null)}
          onSaved={(settings) => {
            void workspace.applyAppSettings(settings);
            setSecurityPlanToken((token) => token + 1);
          }}
          onAiSaved={() => void workspace.refreshAi()}
          onCheckForUpdates={() => void updates.checkForUpdate()}
          lastCheck={updates.lastCheck}
          checkingUpdates={updates.checking || updates.installing}
        />
      ) : null}

      <UpdateDialog
        open={updates.open}
        mode={updates.mode}
        version={updates.version}
        notes={updates.notes}
        progress={updates.progress}
        error={updates.error}
        onClose={updates.dismiss}
        onInstall={() => void updates.install()}
      />

      {branchRepo ? (
        <BranchDialog
          key={branchRepo}
          repoPath={branchRepo}
          dirty={workspace.statuses[branchRepo]?.dirty ?? false}
          detached={workspace.statuses[branchRepo]?.detached ?? false}
          busy={busy}
          onClose={() => setBranchRepo(null)}
          onCheckout={(name) => workspace.checkoutBranch(branchRepo, name)}
          onCreate={(name) => workspace.createBranch(branchRepo, name)}
          onDelete={(name, force, remote) => workspace.deleteBranch(branchRepo, name, force, remote)}
        />
      ) : null}

      {createPrRepo && createPrStatus ? (
        <CreatePullRequestDialog
          key={createPrRepo}
          repoPath={createPrRepo}
          status={createPrStatus}
          headCommit={workspace.activePath && pathEquals(workspace.activePath, createPrRepo) ? workspace.headCommit : null}
          prompt={withDefaultPrompts(workspace.commitPrompts)[workspace.selectedPrompt - 1]?.trim() ?? ""}
          openaiReady={workspace.openaiReady}
          onClose={() => setCreatePrRepo(null)}
          onCreate={async (request) => {
            const repo = createPrRepo;
            const result = await workspace.createPullRequest(repo, request);
            if (!result.ok) {
              return result.error;
            }
            setCreatePrRepo(null);
            if (workspace.activePath && pathEquals(workspace.activePath, repo)) {
              openPullRequests(result.created.number);
            }
            return null;
          }}
        />
      ) : null}

      {createRepoOpen ? (
        <CreateRepoDialog 
          onClose={() => setCreateRepoOpen(false)} 
          onCreate={workspace.createNewRepo} 
        />
      ) : null}

      {createGistOpen ? (
        <CreateGistDialog
          onClose={() => setCreateGistOpen(false)}
          onCreate={workspace.createNewGist}
        />
      ) : null}

      {cloneRepoOpen ? (
        <CloneRepoDialog
          trees={workspace.trees}
          defaultParent={workspace.rootPaths[0] ?? ""}
          onClose={() => setCloneRepoOpen(false)}
          onClone={workspace.cloneRepo}
          onOpenGist={() => {
            setCloneRepoOpen(false);
            setCloneGistOpen(true);
          }}
        />
      ) : null}

      {cloneGistOpen ? (
        <CloneGistDialog
          trees={workspace.trees}
          defaultParent={workspace.rootPaths[0] ?? ""}
          onClose={() => setCloneGistOpen(false)}
          onClone={workspace.cloneRepo}
          onOpenRepo={() => {
            setCloneGistOpen(false);
            setCloneRepoOpen(true);
          }}
        />
      ) : null}

      {actionsOpen && (
        <ActionsDialog repos={workspace.repos} statuses={workspace.statuses} onClose={() => setActionsOpen(false)} />
      )}
      <AdvancedSearchDialog
        open={advancedSearchOpen}
        trees={workspace.trees}
        initialSelected={workspace.selectedPaths}
        onClose={() => setAdvancedSearchOpen(false)}
        onOpenMatch={(repo, file) => {
          workspace.selectRepo(repo, "replace");
          void workspace.openChange(repo, file, fileOpenMode(workspace.defaultEditor));
        }}
      />

      <AiCommitDialog
        open={workspace.aiOpen}
        drafts={workspace.drafts}
        generating={workspace.generating}
        busy={busy}
        aiAction={workspace.aiAction}
        logs={workspace.logs}
        pushPhase={workspace.aiPushPhase}
        pushTotal={workspace.aiPushTotal}
        pushError={workspace.error}
        error={workspace.reviewError}
        onClose={workspace.cancelAiReview}
        onChange={workspace.updateDraft}
        onToggle={workspace.toggleDraft}
        onSave={workspace.saveDrafts}
        onCommit={() => void workspace.commitDrafts(false)}
        onCommitAndPush={() => void workspace.commitDrafts(true)}
      />

      <GitPullConfirmationDialog
        pullPaths={workspace.pullPaths}
        visible={workspace.pullDialogOpen}
        logs={workspace.logs}
        error={workspace.error}
        editor={workspace.defaultEditor}
        onClose={workspace.cancelPull}
        onHide={workspace.hidePullDialog}
        onPhaseChange={setPullPhase}
        onConfirm={workspace.confirmPull}
        onOpenConflict={(path) => void workspace.openMergeInEditor(path)}
        onFinishMerge={(path) => void workspace.finishMerge(path)}
        onAbortMerge={(path) => void workspace.abortMerge(path)}
      />

      <GitPushConfirmationDialog
        pushPaths={workspace.pushPaths}
        visible={workspace.pushDialogOpen}
        logs={workspace.logs}
        error={workspace.error}
        onClose={workspace.cancelPush}
        onHide={workspace.hidePushDialog}
        onPhaseChange={setPushPhase}
        onConfirm={workspace.confirmPush}
      />

      <ActionConfirmDialog
        id="clear-commits-dialog"
        title="Clear commit messages"
        copy="Clear the commit message and description, including AI review drafts that have not been committed."
        confirmLabel="Clear"
        open={pendingAction === "clear"}
        onClose={() => setPendingAction(null)}
        onConfirm={() => {
          setPendingAction(null);
          workspace.clearCommitDrafts();
        }}
      />

      <DirtyWorkDialog
        id="match-remote-dialog"
        open={matchRepo !== null}
        title="Make branch match GitHub"
        copy={`${matchStatus?.branch ?? "This branch"} will be reset to exactly match ${matchStatus?.upstream ?? "its GitHub branch"}. Local commits that were never pushed drop off it.`}
        confirmLabel="Match GitHub"
        changed={(matchStatus?.staged ?? 0) + (matchStatus?.unstaged ?? 0)}
        untracked={matchStatus?.untracked ?? 0}
        working={matchWorking}
        error={null}
        onClose={() => {
          if (!matchWorking) setMatchRepo(null);
        }}
        onConfirm={(choice) => {
          const path = matchRepo;
          if (!path) return;
          setMatchWorking(true);
          void workspace.matchRemote(path, choice).finally(() => {
            setMatchWorking(false);
            setMatchRepo(null);
          });
        }}
      />

      <CommandPalette 
        open={commandsOpen} 
        commands={commands} 
        onOpenChange={setCommandsOpen} 
      />

    </div>
  );
}
