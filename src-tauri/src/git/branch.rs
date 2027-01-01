use std::collections::HashSet;
use std::path::Path;

use serde::{Deserialize, Serialize};

use super::command::git;
use super::diff::ensure_repo;

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
pub enum BranchKind {
    #[serde(rename = "local")]
    Local,
    #[serde(rename = "remote")]
    Remote,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RepoBranch {
    pub name: String,
    pub kind: BranchKind,
    pub current: bool,
    /// Short upstream of a local branch, such as `origin/main`.
    pub upstream: Option<String>,
    pub worktree_path: Option<String>,
    pub linked_worktree: bool,
}

/// Local branches, plus remote-tracking branches that have no local branch of the same name.
pub fn list_branches(repo: &Path) -> Result<Vec<RepoBranch>, String> {
    let mut branches = comparison_branches(repo)?;
    hide_remotes_with_local_branch(&mut branches);
    Ok(branches)
}

/// Keep both tips available when a local branch differs from its remote.
pub fn comparison_branches(repo: &Path) -> Result<Vec<RepoBranch>, String> {
    ensure_repo(repo)?;
    let output = git(
        repo,
        &[
            "-c",
            "color.ui=false",
            "-c",
            "core.quotepath=false",
            "for-each-ref",
            "--format=%(refname)%00%(upstream:short)%00%(worktreepath)",
            "refs/heads",
            "refs/remotes",
        ],
    )?;
    let mut branches = Vec::new();
    for line in output.lines() {
        if let Some(branch) = parse_ref_line(line) {
            branches.push(branch);
        }
    }
    mark_current(repo, &mut branches)?;
    sort_branches(&mut branches);
    Ok(branches)
}

/// Check out `name` and keep uncommitted changes when that branch can take them.
///
/// A remote name such as `origin/feature` creates the matching local branch and sets its upstream.
pub fn checkout_branch(repo: &Path, name: &str) -> Result<(), String> {
    ensure_repo(repo)?;
    let name = clean_branch_name(name)?;
    if ref_exists(repo, &format!("refs/heads/{name}")) {
        return switch_local(repo, &name);
    }
    if ref_exists(repo, &format!("refs/remotes/{name}")) {
        let Some(short) = remote_short_name(&name) else {
            return Err(format!("Branch {name} was not found."));
        };
        if ref_exists(repo, &format!("refs/heads/{short}")) {
            return switch_local(repo, short);
        }
        ensure_branch_idle(repo)?;
        return switch_tracking(repo, &name);
    }
    if current_name_is(repo, &name)? {
        return Ok(());
    }
    Err(format!("Branch {name} was not found."))
}

/// Create `name` at the current commit and check it out. The index and worktree stay as they are.
pub fn create_branch(repo: &Path, name: &str) -> Result<(), String> {
    ensure_repo(repo)?;
    let name = branch_name(repo, name)?;
    if ref_exists(repo, &format!("refs/heads/{name}")) {
        return Err("A branch with that name already exists.".into());
    }
    ensure_branch_idle(repo)?;
    // An unborn branch is only a name in HEAD. Point that name at the new branch
    // so the first commit lands there and untracked files stay put.
    if !has_commits(repo) {
        return point_unborn_branch(repo, &name);
    }
    // --no-track keeps a same-named remote branch from becoming the upstream.
    // The new branch still starts at the commit that is checked out now.
    git(repo, &["switch", "-c", &name, "--no-track"])
        .map(|_| ())
        .map_err(friendly_git_error)
}

/// Remove the selected checkout from its primary repository, leaving the branch ref intact.
pub fn remove_worktree(
    repo: &Path,
    branch: &str,
    path: &str,
    include_ignored: bool,
    force: bool,
) -> Result<Option<String>, String> {
    ensure_repo(repo)?;
    let branch_ref = format!("branch refs/heads/{}", clean_branch_name(branch)?);
    let listing = git(repo, &["worktree", "list", "--porcelain", "-z"])?;
    let mut records = listing.split("\0\0");
    let primary = records
        .next()
        .and_then(|entry| entry.split('\0').next()?.strip_prefix("worktree "))
        .ok_or("Git did not report the primary checkout.")?;
    let matches_checkout = records.any(|record| {
        let mut fields = record.split('\0');
        let worktree = fields
            .next()
            .and_then(|field| field.strip_prefix("worktree "));
        worktree == Some(path) && fields.any(|field| field == branch_ref)
    });
    if !matches_checkout || !is_linked_worktree(path) {
        return Err(
            "The selected branch and linked worktree no longer match. Reload Branches and try again."
                .into(),
        );
    }

    let target = Path::new(path);
    ensure_branch_idle(target)?;
    if !include_ignored {
        let status = git(
            target,
            &[
                "--no-optional-locks",
                "-c",
                "core.longpaths=true",
                "status",
                "--porcelain=v1",
                "--untracked-files=normal",
                "--ignored",
            ],
        )?;
        if status.lines().any(|line| line.starts_with("!! ")) {
            return Err(
                "This worktree contains ignored files. Move out the ones you want to keep, then select Also remove ignored files to delete the rest.".into(),
            );
        }
    }

    let primary = Path::new(primary);
    let mut args = vec!["-c", "core.longpaths=true", "worktree", "remove"];
    if force {
        // A second --force would also override a worktree lock.
        args.push("--force");
    }
    args.extend(["--", path]);
    let result = git(primary, &args);
    let Err(error) = result else {
        return Ok(None);
    };
    let error = error.replacen("git -c failed:", "git worktree remove failed:", 1);

    // Git may unregister a worktree even if deleting its directory fails.
    let still_registered = git(primary, &["worktree", "list", "--porcelain", "-z"])
        .map(|remaining| {
            remaining
                .split('\0')
                .any(|field| field.strip_prefix("worktree ") == Some(path))
        })
        .unwrap_or(true);
    if still_registered {
        if !force && error.contains("contains modified or untracked files") {
            return Err(
                "This worktree has modified or untracked files. Save anything you want to keep, or select Force removal to discard them.".into(),
            );
        }
        return Err(error);
    }
    Ok(Some(format!(
        "Git removed the worktree registration but reported a cleanup error. {error}"
    )))
}

fn is_linked_worktree(path: &str) -> bool {
    let path = Path::new(path);
    path.join(".git").is_file() && super::discover::repo_git_dir(path).is_some()
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct BranchDeletion {
    /// The local branch has commits that are not merged, so nothing was deleted. Retry with `force`.
    pub unmerged: bool,
    pub remote_deleted: bool,
}

/// Delete a local branch, and with `remote` also its upstream branch. A remote name such as
/// `origin/feature` deletes that branch on the remote.
///
/// Without `force`, a local branch that is not merged into HEAD or its upstream is left alone
/// and the result reports `unmerged`.
pub fn delete_branch(
    repo: &Path,
    name: &str,
    force: bool,
    remote: bool,
) -> Result<BranchDeletion, String> {
    ensure_repo(repo)?;
    let name = clean_branch_name(name)?;
    if ref_exists(repo, &format!("refs/heads/{name}")) {
        return delete_local(repo, &name, force, remote);
    }
    if ref_exists(repo, &format!("refs/remotes/{name}")) {
        let (remote_name, branch) = split_remote_ref(repo, &name)?;
        push_delete(repo, &remote_name, &branch)?;
        return Ok(BranchDeletion {
            unmerged: false,
            remote_deleted: true,
        });
    }
    Err(format!("Branch {name} was not found."))
}

fn delete_local(
    repo: &Path,
    name: &str,
    force: bool,
    remote: bool,
) -> Result<BranchDeletion, String> {
    if current_name_is(repo, name)? {
        return Err("Switch to another branch before deleting this one.".into());
    }
    let refname = format!("refs/heads/{name}");
    let worktree = git(
        repo,
        &["for-each-ref", "--format=%(worktreepath)", &refname],
    )?;
    if !worktree.trim_end_matches(['\r', '\n']).is_empty() {
        return Err(
            "The branch is checked out in a worktree. Remove the worktree before deleting the branch."
                .into(),
        );
    }
    let upstream = branch_upstream(repo, &refname)?;
    if !force && !is_merged(repo, &refname, upstream.as_ref()) {
        return Ok(BranchDeletion {
            unmerged: true,
            remote_deleted: false,
        });
    }
    let mut remote_deleted = false;
    if remote {
        if let Some(upstream) = &upstream {
            push_delete(repo, &upstream.remote, &upstream.merge)?;
            remote_deleted = true;
        }
    }
    git(repo, &["branch", "-D", "--", name])?;
    Ok(BranchDeletion {
        unmerged: false,
        remote_deleted,
    })
}

struct Upstream {
    remote: String,
    /// Branch ref on the remote, such as `refs/heads/feature`.
    merge: String,
    /// Remote-tracking ref, such as `refs/remotes/origin/feature`.
    tracking: String,
}

fn branch_upstream(repo: &Path, refname: &str) -> Result<Option<Upstream>, String> {
    let output = git(
        repo,
        &[
            "for-each-ref",
            "--format=%(upstream:remotename)%09%(upstream:remoteref)%09%(upstream)",
            refname,
        ],
    )?;
    let line = output.lines().next().unwrap_or("").trim();
    let mut parts = line.split('\t');
    let remote = parts.next().unwrap_or("").trim();
    let merge = parts.next().unwrap_or("").trim();
    let tracking = parts.next().unwrap_or("").trim();
    // A remote of "." tracks another local branch, which has nothing to delete on a server.
    if remote.is_empty() || remote == "." || merge.is_empty() {
        return Ok(None);
    }
    Ok(Some(Upstream {
        remote: remote.to_string(),
        merge: merge.to_string(),
        tracking: tracking.to_string(),
    }))
}

/// Same rule as `git branch -d`: merged into HEAD, or into the upstream when there is one.
fn is_merged(repo: &Path, refname: &str, upstream: Option<&Upstream>) -> bool {
    let into = |target: &str| git(repo, &["merge-base", "--is-ancestor", refname, target]).is_ok();
    if into("HEAD") {
        return true;
    }
    upstream.is_some_and(|upstream| {
        !upstream.tracking.is_empty()
            && ref_exists(repo, &upstream.tracking)
            && into(&upstream.tracking)
    })
}

/// `origin/feature` -> (`origin`, `feature`), preferring the longest remote name so a remote
/// whose name contains `/` still splits correctly.
fn split_remote_ref(repo: &Path, name: &str) -> Result<(String, String), String> {
    let remotes = git(repo, &["remote"])?;
    remotes
        .lines()
        .map(str::trim)
        .filter(|remote| !remote.is_empty())
        .filter_map(|remote| {
            let branch = name.strip_prefix(remote)?.strip_prefix('/')?;
            (!branch.is_empty()).then(|| (remote.to_string(), branch.to_string()))
        })
        .max_by_key(|(remote, _)| remote.len())
        .ok_or_else(|| format!("No remote matches {name}."))
}

fn push_delete(repo: &Path, remote: &str, branch: &str) -> Result<(), String> {
    git(repo, &["push", remote, "--delete", branch])
        .map(|_| ())
        .map_err(|error| format!("Could not delete the branch on {remote}: {error}"))
}

fn parse_ref_line(line: &str) -> Option<RepoBranch> {
    let mut fields = line.splitn(3, '\0');
    let refname = fields.next()?;
    let upstream = fields.next()?;
    let worktree_path = fields.next()?;
    if let Some(name) = refname.strip_prefix("refs/heads/") {
        if name.is_empty() {
            return None;
        }
        return Some(RepoBranch {
            name: name.to_string(),
            kind: BranchKind::Local,
            current: false,
            upstream: (!upstream.is_empty()).then(|| upstream.to_string()),
            worktree_path: (!worktree_path.is_empty()).then(|| worktree_path.to_string()),
            linked_worktree: !worktree_path.is_empty() && is_linked_worktree(worktree_path),
        });
    }
    let name = remote_branch_name(refname)?;
    Some(RepoBranch {
        name,
        kind: BranchKind::Remote,
        current: false,
        upstream: None,
        worktree_path: None,
        linked_worktree: false,
    })
}

fn remote_branch_name(refname: &str) -> Option<String> {
    let rest = refname.strip_prefix("refs/remotes/")?;
    remote_short_name(rest)?;
    Some(rest.to_string())
}

/// `origin/feature` -> `feature`. `origin/HEAD` is the remote's default pointer, not a branch.
fn remote_short_name(name: &str) -> Option<&str> {
    let (remote, branch) = name.split_once('/')?;
    if remote.is_empty() || branch.is_empty() || branch == "HEAD" {
        None
    } else {
        Some(branch)
    }
}

fn hide_remotes_with_local_branch(branches: &mut Vec<RepoBranch>) {
    let locals: HashSet<String> = branches
        .iter()
        .filter(|branch| branch.kind == BranchKind::Local)
        .map(|branch| branch.name.clone())
        .collect();
    branches.retain(|branch| match branch.kind {
        BranchKind::Local => true,
        BranchKind::Remote => {
            remote_short_name(&branch.name).is_some_and(|short| !locals.contains(short))
        }
    });
}

fn mark_current(repo: &Path, branches: &mut Vec<RepoBranch>) -> Result<(), String> {
    let current = super::status::current_branch(repo)?;
    if current.detached {
        return Ok(());
    }
    if let Some(found) = branches
        .iter_mut()
        .find(|branch| branch.kind == BranchKind::Local && branch.name == current.name)
    {
        found.current = true;
        return Ok(());
    }
    branches.push(RepoBranch {
        name: current.name,
        kind: BranchKind::Local,
        current: true,
        upstream: None,
        worktree_path: None,
        linked_worktree: false,
    });
    Ok(())
}

fn sort_branches(branches: &mut [RepoBranch]) {
    branches.sort_by(|left, right| {
        branch_order(left)
            .cmp(&branch_order(right))
            .then_with(|| left.name.to_lowercase().cmp(&right.name.to_lowercase()))
            .then_with(|| left.name.cmp(&right.name))
    });
}

fn branch_order(branch: &RepoBranch) -> u8 {
    if branch.current {
        0
    } else if branch.kind == BranchKind::Local {
        1
    } else {
        2
    }
}

fn switch_local(repo: &Path, name: &str) -> Result<(), String> {
    if current_name_is(repo, name)? {
        return Ok(());
    }
    ensure_branch_idle(repo)?;
    git(repo, &["switch", name])
        .map(|_| ())
        .map_err(friendly_git_error)
}

fn switch_tracking(repo: &Path, name: &str) -> Result<(), String> {
    git(repo, &["switch", "--track", name])
        .map(|_| ())
        .map_err(friendly_git_error)
}

fn point_unborn_branch(repo: &Path, name: &str) -> Result<(), String> {
    let current = super::status::current_branch(repo)?;
    if current.detached {
        return Err(
            "Commit once before creating a branch from a detached HEAD with no commits.".into(),
        );
    }
    if current.name == name {
        return Err("You are already on that branch.".into());
    }
    git(
        repo,
        &["symbolic-ref", "HEAD", &format!("refs/heads/{name}")],
    )
    .map(|_| ())
}

fn current_name_is(repo: &Path, name: &str) -> Result<bool, String> {
    let current = super::status::current_branch(repo)?;
    Ok(!current.detached && current.name == name)
}

fn has_commits(repo: &Path) -> bool {
    git(repo, &["rev-parse", "--verify", "--quiet", "HEAD"]).is_ok()
}

pub(super) fn ref_exists(repo: &Path, refname: &str) -> bool {
    git(repo, &["show-ref", "--verify", "--quiet", refname]).is_ok()
}

fn ensure_branch_idle(repo: &Path) -> Result<(), String> {
    let busy = git(repo, &["rev-parse", "-q", "--verify", "MERGE_HEAD"]).is_ok()
        || git(repo, &["rev-parse", "-q", "--verify", "CHERRY_PICK_HEAD"]).is_ok()
        || git(repo, &["rev-parse", "-q", "--verify", "REVERT_HEAD"]).is_ok()
        || git_path_exists(repo, "rebase-merge")
        || git_path_exists(repo, "rebase-apply");
    if busy {
        Err(
            "Finish or abort the merge, rebase, cherry-pick, or revert in this checkout first."
                .into(),
        )
    } else {
        Ok(())
    }
}

fn git_path_exists(repo: &Path, name: &str) -> bool {
    let Ok(relative) = git(repo, &["rev-parse", "--git-path", name]) else {
        return false;
    };
    let relative = relative.trim();
    !relative.is_empty() && repo.join(relative).exists()
}

pub(super) fn branch_name(repo: &Path, name: &str) -> Result<String, String> {
    let name = clean_branch_name(name)?;
    let canonical = git(repo, &["check-ref-format", "--branch", &name])
        .map_err(|_| "That branch name is not valid.".to_string())?;
    if canonical.trim() != name {
        return Err("That branch name is not valid.".into());
    }
    Ok(name)
}

pub(super) fn clean_branch_name(name: &str) -> Result<String, String> {
    let name = name.trim();
    if name.is_empty() {
        return Err("Enter a branch name.".into());
    }
    if !plausible_branch_name(name) {
        return Err("That branch name is not valid.".into());
    }
    Ok(name.to_string())
}

fn plausible_branch_name(name: &str) -> bool {
    if name.is_empty()
        || name.starts_with('-')
        || name.starts_with('/')
        || name.ends_with('/')
        || name.ends_with('.')
        || name.ends_with(".lock")
        || name.contains("//")
        || name.contains("..")
        || name.contains('@')
        || name.contains('\\')
    {
        return false;
    }
    name.chars().all(|ch| {
        !ch.is_control() && !ch.is_whitespace() && !matches!(ch, '~' | '^' | ':' | '?' | '*' | '[')
    })
}

pub(super) fn friendly_git_error(error: String) -> String {
    let lower = error.to_ascii_lowercase();
    if lower.contains("would be overwritten")
        || lower.contains("please commit your changes or stash")
        || (lower.contains("local changes") && lower.contains("switch"))
    {
        return "Those changes overlap files on that branch. Commit or stash them before switching."
            .into();
    }
    if lower.contains("already exists") {
        return "A branch with that name already exists.".into();
    }
    if lower.contains("not a valid branch name") || lower.contains("is not a valid") {
        return "That branch name is not valid.".into();
    }
    error
}

#[cfg(test)]
mod tests {
    use std::fs;
    use std::path::{Path, PathBuf};
    use std::time::{SystemTime, UNIX_EPOCH};

    use super::super::command::git;
    use super::super::status::current_branch;
    use super::{
        BranchKind, checkout_branch, create_branch, delete_branch, list_branches, ref_exists,
        remove_worktree,
    };

    fn scratch(name: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("ce-git-{name}-{nanos}"));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn run_git(dir: &Path, args: &[&str]) {
        let result = git(dir, args);
        assert!(
            result.is_ok(),
            "git {args:?} in {} failed: {result:?}",
            dir.display()
        );
    }

    fn configure(repo: &Path) {
        run_git(repo, &["config", "user.email", "ce-git@example.com"]);
        run_git(repo, &["config", "user.name", "ce-git"]);
        run_git(repo, &["config", "core.autocrlf", "false"]);
    }

    fn init_repo(path: &Path) {
        fs::create_dir_all(path).unwrap();
        run_git(path, &["init", "-b", "main"]);
        configure(path);
    }

    fn commit_file(repo: &Path, name: &str, contents: &str, message: &str) {
        fs::write(repo.join(name), contents).unwrap();
        run_git(repo, &["add", name]);
        run_git(repo, &["commit", "-m", message]);
    }

    #[test]
    fn linked_worktree_branch_exposes_its_own_changes() {
        use crate::git::{discover, file_diff, repo_diff, status_of};

        let root = scratch("branch-linked-worktree");
        let repo = root.join("repo");
        let linked = root.join("linked worktree");
        init_repo(&repo);
        commit_file(&repo, "README.md", "initial\n", "initial");
        run_git(
            &repo,
            &[
                "remote",
                "add",
                "origin",
                "https://github.com/example/repo.git",
            ],
        );
        run_git(
            &repo,
            &["worktree", "add", "-b", "topic", linked.to_str().unwrap()],
        );
        fs::write(linked.join("README.md"), "edited in the worktree\n").unwrap();
        fs::write(linked.join("new.txt"), "untracked content\n").unwrap();

        let branches = list_branches(&repo).unwrap();
        let topic = branches
            .iter()
            .find(|branch| branch.name == "topic")
            .unwrap();
        assert!(!topic.current);
        assert!(topic.linked_worktree);
        assert!(
            !branches
                .iter()
                .find(|branch| branch.current)
                .unwrap()
                .linked_worktree
        );
        let listed = Path::new(topic.worktree_path.as_deref().unwrap());
        assert_eq!(
            listed.canonicalize().unwrap(),
            linked.canonicalize().unwrap()
        );
        assert_eq!(
            discover(listed).unwrap().kind,
            crate::git::discover::NodeKind::Repo
        );
        let status = status_of(listed);
        assert_eq!(status.branch, "topic");
        assert_eq!(status.default_branch.as_deref(), Some("main"));
        assert_eq!(status.github, Some(true));
        assert!(repo_diff(&repo).unwrap().files.is_empty());
        let diff = repo_diff(listed).unwrap();
        assert_eq!(diff.files.len(), 2);
        for (name, text) in [
            ("README.md", "+edited in the worktree"),
            ("new.txt", "untracked content"),
        ] {
            let file = diff.files.iter().find(|file| file.path == name).unwrap();
            assert!(file_diff(listed, file).unwrap().patch.contains(text));
        }
        assert!(
            delete_branch(&repo, "topic", true, false)
                .unwrap_err()
                .contains("worktree")
        );

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn remove_worktree_protects_local_files_and_keeps_commits() {
        let root = scratch("branch-worktree-remove");
        let repo = root.join("repo");
        let linked = root.join("linked worktree");
        init_repo(&repo);
        commit_file(&repo, ".gitignore", "cache/\n", "ignore build cache");
        run_git(
            &repo,
            &["worktree", "add", "-b", "topic", linked.to_str().unwrap()],
        );
        commit_file(&linked, "committed.txt", "keep\n", "worktree commit");
        let tip = git(&linked, &["rev-parse", "HEAD"]).unwrap();
        let branches = list_branches(&repo).unwrap();
        let checkout_path = |name| {
            branches
                .iter()
                .find(|branch| branch.name == name)
                .unwrap()
                .worktree_path
                .as_deref()
                .unwrap()
        };
        let path = checkout_path("topic");

        assert!(remove_worktree(&repo, "main", checkout_path("main"), true, true).is_err());
        assert!(remove_worktree(&repo, "main", path, true, true).is_err());
        fs::create_dir(linked.join("cache")).unwrap();
        fs::write(linked.join("cache/data"), "ignored").unwrap();
        assert!(
            remove_worktree(&repo, "topic", path, false, false)
                .unwrap_err()
                .contains("ignored files")
        );
        assert!(linked.join("cache/data").is_file());

        fs::write(linked.join("untracked.txt"), "keep this file").unwrap();
        assert!(remove_worktree(&repo, "topic", path, true, false).is_err());
        assert!(linked.join("untracked.txt").is_file());
        fs::remove_file(linked.join("untracked.txt")).unwrap();

        run_git(&repo, &["worktree", "lock", path]);
        assert!(
            remove_worktree(&repo, "topic", path, true, true)
                .unwrap_err()
                .contains("locked")
        );
        run_git(&repo, &["worktree", "unlock", path]);
        // Starting from the worktree itself must also work, including on Windows.
        assert_eq!(
            remove_worktree(&linked, "topic", path, true, false).unwrap(),
            None
        );
        assert!(!linked.exists());
        assert_eq!(git(&repo, &["rev-parse", "refs/heads/topic"]).unwrap(), tip);
        assert!(
            !git(&repo, &["worktree", "list", "--porcelain"])
                .unwrap()
                .contains(path)
        );

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn force_remove_worktree_discards_local_changes_but_keeps_the_branch() {
        let root = scratch("branch-worktree-force");
        let repo = root.join("repo");
        let linked = root.join("linked worktree");
        init_repo(&repo);
        commit_file(&repo, ".gitignore", "cache\n", "ignore cache");
        run_git(
            &repo,
            &["worktree", "add", "-b", "topic", linked.to_str().unwrap()],
        );
        commit_file(&linked, "tracked.txt", "keep\n", "worktree commit");
        let tip = git(&linked, &["rev-parse", "HEAD"]).unwrap();
        let path = list_branches(&repo)
            .unwrap()
            .into_iter()
            .find(|branch| branch.name == "topic")
            .unwrap()
            .worktree_path
            .unwrap();

        fs::write(linked.join("tracked.txt"), "edited").unwrap();
        fs::write(linked.join("untracked.txt"), "untracked").unwrap();
        assert!(remove_worktree(&repo, "topic", &path, false, false).is_err());
        assert!(linked.join("untracked.txt").exists());

        fs::write(linked.join("cache"), "ignored").unwrap();
        assert!(
            remove_worktree(&repo, "topic", &path, false, true)
                .unwrap_err()
                .contains("ignored files")
        );
        assert!(linked.join("cache").exists());
        assert_eq!(
            remove_worktree(&repo, "topic", &path, true, true).unwrap(),
            None
        );
        assert!(!linked.exists());
        assert_eq!(git(&repo, &["rev-parse", "refs/heads/topic"]).unwrap(), tip);
        let _ = fs::remove_dir_all(root);
    }

    #[cfg(windows)]
    #[test]
    fn remove_worktree_reports_when_an_open_file_leaves_the_directory_behind() {
        use std::os::windows::fs::OpenOptionsExt;

        let root = scratch("branch-worktree-open-file");
        let repo = root.join("repo");
        let linked = root.join("linked worktree");
        init_repo(&repo);
        commit_file(&repo, ".gitignore", "cache\n", "ignore cache");
        run_git(
            &repo,
            &["worktree", "add", "-b", "topic", linked.to_str().unwrap()],
        );
        let path = list_branches(&repo)
            .unwrap()
            .into_iter()
            .find(|branch| branch.name == "topic")
            .unwrap()
            .worktree_path
            .unwrap();
        let locked_file = fs::OpenOptions::new()
            .create_new(true)
            .write(true)
            .share_mode(0)
            .open(linked.join("cache"))
            .unwrap();

        let result = remove_worktree(&repo, "topic", &path, true, false);
        assert!(linked.exists());
        let listing = git(&repo, &["worktree", "list", "--porcelain"]).unwrap();
        if listing.contains(&path) {
            assert!(result.is_err());
        } else {
            assert!(
                result
                    .unwrap()
                    .unwrap()
                    .contains("removed the worktree registration")
            );
        }

        drop(locked_file);
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn create_branch_keeps_current_changes() {
        let root = scratch("branch-create");
        let repo = root.join("repo");
        init_repo(&repo);
        commit_file(&repo, "README.md", "one\n", "initial");
        fs::write(repo.join("README.md"), "one\nedited\n").unwrap();
        fs::write(repo.join("staged.txt"), "staged\n").unwrap();
        run_git(&repo, &["add", "staged.txt"]);
        fs::write(repo.join("notes.txt"), "note\n").unwrap();

        create_branch(&repo, "feature/login").unwrap();

        let current = current_branch(&repo).unwrap();
        assert_eq!(current.name, "feature/login");
        assert!(!current.detached);
        assert_eq!(
            fs::read_to_string(repo.join("README.md")).unwrap(),
            "one\nedited\n"
        );
        let porcelain = git(&repo, &["status", "--porcelain=v1"]).unwrap();
        assert!(
            porcelain.lines().any(|line| line.ends_with("README.md")),
            "{porcelain}"
        );
        assert!(
            porcelain
                .lines()
                .any(|line| line.starts_with("A") && line.ends_with("staged.txt")),
            "{porcelain}"
        );
        assert!(
            porcelain
                .lines()
                .any(|line| line.starts_with("??") && line.ends_with("notes.txt")),
            "{porcelain}"
        );
        let main = git(&repo, &["rev-parse", "main"]).unwrap();
        let created = git(&repo, &["rev-parse", "feature/login"]).unwrap();
        assert_eq!(main, created);

        let listed = list_branches(&repo).unwrap();
        let created_row = listed
            .iter()
            .find(|branch| branch.name == "feature/login")
            .unwrap();
        assert!(created_row.current);
        assert_eq!(created_row.kind, BranchKind::Local);
        assert!(created_row.upstream.is_none());
        assert!(
            listed
                .iter()
                .any(|branch| branch.name == "main" && !branch.current)
        );

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn checkout_keeps_changes_that_do_not_overlap() {
        let root = scratch("branch-carry");
        let repo = root.join("repo");
        init_repo(&repo);
        commit_file(&repo, "README.md", "one\n", "initial");
        run_git(&repo, &["checkout", "-b", "feature"]);
        commit_file(&repo, "FEATURE.md", "feature\n", "feature");
        run_git(&repo, &["checkout", "main"]);
        fs::write(repo.join("README.md"), "one\nedited\n").unwrap();
        fs::write(repo.join("staged.txt"), "staged\n").unwrap();
        run_git(&repo, &["add", "staged.txt"]);
        fs::write(repo.join("notes.txt"), "note\n").unwrap();

        let before = list_branches(&repo).unwrap();
        assert_eq!(
            before.first().map(|branch| branch.name.as_str()),
            Some("main")
        );
        assert!(
            before
                .iter()
                .any(|branch| branch.name == "feature" && !branch.current)
        );

        checkout_branch(&repo, "feature").unwrap();

        assert_eq!(current_branch(&repo).unwrap().name, "feature");
        assert_eq!(
            fs::read_to_string(repo.join("README.md")).unwrap(),
            "one\nedited\n"
        );
        assert_eq!(
            fs::read_to_string(repo.join("notes.txt")).unwrap(),
            "note\n"
        );
        assert_eq!(
            fs::read_to_string(repo.join("FEATURE.md")).unwrap(),
            "feature\n"
        );
        let porcelain = git(&repo, &["status", "--porcelain=v1"]).unwrap();
        assert!(
            porcelain
                .lines()
                .any(|line| line.starts_with("A") && line.ends_with("staged.txt")),
            "{porcelain}"
        );

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn checkout_refuses_when_changes_would_be_overwritten() {
        let root = scratch("branch-overlap");
        let repo = root.join("repo");
        init_repo(&repo);
        commit_file(&repo, "README.md", "one\n", "initial");
        run_git(&repo, &["checkout", "-b", "feature"]);
        commit_file(&repo, "README.md", "feature\n", "feature");
        run_git(&repo, &["checkout", "main"]);
        fs::write(repo.join("README.md"), "dirty\n").unwrap();

        let error = checkout_branch(&repo, "feature").unwrap_err();
        assert!(error.contains("Commit or stash"), "{error}");
        assert_eq!(current_branch(&repo).unwrap().name, "main");
        assert_eq!(
            fs::read_to_string(repo.join("README.md")).unwrap(),
            "dirty\n"
        );

        checkout_branch(&repo, "main").unwrap();
        assert_eq!(current_branch(&repo).unwrap().name, "main");
        assert_eq!(
            fs::read_to_string(repo.join("README.md")).unwrap(),
            "dirty\n"
        );

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn create_branch_rejects_invalid_and_existing_names() {
        let root = scratch("branch-invalid");
        let repo = root.join("repo");
        init_repo(&repo);
        commit_file(&repo, "README.md", "one\n", "initial");
        fs::write(repo.join("README.md"), "dirty\n").unwrap();

        for name in [
            "",
            "  ",
            "-bad",
            "bad name",
            "HEAD",
            "has..dots",
            "feature.lock",
            "--orphan",
        ] {
            assert!(create_branch(&repo, name).is_err(), "{name}");
        }
        let exists = create_branch(&repo, "main").unwrap_err();
        assert!(exists.contains("already exists"), "{exists}");
        assert!(checkout_branch(&repo, "--orphan").is_err());
        let missing = checkout_branch(&repo, "missing").unwrap_err();
        assert!(missing.contains("not found"), "{missing}");
        assert_eq!(current_branch(&repo).unwrap().name, "main");
        assert_eq!(
            fs::read_to_string(repo.join("README.md")).unwrap(),
            "dirty\n"
        );

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn create_branch_renames_an_unborn_branch_and_keeps_files() {
        let root = scratch("branch-unborn");
        let repo = root.join("repo");
        init_repo(&repo);
        fs::write(repo.join("notes.txt"), "note\n").unwrap();

        create_branch(&repo, "feature").unwrap();

        assert_eq!(current_branch(&repo).unwrap().name, "feature");
        assert!(!current_branch(&repo).unwrap().detached);
        assert_eq!(
            fs::read_to_string(repo.join("notes.txt")).unwrap(),
            "note\n"
        );
        let listed = list_branches(&repo).unwrap();
        assert!(
            listed
                .iter()
                .any(|branch| branch.name == "feature" && branch.current)
        );
        assert!(!listed.iter().any(|branch| branch.name == "main"));

        let same = create_branch(&repo, "feature").unwrap_err();
        assert!(same.contains("already"), "{same}");

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn checkout_remote_branch_keeps_untracked_work() {
        let root = scratch("branch-remote");
        let origin = root.join("origin");
        init_repo(&origin);
        commit_file(&origin, "README.md", "one\n", "initial");
        run_git(&origin, &["checkout", "-b", "feature"]);
        commit_file(&origin, "FEATURE.md", "feature\n", "feature");
        run_git(&origin, &["checkout", "main"]);

        let clone = root.join("clone");
        run_git(&root, &["clone", origin.to_str().unwrap(), "clone"]);
        fs::write(clone.join("notes.txt"), "note\n").unwrap();

        let listed = list_branches(&clone).unwrap();
        let main = listed.iter().find(|branch| branch.name == "main").unwrap();
        assert!(main.current);
        assert_eq!(main.upstream.as_deref(), Some("origin/main"));
        assert!(listed.iter().any(|branch| {
            branch.name == "origin/feature" && branch.kind == BranchKind::Remote
        }));
        assert!(
            !listed
                .iter()
                .any(|branch| branch.name == "origin/main" || branch.name == "origin/HEAD")
        );
        let main_at = listed
            .iter()
            .position(|branch| branch.name == "main")
            .unwrap();
        let remote_at = listed
            .iter()
            .position(|branch| branch.name == "origin/feature")
            .unwrap();
        assert!(main_at < remote_at);

        checkout_branch(&clone, "origin/feature").unwrap();

        assert_eq!(current_branch(&clone).unwrap().name, "feature");
        assert_eq!(
            fs::read_to_string(clone.join("notes.txt")).unwrap(),
            "note\n"
        );
        let feature_text = fs::read_to_string(clone.join("FEATURE.md"))
            .unwrap()
            .replace("\r\n", "\n");
        assert_eq!(feature_text, "feature\n");
        let after = list_branches(&clone).unwrap();
        let feature = after
            .iter()
            .find(|branch| branch.name == "feature")
            .unwrap();
        assert!(feature.current);
        assert_eq!(feature.kind, BranchKind::Local);
        assert_eq!(feature.upstream.as_deref(), Some("origin/feature"));
        assert!(!after.iter().any(|branch| branch.name == "origin/feature"));

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn create_branch_from_detached_head_keeps_the_edit() {
        let root = scratch("branch-detached");
        let repo = root.join("repo");
        init_repo(&repo);
        commit_file(&repo, "README.md", "one\n", "initial");
        run_git(&repo, &["checkout", "--detach"]);
        fs::write(repo.join("README.md"), "two\n").unwrap();

        let listed = list_branches(&repo).unwrap();
        assert!(listed.iter().all(|branch| !branch.current));

        create_branch(&repo, "saved").unwrap();

        let current = current_branch(&repo).unwrap();
        assert_eq!(current.name, "saved");
        assert!(!current.detached);
        assert_eq!(fs::read_to_string(repo.join("README.md")).unwrap(), "two\n");

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn delete_branch_removes_a_merged_branch_and_refuses_the_current_one() {
        let root = scratch("branch-delete");
        let repo = root.join("repo");
        init_repo(&repo);
        commit_file(&repo, "README.md", "one\n", "initial");
        run_git(&repo, &["branch", "merged"]);

        let current = delete_branch(&repo, "main", false, false).unwrap_err();
        assert!(current.contains("Switch to another branch"), "{current}");
        assert!(ref_exists(&repo, "refs/heads/main"));

        let deleted = delete_branch(&repo, "merged", false, false).unwrap();
        assert!(!deleted.unmerged);
        assert!(!deleted.remote_deleted);
        assert!(!ref_exists(&repo, "refs/heads/merged"));

        let missing = delete_branch(&repo, "merged", false, false).unwrap_err();
        assert!(missing.contains("not found"), "{missing}");

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn delete_branch_needs_force_for_unmerged_work() {
        let root = scratch("branch-delete-unmerged");
        let repo = root.join("repo");
        init_repo(&repo);
        commit_file(&repo, "README.md", "one\n", "initial");
        run_git(&repo, &["checkout", "-b", "feature"]);
        commit_file(&repo, "FEATURE.md", "feature\n", "feature");
        run_git(&repo, &["checkout", "main"]);

        let first = delete_branch(&repo, "feature", false, false).unwrap();
        assert!(first.unmerged);
        assert!(ref_exists(&repo, "refs/heads/feature"));

        let forced = delete_branch(&repo, "feature", true, false).unwrap();
        assert!(!forced.unmerged);
        assert!(!ref_exists(&repo, "refs/heads/feature"));

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn delete_branch_can_remove_the_remote_branch_too() {
        let root = scratch("branch-delete-remote");
        let origin = root.join("origin");
        init_repo(&origin);
        commit_file(&origin, "README.md", "one\n", "initial");
        run_git(&origin, &["branch", "feature"]);
        run_git(&origin, &["branch", "other"]);

        let clone = root.join("clone");
        run_git(&root, &["clone", origin.to_str().unwrap(), "clone"]);
        configure(&clone);
        run_git(&clone, &["branch", "--track", "feature", "origin/feature"]);

        let deleted = delete_branch(&clone, "feature", false, true).unwrap();
        assert!(deleted.remote_deleted);
        assert!(!ref_exists(&clone, "refs/heads/feature"));
        assert!(!ref_exists(&clone, "refs/remotes/origin/feature"));
        assert!(!ref_exists(&origin, "refs/heads/feature"));

        let remote_only = delete_branch(&clone, "origin/other", false, false).unwrap();
        assert!(remote_only.remote_deleted);
        assert!(!ref_exists(&origin, "refs/heads/other"));

        let _ = fs::remove_dir_all(root);
    }
}
