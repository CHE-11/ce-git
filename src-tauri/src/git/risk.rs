//! Fast, local checks. Only filenames, commit IDs and fixed descriptions cross the bridge.
use std::collections::BTreeMap;
use std::path::Path;

use serde::Serialize;

use super::command::{git, git_prefix};
use super::diff::{
    FileChange, diff_destination, ensure_repo, is_commit_id, read_untracked_search_text,
};
use super::status::{is_github_url, origin_url, repo_is_local_only};
use crate::security::is_commit_risk_path;

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RiskFile {
    pub path: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub previous_path: Option<String>,
    pub reason: &'static str,
    pub sensitive: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub commit: Option<String>,
}

#[derive(Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PushReview {
    pub files: Vec<RiskFile>,
    pub incomplete: bool,
}

#[derive(Clone, Copy)]
struct Finding {
    reason: &'static str,
    sensitive: bool,
}

fn sensitive(reason: &'static str) -> Finding {
    Finding {
        reason,
        sensitive: true,
    }
}

fn warning(reason: &'static str) -> Finding {
    Finding {
        reason,
        sensitive: false,
    }
}

fn path_risk(path: &str) -> Option<Finding> {
    let path = path.replace('\\', "/").to_ascii_lowercase();
    let (dir, name) = path.rsplit_once('/').unwrap_or(("", &path));
    let extension = name.rsplit_once('.').map_or("", |(_, ext)| ext);
    let parent = dir.rsplit('/').next().unwrap_or_default();
    let template = matches!(extension, "example" | "sample" | "template" | "dist");
    if !template
        && (name.ends_with(".env")
            || name.contains(".env.")
            || matches!(name, ".envrc" | ".envrc.local" | ".envvault"))
    {
        return Some(sensitive("Environment variables"));
    }
    if matches!(
        extension,
        "pem" | "key" | "p12" | "pfx" | "ppk" | "jks" | "keystore" | "kdbx"
    ) || matches!(name, "id_rsa" | "id_dsa" | "id_ecdsa" | "id_ed25519")
    {
        return Some(sensitive("Key or credential store"));
    }
    if matches!(
        name,
        ".netrc"
            | "_netrc"
            | ".pypirc"
            | ".git-credentials"
            | "credentials"
            | "kubeconfig"
            | "auth.json"
            | "google-services.json"
            | "local.properties"
            | ".npm-token"
            | ".dockercfg"
            | ".htpasswd"
            | "wp-config.php"
            | "application-secrets.yml"
    ) || matches!(
        (parent, name),
        (".docker", "config.json") | (".kube", "config") | (".cargo", "credentials.toml")
    ) || (!template
        && [
            "credentials.",
            "secrets.",
            "service-account",
            "service_account",
            "client_secret",
        ]
        .iter()
        .any(|prefix| name.starts_with(prefix)))
        || name.contains("firebase-adminsdk")
        || name.contains(".tfstate")
        || name.ends_with(".tfvars.json")
        || matches!(extension, "tfvars" | "mobileprovision")
    {
        return Some(sensitive("Credential or private configuration file"));
    }
    if matches!(
        extension,
        "db" | "sqlite" | "sqlite3" | "dump" | "bak" | "backup"
    ) || name.ends_with(".sql.gz")
        || name.ends_with(".sql.dump")
        || name == "dump.sql"
    {
        return Some(sensitive("Database or backup"));
    }
    if matches!(
        extension,
        "exe" | "msi" | "dll" | "dylib" | "so" | "jar" | "wasm" | "node" | "apk" | "dmg"
    ) {
        return Some(warning("Compiled code"));
    }
    if matches!(extension, "zip" | "tgz" | "gz" | "7z" | "rar" | "tar") {
        return Some(warning("Archive"));
    }
    if matches!(
        name,
        ".gitignore" | ".dockerignore" | ".npmignore" | ".gitattributes"
    ) {
        return Some(warning("File inclusion rules"));
    }
    if matches!(
        extension,
        "sh" | "bash" | "zsh" | "ps1" | "psm1" | "cmd" | "bat" | "vbs"
    ) || matches!(parent, ".husky" | ".githooks")
        || matches!(
            name,
            "makefile" | "justfile" | "build.rs" | "jenkinsfile" | "procfile"
        )
    {
        return Some(warning("Build script or hook"));
    }
    if dir == ".github/workflows" && matches!(extension, "yml" | "yaml")
        || matches!(
            name,
            "action.yml"
                | "action.yaml"
                | ".gitlab-ci.yml"
                | ".travis.yml"
                | "azure-pipelines.yml"
                | "bitbucket-pipelines.yml"
                | "cloudbuild.yaml"
        )
        || (parent == ".circleci" && name == "config.yml")
    {
        return Some(warning("CI automation"));
    }
    if matches!(extension, "tf" | "bicep")
        || name.starts_with("dockerfile")
        || matches!(
            name,
            "compose.yml"
                | "compose.yaml"
                | "docker-compose.yaml"
                | "docker-compose.yml"
                | "devcontainer.json"
                | "tauri.conf.json"
                | "tauri.conf.json5"
                | "vercel.json"
                | "netlify.toml"
        )
        || (parent == "capabilities" && matches!(extension, "json" | "toml"))
    {
        return Some(warning("Deployment or permissions"));
    }
    if is_commit_risk_path(&path)
        || matches!(
            name,
            "gradlew"
                | "mvnw"
                | "conanfile.txt"
                | "conanfile.py"
                | "vcpkg.json"
                | "cmakelists.txt"
                | "mix.exs"
                | "mix.lock"
                | "cargo-deny.toml"
                | "renovate.json"
                | "dependabot.yml"
                | "dependabot.yaml"
                | "uv.toml"
                | "global.json"
                | ".yarnrc.yaml"
        )
    {
        return Some(warning("Dependencies or package sources"));
    }
    None
}

