use std::path::PathBuf;

use serde::Serialize;

use super::command::{GitOutput, git_available, git_output};

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GitSettings {
    pub git_available: bool,
    pub github_method: super::auth::GithubMethod,
    pub name: String,
    pub email: String,
    pub default_branch: String,
    pub autocrlf: String,
}

pub fn read_git_settings() -> Result<GitSettings, String> {
    if !git_available() {
        return Ok(GitSettings {
            git_available: false,
            github_method: super::auth::method(),
            name: String::new(),
            email: String::new(),
            default_branch: String::new(),
            autocrlf: String::new(),
        });
    }

    Ok(GitSettings {
        git_available: true,
        github_method: super::auth::method(),
        name: global_get("user.name")?,
        email: global_get("user.email")?,
        default_branch: global_get("init.defaultBranch")?,
        autocrlf: normalize_autocrlf(&global_get("core.autocrlf")?),
    })
}

pub fn save_git_settings(
    name: String,
    email: String,
    default_branch: String,
    autocrlf: String,
) -> Result<(), String> {
    if !git_available() {
        return Err("git was not found on PATH.".into());
    }

    let name = clean_name(&name)?;
    let email = clean_email(&email)?;
    let default_branch = clean_branch(&default_branch)?;
    let autocrlf = clean_autocrlf(&autocrlf)?;

    global_set("user.name", &name)?;
    global_set("user.email", &email)?;
    global_set("init.defaultBranch", &default_branch)?;
    global_set("core.autocrlf", &autocrlf)?;
    Ok(())
}

fn work_dir() -> Result<PathBuf, String> {
    let current = std::env::current_dir().unwrap_or_else(|_| std::env::temp_dir());
    if current.is_dir() {
        return Ok(current);
    }
    let temp = std::env::temp_dir();
    if temp.is_dir() {
        return Ok(temp);
    }
    Err("No working directory is available for git.".into())
}

fn run(args: &[&str]) -> Result<GitOutput, String> {
    git_output(&work_dir()?, args)
}

fn global_get(key: &str) -> Result<String, String> {
    let output = run(&["config", "--global", "--get", key])?;
    if output.success() {
        return Ok(output.stdout.trim().to_string());
    }
    if output.status == Some(1) && output.stderr.trim().is_empty() {
        return Ok(String::new());
    }
    Err(failure(&format!("Reading {key}"), &output))
}

fn global_set(key: &str, value: &str) -> Result<(), String> {
    let output = if value.is_empty() {
        run(&["config", "--global", "--unset-all", key])?
    } else {
        run(&["config", "--global", "--replace-all", key, value])?
    };
    if output.success() || (value.is_empty() && output.status == Some(5)) {
        return Ok(());
    }
    Err(failure(&format!("Saving {key}"), &output))
}

fn normalize_autocrlf(value: &str) -> String {
    let lower = value.trim().to_ascii_lowercase();
    match lower.as_str() {
        "true" | "false" | "input" => lower,
        _ => value.trim().to_string(),
    }
}

fn clean_name(name: &str) -> Result<String, String> {
    let name = name.trim();
    if name.is_empty() {
        return Err("Enter the name that should appear on commits.".into());
    }
    if name.len() > 200 || name.starts_with('-') || name.chars().any(char::is_control) {
        return Err("Enter a name without a leading dash or line break.".into());
    }
    Ok(name.to_string())
}

fn clean_email(email: &str) -> Result<String, String> {
    let email = email.trim();
    let mut parts = email.split('@');
    let local = parts.next().unwrap_or("");
    let domain = parts.next().unwrap_or("");
    let extra = parts.next();
    let ok = extra.is_none()
        && !local.is_empty()
        && domain.contains('.')
        && !domain.starts_with('.')
        && !domain.ends_with('.')
        && email.len() <= 254
        && !email.starts_with('-')
        && email
            .chars()
            .all(|character| !character.is_whitespace() && !character.is_control());
    if !ok {
        return Err("Enter an email address.".into());
    }
    Ok(email.to_string())
}

