import { getVersion } from "@tauri-apps/api/app";
import { invoke } from "@tauri-apps/api/core";
import type {
  AiSettings,
  AiPrompts,
  AppRelease,
  AppSettings,
  BatchProgress,
  BranchComparison,
  BranchDeletion,
  BranchPreview,
  BranchRef,
  BulkStashResult,
  CommitDiff,
  CommitRequest,
  CommitVerbosity,
  DirEntry,
  DirSearch,
  DirtyChoice,
  DragFoldersRequest,
  ChangeTextSearch,
  FileChange,
  FilePatch,
  GeneratedCommit,
  GithubGists,
  GithubMethod,
  GithubRepos,
  GistPublishOptions,
  GitSettings,
  GoBackPreview,
  LastCommit,
  OpenAiModel,
  CreatedPullRequest,
  CreatePullRequestRequest,
  MergePullRequestRequest,
  LaunchProgram,
  OpenInCommand,
  PublishOptions,
  ActionRun,
  ActionRunResponse,
  PullRequestCounts,
  PullRequestDetail,
  PullRequestFilter,
  PullRequestList,
  PullRequestListState,
  PullRequestReviewEvent,
  UpdatePullRequestRequest,
  RepoBranch,
  PushReview,
  RepoDiff,
  RepoGraph,
  RepoSearchResult,
  RepoStatus,
  WorktreeRemoval,
  SecurityCatalogItem,
  SecurityCommand,
  SecurityPlan,
  SecurityReview,
  SecurityReviewSettings,
  SecuritySeverity,
  StashEntry,
  StashFile,
  StashFileView,
  StashKeepSource,
  StashPatch,
  ThinkingMode,
  TreeNode,
  UndoSummary,
} from "../../../types/git";
import type { EditorId } from "./editors";

export function appVersion() {
  return getVersion();
}

export function appRelease() {
  return invoke<AppRelease>("app_release");
}

export function gitAvailable() {
  return invoke<boolean>("git_available");
}

export function gitSettings() {
  return invoke<GitSettings>("git_settings");
}

export function saveGitSettings(settings: {
  name: string;
  email: string;
  defaultBranch: string;
  autocrlf: string;
}) {
  return invoke<void>("save_git_settings", settings);
}

export function setGithubMethod(method: GithubMethod) {
  return invoke<void>("set_github_method", { method });
}

export function githubTokenSaved() {
  return invoke<boolean>("github_token_saved");
}

export function saveGithubToken(token: string) {
  return invoke<string>("save_github_token", { token });
}

export function deleteGithubToken() {
  return invoke<void>("delete_github_token");
}

export function checkGithubAuth() {
  return invoke<string>("check_github_auth");
}

export function appSettings() {
  return invoke<AppSettings>("app_settings");
}

export function saveAppSettings(settings: {
  settingsFolder: string;
  fontZoom: number;
  theme: string;
  colorMode: "dark" | "light" | "system";
  toolbarLabels: boolean;
  folderColorBackground: boolean;
  folderColorBackgroundUnique: boolean;
  folderFontColor: boolean;
  folderFontColorUnique: boolean;
  folderIndicator: boolean;
  defaultEditor: string;
  menuEditors: string[];
  openInCommands: OpenInCommand[];
  selectedPrompt: number | null;
  prompts: AiPrompts;
  folderIgnore: string;
}) {
  return invoke<AppSettings>("save_app_settings", settings);
}

export function previewAppSettings(settingsFolder: string) {
  return invoke<AppSettings>("preview_app_settings", { settingsFolder });
}

export function appExecutable() {
  return invoke<string>("app_executable");
}

export function themeCss() {
  return invoke<string>("theme_css");
}

export function patchAppSettings(patch: {
  fontZoom?: number;
  commitVerbosity?: CommitVerbosity;
  selectedPrompt?: number;
  clearSelectedPrompt?: boolean;
  rootPaths?: string[];
  removedRepos?: string[];
  lastOpenedRepo?: string;
  folderIgnore?: string;
  securityDisabled?: string[];
  securityMatchOnly?: boolean;
  securitySeverity?: SecuritySeverity;
  securityScriptDir?: string;
  securityCommands?: SecurityCommand[];
}) {
  return invoke<void>("patch_app_settings", { patch });
}