pub(super) fn private_path(path: &str) -> bool {
    path_risk(path).is_some_and(|risk| risk.sensitive)
}

fn looks_like_value(value: &str) -> bool {
    let value = value.trim_start();
    let quoted = value.starts_with(['"', '\'']);
    let value = value
        .trim_start_matches(['"', '\''])
        .split(['"', '\'', ' ', '\t', ',', ';'])
        .next()
        .unwrap_or_default();
    value.len() >= 4
        && !value.starts_with(['$', '<', '{', '[', '*', '%', '&', '='])
        && ![
            "example",
            "sample",
            "placeholder",
            "redacted",
            "your_",
            "your-",
            "replace_",
            "change_me",
            "changeme",
            "xxxx",
            "process.env",
            "import.meta.env",
            "os.getenv",
            "env(",
            "env::",
            "secrets.",
            "option<",
            "self.",
            "this.",
            "config.",
            "settings.",
        ]
        .iter()
        .any(|prefix| value.starts_with(prefix))
        && !matches!(
            value,
            "true"
                | "false"
                | "null"
                | "none"
                | "undefined"
                | "string"
                | "optional"
                | "await"
                | "match"
        )
        && (quoted || !value.contains(['(', ')', ':']))
}

pub(super) fn secret_line(line: &str, for_ai: bool) -> Option<&'static str> {
    if let Some((_, tail)) = line.split_once("-----BEGIN ")
        && let Some((kind, _)) = tail.split_once("PRIVATE KEY-----")
        && kind.chars().all(|c| c.is_ascii_uppercase() || c == ' ')
    {
        return Some("Private key material");
    }
    for word in line.split(|c: char| !c.is_ascii_alphanumeric() && c != '_' && c != '-') {
        if ((word.starts_with("AKIA") || word.starts_with("ASIA"))
            && word.len() == 20
            && word
                .bytes()
                .all(|b| b.is_ascii_uppercase() || b.is_ascii_digit()))
            || (word.len() >= 20
                && [
                    "ghp_",
                    "gho_",
                    "ghu_",
                    "ghs_",
                    "ghr_",
                    "github_pat_",
                    "glpat-",
                    "sk-",
                    "sk_live_",
                    "rk_live_",
                    "xoxb-",
                    "xoxp-",
                    "npm_",
                    "AIza",
                    "pypi-",
                    "hf_",
                ]
                .iter()
                .any(|prefix| word.starts_with(prefix)))
        {
            return Some("Possible access token");
        }
    }
    let lower = line.to_ascii_lowercase();
    if lower.split("://").skip(1).any(|url| {
        url.split(['/', '?', '#', ' ']).next().is_some_and(|host| {
            host.contains('@') && (host.contains(':') || !host.starts_with("git@"))
        })
    }) {
        return Some("Credentials in URL");
    }
    if (lower.contains("cleartextpassword") && lower.contains("value="))
        || ["bearer ", "authorization: basic "].iter().any(|marker| {
            lower.split(marker).skip(1).any(|tail| {
                tail.split_whitespace()
                    .next()
                    .is_some_and(|value| value.len() >= 12 && looks_like_value(value))
            })
        })
        || line.split("eyJ").skip(1).any(|tail| {
            tail.split('.')
                .take(3)
                .filter(|part| part.len() >= 8)
                .count()
                == 3
        })
    {
        return Some("Possible credential");
    }
    for (i, _) in lower.match_indices(['=', ':']) {
        let key = lower[..i].trim_end().trim_end_matches(['"', '\'']);
        let field = key
            .rsplit(|c: char| !c.is_ascii_alphanumeric() && c != '_' && c != '-')
            .next()
            .unwrap_or_default()
            .trim_start_matches(['+', '-']);
        if [
            "password",
            "passwd",
            "pwd",
            "secret",
            "token",
            "api_key",
            "api-key",
            "apikey",
            "access_key",
            "private_key",
            "privatekey",
            "npmauthident",
            "_auth",
            "secret_access_key",
            "accountkey",
        ]
        .iter()
        .any(|suffix| {
            field == *suffix
                || field
                    .strip_suffix(suffix)
                    .is_some_and(|prefix| prefix.ends_with(['_', '-']))
        }) || matches!(
            field,
            "clientsecret"
                | "accesstoken"
                | "authtoken"
                | "refreshtoken"
                | "_authtoken"
                | "npmauthtoken"
        ) {
            // Be stricter about outbound text than about showing a warning for a placeholder.
            if for_ai || looks_like_value(&lower[i + 1..]) {
                return Some("Possible hardcoded credential");
            }
        }
    }
    None
}

