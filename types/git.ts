export type TreeNodeKind = "folder" | "repo";

export interface TreeNode {
  name: string;
  path: string;
  kind: TreeNodeKind;
  hasGithubWorkflows: boolean;
  children: TreeNode[];
}

export type DragFoldersRequest = { paths: string[] };

export type DirKind = "file" | "folder";

export interface DirEntry {
  name: string;
  relativePath: string;
  kind: DirKind;
}

export interface DirSearch {
  entries: DirEntry[];
  truncated: boolean;
}

export interface RepoStatus {
  path: string;
  name: string;
  branch: string;
  /** Local branches, including the current branch. */
  branchCount: number;
  detached: boolean;
  upstream: string | null;
  /** True when origin is GitHub or a GitHub gist, false for another host, null when origin is missing. */
  github: boolean | null;
  /** True when origin is a GitHub gist. */
  gist: boolean;
  /** True when the pre-push hook refuses pushes because the repository stays on this machine. */
  localOnly: boolean;
  ahead: number;
  behind: number;
  dirty: boolean;
  staged: number;
  unstaged: number;
  untracked: number;
  defaultBranch: string | null;
  hasCommits: boolean;
  error: string | null;
}

export type BranchKind = "local" | "remote";

export interface RepoBranch {
  name: string;
  kind: BranchKind;
  current: boolean;
  /** Upstream of a local branch, such as `origin/main`. */
  upstream: string | null;
  /** Checkout path when Git has this local branch in use. */
  worktreePath: string | null;
  /** Whether the checkout is a linked worktree eligible for removal. */
  linkedWorktree: boolean;
}

export interface WorktreeRemoval {
  branch: string;
  path: string;
  includeIgnored: boolean;
  force: boolean;
}

export type BranchRef = Pick<RepoBranch, "kind" | "name">;

export interface BranchComparison {
  head: BranchRef;
  base: BranchRef;
  headSha: string;
  baseSha: string;
}

export interface PullRequestTarget {
  /** Branch names on origin, including any configured upstream rename. */
  head: string;
  base: string;
  remoteSha: string | null;
}

export interface BranchPreview {
  comparison: BranchComparison;
  mergeBase: string;
  ahead: number;
  behind: number;
  commits: { sha: string; subject: string; body: string; author: string; committedAt: number }[];
  files: (FileChange & { additions: number | null; deletions: number | null })[];
  target: PullRequestTarget | null;
  blockedReason: string | null;
}

export interface BranchDeletion {
  /** The local branch has unmerged commits, so nothing was deleted. Retry with `force`. */
  unmerged: boolean;
  remoteDeleted: boolean;
}

export interface FileChange {
  path: string;
  previousPath?: string | null;
  status: string;
  staged: boolean;
}

export interface StashEntry {
  id: string;
  message: string;
  committedAt: number;
  pull: boolean;
}

export interface StashPatch {
  id: string;
  message: string;
  patch: string;
  truncated: boolean;
}

export interface BulkStashResult {
  done: number;
  skipped: number;
  /** The stash that stopped the run, when one did. */
  failedId: string | null;
  error: string | null;
}

/** What to do with uncommitted work before the branch moves. */
export type DirtyChoice = "stash" | "discard";

export interface UndoSummary {
  action: string;
  label: string;
  createdAt: number;
}

export interface LastCommit {
  hash: string;
  message: string;
  /** A remote branch already has this commit, so changing it needs a force push. */
  pushed: boolean;
  /** It has exactly one parent. */
  canUncommit: boolean;
}

/** A commit that leaves the branch when it goes back to an older commit. */
export interface DroppedCommit {
  hash: string;
  subject: string;
  /** The branch's upstream has it, so Pull brings it back unless the upstream moves too. */
  onRemote: boolean;
}

/** What going back to a commit would do, shown before anything changes. */
export interface GoBackPreview {
  target: string;
  /** `null` when HEAD is detached. */
  branch: string | null;
  isHead: boolean;
  /** The target is already part of this branch's history. */
  onBranch: boolean;
  /** Newest first. Capped, so `droppedTotal` can be larger. */
  dropped: DroppedCommit[];
  droppedTotal: number;
  upstream: string | null;
  /** How many dropped commits are on the upstream. */
  onRemote: number;
}