export function openaiConfigured() {
  return invoke<boolean>("openai_configured");
}

export function aiSettings() {
  return invoke<AiSettings>("ai_settings");
}

export function saveAiSettings(settings: {
  key: string;
  model: string;
  thinking: ThinkingMode;
  securityReview: SecurityReviewSettings;
  prompts: AiPrompts;
  clearKey: boolean;
}) {
  return invoke<void>("save_ai_settings", settings);
}

export function listOpenAiModels(key: string, include = "") {
  return invoke<OpenAiModel[]>("list_openai_models", { key, include });
}

export function discoverRepos(root: string) {
  return invoke<TreeNode>("discover_repos", { root });
}

export function dragFolders(request: DragFoldersRequest) {
  return invoke<void>("drag_folders", request);
}

export function repoStatuses(paths: string[], fetchRemote = false) {
  return invoke<RepoStatus[]>("repo_statuses", { paths, fetch: fetchRemote });
}

export function repoDiff(path: string) {
  return invoke<RepoDiff>("repo_diff", { path });
}

export function reviewPush(path: string, head?: string) {
  return invoke<PushReview>("review_push", { path, head });
}

export function fileDiff(path: string, file: FileChange) {
  return invoke<FilePatch>("file_diff", { path, file });
}

export function searchChangeText(path: string, query: string) {
  return invoke<ChangeTextSearch>("search_change_text", { path, query });
}

export function listBranches(repo: string, includeTracked = false) {
  return invoke<RepoBranch[]>("list_branches", { repo, includeTracked });
}

export function branchPreview(repo: string, head: BranchRef, base: BranchRef) {
  return invoke<BranchPreview>("branch_preview", { repo, head, base });
}

export function branchFileDiff(repo: string, mergeBase: string, headSha: string, file: FileChange) {
  return invoke<FilePatch>("branch_file_diff", { repo, mergeBase, headSha, file });
}

export function checkoutBranch(repo: string, name: string) {
  return invoke<void>("checkout_branch", { repo, name });
}

export function createBranch(repo: string, name: string) {
  return invoke<void>("create_branch", { repo, name });
}

export function deleteBranch(repo: string, name: string, force: boolean, remote: boolean) {
  return invoke<BranchDeletion>("delete_branch", { repo, name, force, remote });
}

export function removeWorktree(repo: string, worktree: WorktreeRemoval) {
  return invoke<string | null>("remove_worktree", { repo, ...worktree });
}

export function repoGraph(path: string, limit: number) {
  return invoke<RepoGraph>("repo_graph", { path, limit });
}

export function commitDiff(path: string, hash: string) {
  return invoke<CommitDiff>("commit_diff", { path, hash });
}

export function searchRepos(request: {
  paths: string[];
  query: string;
  matchCase: boolean;
  regex: boolean;
  wholeWord: boolean;
  glob: string;
}) {
  return invoke<RepoSearchResult[]>("search_repos", request);
}

export function generateCommitMessage(path: string, prompt: string) {
  return invoke<GeneratedCommit>("generate_commit_message", { path, prompt });
}

export function reviewSecurityChanges(path: string, files: string[]) {
  return invoke<SecurityReview>("review_security_changes", { path, files });
}

export function batchPull(paths: string[]) {
  return invoke<BatchProgress[]>("batch_pull", { paths });
}

export function batchPush(paths: string[]) {
  return invoke<BatchProgress[]>("batch_push", { paths });
}

export function publishRepo(path: string, options: PublishOptions) {
  return invoke<void>("publish_repo", { path, options });
}

export function publishGist(path: string, options: GistPublishOptions) {
  return invoke<void>("publish_gist", { path, options });
}

export function batchCommit(commits: CommitRequest[]) {
  return invoke<BatchProgress[]>("batch_commit", { commits });
}

export type FolderEditor = EditorId;

export function openInEditor(path: string, editor: FolderEditor = "default") {
  return invoke<void>("open_in_editor", { path, editor });
}

export function listLaunchPrograms() {
  return invoke<LaunchProgram[]>("list_launch_programs");
}

export function launchProgramIcon(path: string) {
  return invoke<string>("launch_program_icon", { path });
}