fn content_risk(line: &str) -> Option<Finding> {
    if let Some(reason) = secret_line(line, false) {
        return Some(sensitive(reason));
    }
    if line.contains('|') {
        let lower = line.to_ascii_lowercase();
        if [
            "curl ",
            "wget ",
            "invoke-webrequest ",
            "invoke-restmethod ",
            "iwr ",
            "irm ",
        ]
        .iter()
        .any(|command| lower.contains(command))
            && lower.split('|').skip(1).any(|command| {
                matches!(
                    command.split_whitespace().next(),
                    Some("sh" | "bash" | "zsh" | "iex" | "invoke-expression" | "powershell")
                )
            })
        {
            return Some(warning("Download piped to a shell"));
        }
    }
    if let Some((key, _)) = line.trim().split_once(':')
        && matches!(
            key.trim(),
            "\"preinstall\"" | "\"install\"" | "\"postinstall\"" | "\"prepare\""
        )
    {
        return Some(warning("Package lifecycle script"));
    }
    None
}

type Findings = BTreeMap<String, RiskFile>;

fn record(results: &mut Findings, path: &str, finding: Finding, commit: Option<&str>) {
    if results.get(path).is_some_and(|prior| {
        prior.sensitive
            || (!finding.sensitive && commit.is_some() && prior.commit.as_deref() != commit)
    }) {
        return;
    }
    results.insert(
        path.to_string(),
        RiskFile {
            path: path.to_string(),
            previous_path: None,
            reason: finding.reason,
            sensitive: finding.sensitive,
            commit: commit.map(str::to_owned),
        },
    );
}

