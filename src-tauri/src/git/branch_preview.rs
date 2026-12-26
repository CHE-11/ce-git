use std::path::Path;

use serde::{Deserialize, Serialize};

use super::branch::BranchKind;
use super::command::git;
use super::diff::{
    FileChange, FilePatch, UI_DIFF_LIMIT, ensure_repo, parse_name_status, truncate_text,
};
use super::status::repo_is_local_only;

#[derive(Debug, Clone, Deserialize, Serialize, PartialEq, Eq)]
pub struct BranchRef {
    pub name: String,
    pub kind: BranchKind,
}

impl BranchRef {
    fn full_name(&self) -> String {
        match self.kind {
            BranchKind::Local => format!("refs/heads/{}", self.name),
            BranchKind::Remote => format!("refs/remotes/{}", self.name),
        }
    }

    fn resolve(&self, repo: &Path) -> Result<String, String> {
        // show-ref --verify only accepts exact ref names, never rev expressions or pathspecs.
        let sha =
            git(repo, &["show-ref", "--verify", "--hash", &self.full_name()]).map_err(|_| {
                format!(
                    "{} has no commit or no longer exists. Refresh branches.",
                    self.name
                )
            })?;
        Ok(sha.trim().to_string())
    }

    fn origin_name(&self, repo: &Path) -> Result<String, String> {
        let name = match self.kind {
            BranchKind::Remote => self
                .name
                .strip_prefix("origin/")
                .ok_or("Choose a local branch or a branch on origin for a GitHub pull request.")?,
            BranchKind::Local => {
                let upstream = git(
                    repo,
                    &["for-each-ref", "--format=%(upstream)", &self.full_name()],
                )?;
                if !upstream.trim().is_empty() {
                    return upstream
                        .trim()
                        .strip_prefix("refs/remotes/origin/")
                        .map(str::to_owned)
                        .ok_or_else(|| format!("{} tracks a branch outside origin.", self.name));
                }
                &self.name
            }
        };
        Ok(name.to_string())
    }
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BranchComparison {
    pub head: BranchRef,
    pub base: BranchRef,
    pub head_sha: String,
    pub base_sha: String,
}

#[derive(Debug, Clone, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PullRequestTarget {
    pub head: String,
    pub base: String,
    pub remote_sha: Option<String>,
}

impl BranchComparison {
    pub(super) fn verify(&self, repo: &Path) -> Result<(), String> {
        ensure_repo(repo)?;
        if self.head.resolve(repo)? != self.head_sha || self.base.resolve(repo)? != self.base_sha {
            return Err("A branch changed. Refresh the comparison before continuing.".into());
        }
        Ok(())
    }