export function openMergeInEditor(path: string, editor: FolderEditor = "default") {
  return invoke<void>("open_merge_in_editor", { path, editor });
}

export function finishMerge(path: string) {
  return invoke<string>("finish_merge", { path });
}

export function abortMerge(path: string) {
  return invoke<string>("abort_merge", { path });
}

export function revealInExplorer(path: string) {
  return invoke<void>("reveal_in_explorer", { path });
}

export function listDirectory(repo: string, path: string) {
  return invoke<DirEntry[]>("list_directory", { repo, path });
}

export function searchDirectory(repo: string, query: string) {
  return invoke<DirSearch>("search_directory", { repo, query });
}

export function openInTerminal(path: string, command?: "gh auth login") {
  return invoke<void>("open_in_terminal", { path, command: command ?? null });
}

export function openSecurityScript(path: string, scriptId: string) {
  return invoke<void>("open_security_script", { path, scriptId });
}

export function securityCatalog() {
  return invoke<SecurityCatalogItem[]>("security_catalog");
}

export function securityPlan(path: string) {
  return invoke<SecurityPlan>("security_plan", { path });
}

export function securityScriptText(scriptId: string) {
  return invoke<string>("security_script_text", { scriptId });
}

export type SecurityTerminalSession = {
  generation: number;
};

export function openSecurityTerminal(path: string, rows: number, cols: number) {
  return invoke<SecurityTerminalSession>("security_terminal_open", { path, rows, cols });
}

export function writeSecurityTerminal(data: string) {
  return invoke<void>("security_terminal_write", { data });
}

export function resizeSecurityTerminal(rows: number, cols: number) {
  return invoke<void>("security_terminal_resize", { rows, cols });
}

export function closeSecurityTerminal(generation: number) {
  return invoke<void>("security_terminal_close", { generation });
}

export function initRepo(path: string) {
  return invoke<void>("init_repo", { path });
}

export function cloneRepo(url: string, path: string) {
  return invoke<void>("clone_repo", { url, path });
}

export function listGithubRepos(account: string) {
  return invoke<GithubRepos>("list_github_repos", { account });
}

export function listGithubGists(account: string) {
  return invoke<GithubGists>("list_github_gists", { account });
}

export function listPullRequests(path: string, state: PullRequestListState, filter: PullRequestFilter) {
  return invoke<PullRequestList>("list_pull_requests", { path, state, filter });
}

export function pullRequestDetail(path: string, number: number) {
  return invoke<PullRequestDetail>("pull_request_detail", { path, number });
}

export function pullRequestCounts(paths: string[]) {
  return invoke<PullRequestCounts[]>("pull_request_counts", { paths });
}

export function createPullRequest(path: string, request: CreatePullRequestRequest) {
  return invoke<CreatedPullRequest>("create_pull_request", { path, request });
}

export function mergePullRequest(path: string, request: MergePullRequestRequest) {
  return invoke<string>("merge_pull_request", { path, request });
}

export function reviewPullRequest(path: string, number: number, event: PullRequestReviewEvent, body: string) {
  return invoke<string>("review_pull_request", { path, number, event, body });
}

export function commentPullRequest(path: string, number: number, body: string) {
  return invoke<string>("comment_pull_request", { path, number, body });
}

export function updatePullRequest(path: string, request: UpdatePullRequestRequest) {
  return invoke<string>("update_pull_request", { path, request });
}

export function setPullRequestDraft(path: string, number: number, draft: boolean) {
  return invoke<string>("set_pull_request_draft", { path, number, draft });
}

export function checkoutPullRequest(path: string, number: number) {
  return invoke<string>("checkout_pull_request", { path, number });
}

export function generatePullRequestDescription(path: string, comparison: BranchComparison, prompt: string) {
  return invoke<GeneratedCommit>("generate_pull_request_description", { path, comparison, prompt });
}

export function openGithubUrl(url: string) {
  return invoke<void>("open_github_url", { url });
}

export function deletePath(root: string, path: string) {
  return invoke<void>("delete_path", { root, path });
}

export function deleteFolder(root: string, path: string) {
  return deletePath(root, path);
}

export type IgnoreKind = "file" | "folder" | "extension";
export type ChangeOpenMode = "editor" | "default" | Exclude<EditorId, "default">;