/// Read additions only. Diff headers, removed values and unchanged context aren't new findings.
fn inspect_patch(results: &mut Findings, patch: &str, commit: Option<&str>) {
    let mut path = String::new();
    let mut in_hunk = false;
    for line in patch.lines() {
        if line.starts_with("diff --git ") {
            path = diff_destination(line).unwrap_or_default();
            in_hunk = false;
            if commit.is_some()
                && let Some(finding) = path_risk(&path)
            {
                record(results, &path, finding, commit);
            }
        } else if line.starts_with("@@ ") {
            in_hunk = true;
        } else if in_hunk
            && !path.is_empty()
            && let Some(added) = line.strip_prefix('+')
            && let Some(finding) = content_risk(added)
        {
            record(results, &path, finding, commit);
        }
    }
}

pub(super) fn review_changes(repo: &Path, files: &[FileChange], patch: &str) -> Vec<RiskFile> {
    let mut results = Findings::new();
    for file in files {
        let old = file
            .previous_path
            .as_deref()
            .filter(|_| file.status == "renamed");
        if let Some(mut finding) = path_risk(&file.path).or_else(|| old.and_then(path_risk)) {
            if file.status == "deleted" {
                finding = warning("File removed");
            } else if old.is_some_and(private_path) {
                finding = sensitive("Renamed private file");
            }
            record(&mut results, &file.path, finding, None);
        }
        if file.status == "untracked"
            && !private_path(&file.path)
            && let Some((text, _)) = read_untracked_search_text(&repo.join(&file.path))
        {
            for line in text.lines() {
                if let Some(finding) = content_risk(line) {
                    record(&mut results, &file.path, finding, None);
                    if finding.sensitive {
                        break;
                    }
                }
            }
        }
    }
    inspect_patch(&mut results, patch, None);
    for file in files {
        if let Some(risk) = results.get_mut(&file.path) {
            risk.previous_path.clone_from(&file.previous_path);
        }
    }
    results.into_values().collect()
}

pub fn review_push(repo: &Path, head: Option<&str>) -> Result<PushReview, String> {
    ensure_repo(repo)?;
    if head.is_some_and(|id| !is_commit_id(id)) {
        return Err("Invalid push commit.".into());
    }
    let origin = origin_url(repo);
    if repo_is_local_only(repo) || origin.as_deref().is_some_and(|url| !is_github_url(url)) {
        return Ok(PushReview::default());
    }
    if head.is_none() && git(repo, &["rev-parse", "--verify", "--quiet", "HEAD"]).is_err() {
        return Ok(PushReview::default());
    }
    // Walk individual commits, including the root. A later deletion doesn't unpublish a secret.
    let mut args = vec![
        "-c",
        "core.quotePath=false",
        "log",
        "--root",
        "--diff-merges=first-parent",
        "--no-ext-diff",
        "--no-textconv",
        "--no-renames",
        "--no-color",
        "--diff-filter=AMT",
        "--format=%x00%h",
        "--src-prefix=a/",
        "--dst-prefix=b/",
        "-p",
        "-U0",
        head.unwrap_or("HEAD"),
    ];
    if origin.is_some() {
        args.extend(["--not", "--remotes=origin"]);
    }
    args.push("--");
    let (history, incomplete) = git_prefix(repo, &args, 8 * 1024 * 1024)?;
    let mut results = Findings::new();
    for section in history.split('\0') {
        if let Some((hash, patch)) = section.split_once('\n')
            && is_commit_id(hash.trim())
        {
            inspect_patch(&mut results, patch, Some(hash.trim()));
        }
    }
    if incomplete {
        // Keep looking for risky names even when a large patch exhausted the content budget.
        let (names, _) = git_prefix(
            repo,
            &[
                "-c",
                "core.quotePath=false",
                "log",
                "--root",
                "--diff-merges=first-parent",
                "--no-renames",
                "--diff-filter=AMT",
                "--format=",
                "--name-only",
                "-z",
                head.unwrap_or("HEAD"),
                "--not",
                "--remotes=origin",
                "--",
            ],
            4 * 1024 * 1024,
        )?;
        for path in names.split('\0') {
            if !results.contains_key(path)
                && let Some(finding) = path_risk(path)
            {
                record(&mut results, path, finding, None);
            }
        }
    }
    Ok(PushReview {
        files: results.into_values().collect(),
        incomplete,
    })
}