    pub(super) fn target(&self, repo: &Path) -> Result<PullRequestTarget, String> {
        let base = self.base.origin_name(repo)?;
        let head = self.head.origin_name(repo)?;
        if head == base || head == "HEAD" || base == "HEAD" {
            return Err("Choose different source and destination branches on origin.".into());
        }
        let origin = |name: &str| BranchRef {
            kind: BranchKind::Remote,
            name: format!("origin/{name}"),
        };
        if self.base.kind == BranchKind::Local
            && origin(&base).resolve(repo).as_ref() != Ok(&self.base_sha)
        {
            return Err(format!(
                "Choose origin/{base} as the base. Fetch it first if missing."
            ));
        }
        let remote_sha = match self.head.kind {
            BranchKind::Remote => Some(self.head_sha.clone()),
            BranchKind::Local => origin(&head).resolve(repo).ok(),
        };
        if remote_sha.as_ref() != Some(&self.head_sha) {
            if repo_is_local_only(repo) {
                return Err("This local-only repository cannot push changes.".into());
            }
            if let Some(sha) = &remote_sha {
                git(repo, &["merge-base", "--is-ancestor", sha, &self.head_sha])
                    .map_err(|_| format!("Sync {} with origin/{head} before opening a PR, or preview the remote branch.", self.head.name))?;
            }
        }
        Ok(PullRequestTarget {
            head,
            base,
            remote_sha,
        })
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PreviewCommit {
    pub sha: String,
    pub subject: String,
    pub body: String,
    pub author: String,
    pub committed_at: i64,
}

#[derive(Debug, Serialize)]
pub struct PreviewFile {
    #[serde(flatten)]
    pub change: FileChange,
    pub additions: Option<u64>,
    pub deletions: Option<u64>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BranchPreview {
    pub comparison: BranchComparison,
    pub merge_base: String,
    pub ahead: u64,
    pub behind: u64,
    pub commits: Vec<PreviewCommit>,
    pub files: Vec<PreviewFile>,
    pub target: Option<PullRequestTarget>,
    pub blocked_reason: Option<String>,
}

fn changed_files(repo: &Path, from: &str, to: &str) -> Result<Vec<PreviewFile>, String> {
    let diff = |mode: &str| {
        git(
            repo,
            &[
                "diff",
                "--no-ext-diff",
                "--no-textconv",
                "-M",
                "-z",
                mode,
                from,
                to,
                "--",
            ],
        )
    };
    let changes = parse_name_status(&diff("--name-status")?);
    let stats = diff("--numstat")?;
    let mut fields = stats.split('\0');
    let mut files = Vec::with_capacity(changes.len());
    for change in changes {
        let error = "Could not match line counts to changed files.";
        let mut row = fields.next().ok_or(error)?.splitn(3, '\t');
        let additions = row.next().ok_or(error)?.parse().ok();
        let deletions = row.next().ok_or(error)?.parse().ok();
        // With -z, a rename has an empty path followed by two NUL-terminated paths.
        let path = match row.next().ok_or(error)? {
            "" => {
                fields.next().ok_or(error)?;
                fields.next().ok_or(error)?
            }
            path => path,
        };
        if path != change.path {
            return Err(error.into());
        }
        files.push(PreviewFile {
            change,
            additions,
            deletions,
        });
    }
    Ok(files)
}

pub fn branch_preview(
    repo: &Path,
    head: BranchRef,
    base: BranchRef,
) -> Result<BranchPreview, String> {
    ensure_repo(repo)?;
    if head == base {
        return Err("Choose another branch as the base.".into());
    }
    let head_sha = head.resolve(repo)?;
    let base_sha = base.resolve(repo)?;
    let merge_base = git(repo, &["merge-base", &base_sha, &head_sha])
        .map_err(|_| {
            "No common ancestor found. Choose another base or fetch more history.".to_string()
        })?
        .trim()
        .to_string();
    let range = format!("{base_sha}...{head_sha}");
    let counts = git(repo, &["rev-list", "--left-right", "--count", &range, "--"])?;
    let mut counts = counts.split_whitespace();
    let mut count = || {
        counts
            .next()
            .and_then(|s| s.parse::<u64>().ok())
            .ok_or("Could not count commits.")
    };
    let behind = count()?;
    let ahead = count()?;
    let mut commits = Vec::new();
    let mut files = Vec::new();
    if ahead > 0 {
        let log = git(
            repo,
            &[
                "log",
                "-z",
                "-n",
                "100",
                "--format=%H%x00%an%x00%ct%x00%s%x00%b",
                &format!("{base_sha}..{head_sha}"),
                "--",
            ],
        )?;
        let fields: Vec<_> = log.split('\0').collect();
        for row in fields.chunks_exact(5) {
            commits.push(PreviewCommit {
                sha: row[0].to_string(),
                author: row[1].to_string(),
                committed_at: row[2].parse().unwrap_or_default(),
                subject: row[3].to_string(),
                body: row[4].trim().chars().take(4000).collect(),
            });
        }
        files = changed_files(repo, &merge_base, &head_sha)?;
    }
    let comparison = BranchComparison {
        head,
        base,
        head_sha,
        base_sha,
    };
    let (target, blocked_reason) = if ahead == 0 || files.is_empty() {
        (
            None,
            Some("No changes to propose against this base.".to_string()),
        )
    } else {
        match comparison.target(repo) {
            Ok(target) => (Some(target), None),
            Err(message) => (None, Some(message)),
        }
    };
    Ok(BranchPreview {
        comparison,
        merge_base,
        ahead,
        behind,
        commits,
        files,
        target,
        blocked_reason,
    })
}

/// Resolve only the requested file, against the same immutable tips as the file list.
pub fn branch_file_diff(
    repo: &Path,
    merge_base: &str,
    head_sha: &str,
    file: &FileChange,
) -> Result<FilePatch, String> {
    ensure_repo(repo)?;
    for hash in [merge_base, head_sha] {
        if !matches!(hash.len(), 40 | 64) || !hash.bytes().all(|b| b.is_ascii_hexdigit()) {
            return Err("Invalid comparison commit.".into());
        }
    }
    let mut args = vec![
        "--literal-pathspecs",
        "diff",
        "--no-color",
        "--no-ext-diff",
        "--no-textconv",
        "-M",
        merge_base,
        head_sha,
        "--",
        &file.path,
    ];
    if let Some(old) = file.previous_path.as_deref() {
        args.push(old);
    }
    let (patch, truncated) = truncate_text(&git(repo, &args)?, UI_DIFF_LIMIT);
    Ok(FilePatch {
        path: file.path.clone(),
        patch,
        truncated,
    })
}