export interface StashFile {
  path: string;
  previousPath?: string | null;
  status: string;
}

export interface StashFileView {
  path: string;
  remoteRef: string;
  onRemote: boolean;
  remoteText: string;
  remoteMissing: boolean;
  remoteTruncated: boolean;
  remoteBinary: boolean;
  stashText: string;
  stashMissing: boolean;
  stashTruncated: boolean;
  stashBinary: boolean;
}

export type StashKeepSource = "remote" | "stash";

export interface SearchMatch {
  path: string;
  line: number;
  text: string;
}

export interface RepoSearchResult {
  path: string;
  name: string;
  matches: SearchMatch[];
  truncated: boolean;
  error: string | null;
}

export interface RiskFile {
  path: string;
  previousPath?: string;
  reason: string;
  sensitive: boolean;
  commit?: string;
}

export interface PushReview {
  files: RiskFile[];
  incomplete: boolean;
}

export interface RepoDiff {
  files: FileChange[];
  riskFiles: RiskFile[];
  patch: string;
  truncated: boolean;
}

export interface FilePatch {
  path: string;
  patch: string;
  truncated: boolean;
}

export interface ChangeTextSnippet {
  line: number;
  text: string;
  kind: "added" | "removed" | "untracked" | string;
}

export interface ChangeTextHit {
  path: string;
  matchCount: number;
  snippets: ChangeTextSnippet[];
}

export interface ChangeTextSearch {
  hits: ChangeTextHit[];
  truncated: boolean;
}

export type BatchAction = "pull" | "push" | "commit" | "publish" | "pull-request";

export type RepoVisibility = "private" | "public" | "internal";

export interface PublishOptions {
  name: string;
  description: string;
  visibility: RepoVisibility;
  homepage: string;
}

export interface GistPublishOptions {
  description: string;
  secret: boolean;
}

export type PublishRequest =
  | { kind: "repository"; options: PublishOptions }
  | { kind: "gist"; options: GistPublishOptions };
export type BatchStatus = "running" | "ok" | "skipped" | "failed" | "conflict";

export interface BatchProgress {
  repo: string;
  path: string;
  action: BatchAction;
  status: BatchStatus;
  message: string;
}

export interface CommitRequest {
  path: string;
  message: string;
}

export type CommitVerbosity = "quick" | "descriptive";

export interface GeneratedCommit {
  subject: string;
  description: string;
  riskFiles?: RiskFile[];
}

export type ThinkingMode = "none" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max";

export interface OpenAiModel {
  id: string;
  created: number;
  price: string;
}

export type AiPrompts = [string, string, string];

export interface SecurityReviewSettings {
  /** An empty value inherits the general AI setting. */
  model: string;
  thinking: ThinkingMode | "";
}

export interface SecurityReview {
  model: string;
  thinking: ThinkingMode;
  text: string;
}

export interface AiSettings {
  configured: boolean;
  model: string;
  thinking: ThinkingMode;
  securityReview: SecurityReviewSettings;
  prompts: AiPrompts;
}

export interface GithubRepo {
  name: string;
  url: string;
  description: string;
  private: boolean;
}

export interface GithubRepos {
  accounts: string[];
  account: string;
  repos: GithubRepo[];
  truncated: boolean;
  notice: string | null;
}

export interface GithubGist {
  id: string;
  name: string;
  url: string;
  description: string;
  public: boolean;
  folder: string;
}

export interface GithubGists {
  accounts: string[];
  account: string;
  gists: GithubGist[];
  truncated: boolean;
  notice: string | null;
}

export type PullRequestState = "open" | "closed" | "merged";
export type PullRequestListState = "open" | "closed" | "all";
export type PullRequestFilter = "all" | "mine" | "review_requested";
export type PullRequestReviewDecision = "approved" | "changes_requested" | "review_required";
export type PullRequestCheckState = "success" | "failure" | "pending" | "neutral" | "skipped";
export type PullRequestReviewEvent = "APPROVE" | "REQUEST_CHANGES" | "COMMENT";
export type PullRequestMergeMethod = "merge" | "squash" | "rebase";