fn clean_branch(branch: &str) -> Result<String, String> {
    let branch = branch.trim();
    if branch.is_empty() {
        return Ok(String::new());
    }
    let ok = branch.len() <= 100
        && !branch.starts_with('-')
        && !branch.starts_with('/')
        && !branch.ends_with('/')
        && !branch.ends_with('.')
        && !branch.ends_with(".lock")
        && !branch.contains("//")
        && !branch.contains("..")
        && !branch.contains("@{")
        && branch.chars().all(|character| {
            character.is_ascii_alphanumeric() || matches!(character, '-' | '_' | '.' | '/')
        });
    if !ok {
        return Err("Enter a branch name such as main.".into());
    }
    Ok(branch.to_string())
}

fn clean_autocrlf(value: &str) -> Result<String, String> {
    let value = value.trim();
    if value.is_empty() || matches!(value, "true" | "false" | "input") {
        return Ok(value.to_string());
    }
    let safe = value.len() <= 32
        && !value.starts_with('-')
        && value.chars().all(|character| {
            character.is_ascii_alphanumeric() || matches!(character, '-' | '_' | '.')
        });
    if safe {
        return Ok(value.to_string());
    }
    Err("Choose a line ending setting.".into())
}

pub(crate) fn clean_account(account: &str) -> Result<String, String> {
    let account = account.trim();
    if !is_account_line(account) {
        return Err("That GitHub account name is not valid.".into());
    }
    Ok(account.to_string())
}

fn is_account_line(value: &str) -> bool {
    !value.is_empty()
        && value.len() <= 200
        && !value.starts_with('-')
        && value.chars().all(|character| {
            character.is_ascii_alphanumeric() || matches!(character, '-' | '_' | '.' | '@' | '+')
        })
}

fn failure(action: &str, output: &GitOutput) -> String {
    format!("{action} failed: {}", detail_of(output))
}

fn detail_of(output: &GitOutput) -> String {
    let stderr = output.stderr.trim();
    let stdout = output.stdout.trim();
    let detail = if !stderr.is_empty() {
        stderr
    } else if !stdout.is_empty() {
        stdout
    } else {
        return match output.status {
            Some(code) => format!("exit {code}"),
            None => "git did not exit cleanly".to_string(),
        };
    };
    redact_secrets(detail)
}

pub(crate) fn redact_secrets(value: &str) -> String {
    value
        .split_whitespace()
        .map(|word| if is_token(word) { "[redacted]" } else { word })
        .collect::<Vec<_>>()
        .join(" ")
}

fn is_token(value: &str) -> bool {
    const PREFIXES: [&str; 6] = ["ghp_", "gho_", "ghu_", "ghs_", "ghr_", "github_pat_"];
    PREFIXES.iter().any(|prefix| value.contains(prefix))
}

#[cfg(test)]
mod tests {
    use super::{clean_autocrlf, clean_branch, clean_email, clean_name, redact_secrets};

    #[test]
    fn accepts_commit_identity() {
        assert_eq!(clean_name("  Connor E  ").unwrap(), "Connor E");
        assert_eq!(
            clean_email("id+name@users.noreply.github.com").unwrap(),
            "id+name@users.noreply.github.com"
        );
        assert!(clean_name("").is_err());
        assert!(clean_name("-nope").is_err());
        assert!(clean_email("not-an-email").is_err());
        assert!(clean_branch("").unwrap().is_empty());
        assert_eq!(clean_branch("main").unwrap(), "main");
        assert!(clean_branch("-main").is_err());
        assert_eq!(clean_autocrlf("true").unwrap(), "true");
        assert!(clean_autocrlf("true\nfalse").is_err());
    }

    #[test]
    fn redacts_github_tokens() {
        assert_eq!(
            redact_secrets("token ghp_abcdefghijklmnopqrstuvwxyz rejected"),
            "token [redacted] rejected"
        );
        assert_eq!(
            redact_secrets("failed: https://alice:github_pat_example@github.com"),
            "failed: [redacted]"
        );
    }

    #[test]
    fn reads_current_settings() {
        if !crate::git::git_available() {
            return;
        }
        let settings = super::read_git_settings().expect("git settings should load");
        assert!(settings.git_available);
    }
}