export function listStashes(repo: string) {
  return invoke<StashEntry[]>("list_stashes", { repo });
}

export function stashPaths(repo: string, paths: string[], message: string) {
  return invoke<void>("stash_paths", { repo, paths, message });
}

export function showStash(repo: string, id: string) {
  return invoke<StashPatch>("show_stash", { repo, id });
}

export function applyStash(repo: string, id: string, pop: boolean) {
  return invoke<void>("apply_stash", { repo, id, pop });
}

export function dropStash(repo: string, id: string) {
  return invoke<void>("drop_stash", { repo, id });
}

export function stashFiles(repo: string, id: string) {
  return invoke<StashFile[]>("stash_files", { repo, id });
}

export function stashFileSides(repo: string, id: string, path: string) {
  return invoke<StashFileView>("stash_file_sides", { repo, id, path });
}

export function keepStashFile(repo: string, id: string, path: string, source: StashKeepSource) {
  return invoke<void>("keep_stash_file", { repo, id, path, source });
}

export function discardChange(repo: string, path: string) {
  return invoke<void>("discard_change", { repo, path });
}

export function discardChanges(repo: string, paths: string[]) {
  return invoke<void>("discard_changes", { repo, paths });
}

export function restoreCommit(repo: string, hash: string, paths: string[] | null) {
  return invoke<void>("restore_commit", { repo, hash, paths });
}

export function restoreAllStashes(repo: string) {
  return invoke<BulkStashResult>("restore_all_stashes", { repo });
}

export function dropAllStashes(repo: string) {
  return invoke<BulkStashResult>("drop_all_stashes", { repo });
}

export function lastCommit(repo: string) {
  return invoke<LastCommit | null>("last_commit", { repo });
}

export function goBackPreview(repo: string, hash: string) {
  return invoke<GoBackPreview>("go_back_preview", { repo, hash });
}

export function goToCommit(repo: string, hash: string, dirty: DirtyChoice | null, updateRemote = false) {
  return invoke<string>("go_to_commit", { repo, hash, dirty, updateRemote });
}

export function matchRemote(repo: string, dirty: DirtyChoice | null) {
  return invoke<string>("match_remote", { repo, dirty });
}

export function uncommitLast(repo: string) {
  return invoke<string>("uncommit_last", { repo });
}

export function amendCommit(repo: string, message: string) {
  return invoke<string>("amend_commit", { repo, message });
}

export function branchFromCommit(repo: string, name: string, hash: string) {
  return invoke<string>("branch_from_commit", { repo, name, hash });
}

export function cherryPick(repo: string, hash: string) {
  return invoke<string>("cherry_pick", { repo, hash });
}

export function lastUndo(repo: string) {
  return invoke<UndoSummary | null>("last_undo", { repo });
}

export function undoLastAction(repo: string) {
  return invoke<string>("undo_last_action", { repo });
}

export function ignoreChange(repo: string, kind: IgnoreKind, path: string) {
  return invoke<void>("ignore_change", { repo, kind, path });
}

export function revealChange(repo: string, path: string) {
  return invoke<void>("reveal_change", { repo, path });
}

export function openChange(repo: string, path: string, mode: ChangeOpenMode) {
  return invoke<void>("open_change", { repo, path, mode });
}

export async function actionRuns(path: string): Promise<ActionRun[]> {
  const runs = await invoke<ActionRunResponse[]>("action_runs", { path });
  const now = Date.now();
  return runs.map((run) => {
    const start = run.startedAt ? Date.parse(run.startedAt) : NaN;
    const end = run.status === "completed" ? Date.parse(run.updatedAt)
      : run.status === "in_progress" ? now : NaN;
    if (!Number.isFinite(end - start)) {
      return { ...run, elapsed: null, elapsedSeconds: null };
    }
    const elapsedSeconds = Math.max(0, Math.floor((end - start) / 1000));
    const elapsed = [
      Math.floor(elapsedSeconds / 3600),
      Math.floor(elapsedSeconds / 60) % 60,
      elapsedSeconds % 60,
    ].map((part) => String(part).padStart(2, "0")).join(":");
    return { ...run, elapsed, elapsedSeconds };
  });
}