export interface PullRequestLabel {
  name: string;
  /** Hex color without `#`. */
  color: string;
}

export interface PullRequestSummary {
  number: number;
  title: string;
  url: string;
  state: PullRequestState;
  draft: boolean;
  author: string;
  head: string;
  base: string;
  /** `owner/name` of the head branch's repository. Empty when the fork was deleted. */
  headRepo: string;
  crossRepo: boolean;
  createdAt: string;
  updatedAt: string;
  additions: number;
  deletions: number;
  changedFiles: number;
  comments: number;
  reviewDecision: PullRequestReviewDecision | null;
  /** Combined state of all checks, or null when there are none. */
  checks: "success" | "failure" | "pending" | null;
  labels: PullRequestLabel[];
}

export interface PullRequestList {
  owner: string;
  repo: string;
  account: string;
  pulls: PullRequestSummary[];
  total: number;
  truncated: boolean;
  /** Set when pull requests cannot be shown, such as a non-GitHub origin or no sign-in. */
  notice: string | null;
}

export interface PullRequestCommit {
  sha: string;
  subject: string;
  author: string;
  date: string;
  url: string;
}

export interface PullRequestFile {
  path: string;
  previousPath: string | null;
  status: string;
  additions: number;
  deletions: number;
  patch: string;
  /** GitHub sent no patch, for example for a binary or very large file. */
  noPatch: boolean;
}

export interface PullRequestCheck {
  name: string;
  state: PullRequestCheckState;
  description: string;
  url: string | null;
}

export interface PullRequestTimelineItem {
  id: string;
  kind: "comment" | "review";
  author: string;
  body: string;
  state: "approved" | "changes_requested" | "commented" | "dismissed" | null;
  createdAt: string;
  url: string;
}

export interface PullRequestDetail {
  pull: PullRequestSummary;
  body: string;
  /** Null while GitHub is still working out whether the PR can merge. */
  mergeable: boolean | null;
  /** GitHub's `mergeable_state`, such as `clean`, `dirty`, `blocked`, `behind`, or `unstable`. */
  mergeableState: string;
  headSha: string;
  mergedBy: string | null;
  mergedAt: string | null;
  commits: PullRequestCommit[];
  commitsTruncated: boolean;
  files: PullRequestFile[];
  filesTruncated: boolean;
  checks: PullRequestCheck[];
  timeline: PullRequestTimelineItem[];
  account: string;
  viewerIsAuthor: boolean;
  sameRepo: boolean;
  allowMerge: boolean;
  allowSquash: boolean;
  allowRebase: boolean;
  /** The head branch is checked out in this repository. */
  checkedOut: boolean;
}

export interface ActionRunResponse {
  repository: string;
  databaseId: number;
  url: string;
  updatedAt: string;
  startedAt: string | null;
  tag: string | null;
  tags: string[];
  headSha: string;
  workflowName: string | null;
  displayTitle: string;
  number: number;
  status: string;
  conclusion: string | null;
  headBranch: string | null;
  event: string;
  createdAt: string;
}

export interface ActionRun extends ActionRunResponse {
  elapsed: string | null;
  elapsedSeconds: number | null;
}

export interface PullRequestCounts {
  path: string;
  open: number;
  /** Open PR whose head is the checked-out branch. */
  currentBranchPr: number | null;
}

export interface CreatePullRequestRequest {
  comparison: BranchComparison;
  target: PullRequestTarget;
  title: string;
  body: string;
  draft: boolean;
}

export interface CreatedPullRequest {
  number: number;
  url: string;
  message: string;
}

export interface MergePullRequestRequest {
  number: number;
  method: PullRequestMergeMethod;
  commitTitle: string | null;
  commitMessage: string | null;
  headSha: string;
  deleteBranch: boolean;
}

export interface UpdatePullRequestRequest {
  number: number;
  title?: string;
  body?: string;
  state?: "open" | "closed";
}

export type GithubMethod = "cli" | "token";

export interface GitSettings {
  gitAvailable: boolean;
  githubMethod: GithubMethod;
  name: string;
  email: string;
  defaultBranch: string;
  autocrlf: string;
}

export interface AiCommitDraft {
  path: string;
  name: string;
  message: string;
  description: string;
  riskFiles: RiskFile[];
  error: string | null;
  include: boolean;
}

export type SecuritySeverity = "low" | "medium" | "high" | "critical";

/** A custom Open In entry. `command` is the command line; `{path}` is replaced with the folder or file. */
export interface OpenInCommand {
  id: string;
  label: string;
  command: string;
}

/** An installed program that can open a folder or file. `icon` is a PNG data URL, or empty. */
export interface LaunchProgram {
  name: string;
  path: string;
  command: string;
  icon: string;
}

export interface SecurityCommand {
  id: string;
  label: string;
  command: string;
}

export interface SecurityCatalogItem {
  id: string;
  group: string;
  label: string;
  honorsSeverity: boolean;
}

export type SecurityActionKind = "builtin" | "script" | "custom";

export interface SecurityAction {
  id: string;
  group: string;
  label: string;
  command: string;
  matched: boolean;
  kind: SecurityActionKind;
}

export interface SecurityPlan {
  manifests: string[];
  actions: SecurityAction[];
  matchOnly: boolean;
  severity: SecuritySeverity;
}

export interface AppSettings {
  settingsFolder: string;
  settingsFile: string;
  shared: boolean;
  warning: string | null;
  rootPaths: string[];
  removedRepos: string[];
  /** Repository opened most recently. Empty when none has been opened. */
  lastOpenedRepo: string;
  commitVerbosity: CommitVerbosity;
  selectedPrompt: number | null;
  fontZoom: number;
  theme: string;
  colorMode: "dark" | "light" | "system";
  toolbarLabels: boolean;
  /** Tint each top-level folder and the rows inside it. */
  folderColorBackground: boolean;
  /** Give each top-level folder a different background color. */
  folderColorBackgroundUnique: boolean;
  /** Color the names in each top-level folder. Mutually exclusive with the background tint. */
  folderFontColor: boolean;
  /** Give each top-level folder a different name color. */
  folderFontColorUnique: boolean;
  /** Draw a vertical line beside the children of an expanded folder. */
  folderIndicator: boolean;
  defaultEditor: string;
  menuEditors: string[];
  /** Custom Open In entries, listed after the built-in editors and agents. */
  openInCommands: OpenInCommand[];
  model: string;
  thinking: ThinkingMode;
  securityReview: SecurityReviewSettings;
  prompts: AiPrompts;
  /** One regular expression per line. Matching folders are hidden in the repository tree. */
  folderIgnore: string;
  /** Built-in scanner ids that are turned off. An empty list leaves every scanner on. */
  securityDisabled: string[];
  /** Hide built-in scanners that do not match the selected repository. */
  securityMatchOnly: boolean;
  /** Severity passed to npm, pnpm, yarn, and Snyk. */
  securitySeverity: SecuritySeverity;
  /** Folder of extra PowerShell scripts. Empty hides that group. */
  securityScriptDir: string;
  /** Commands typed into the security terminal from the Custom group. */
  securityCommands: SecurityCommand[];
}

export type GraphRefKind = "head" | "branch" | "remote" | "tag";

export interface GraphRef {
  name: string;
  kind: GraphRefKind;
}

export interface GraphCommit {
  hash: string;
  parents: string[];
  subject: string;
  author: string;
  date: string;
  refs: GraphRef[];
}

export interface RepoGraph {
  head: string | null;
  commits: GraphCommit[];
  truncated: boolean;
}

export interface AppRelease {
  version: string;
  notes: string;
}

export interface CommitDiff {
  hash: string;
  message: string;
  files: FileChange[];
  patch: string;
  truncated: boolean;
}
