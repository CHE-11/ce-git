use std::io::{self, BufRead, Write};
use std::process::{Command, Stdio};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use tauri_plugin_store::StoreExt;

const METHOD_KEY: &str = "githubAuthMethod";
const HELPER_FLAG: &str = "--ce-git-credential";
const HOSTS: [&str; 2] = ["github.com", "gist.github.com"];
static METHOD: Mutex<GithubMethod> = Mutex::new(GithubMethod::Cli);
static KEYRING: Mutex<()> = Mutex::new(());

#[derive(Clone, Copy, Debug, Default, Deserialize, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum GithubMethod {
    #[default]
    Cli,
    Token,
}

pub(super) fn method() -> GithubMethod {
    *METHOD.lock().unwrap_or_else(|e| e.into_inner())
}

fn stored_method(value: Option<serde_json::Value>) -> GithubMethod {
    value
        .and_then(|v| serde_json::from_value(v).ok())
        .unwrap_or_default()
}

// Authentication belongs to this device, even when the workspace is shared.
pub(crate) fn load_method(app: &tauri::AppHandle) -> Result<(), tauri_plugin_store::Error> {
    let store = app.store("settings.json")?;
    *METHOD.lock().unwrap_or_else(|e| e.into_inner()) = stored_method(store.get(METHOD_KEY));
    Ok(())
}

#[tauri::command]
pub(crate) fn set_github_method(app: tauri::AppHandle, method: GithubMethod) -> Result<(), String> {
    let mut current = METHOD.lock().unwrap_or_else(|e| e.into_inner());
    let store = app.store("settings.json").map_err(|e| e.to_string())?;
    store.set(METHOD_KEY, serde_json::json!(method));
    if let Err(error) = store.save() {
        store.set(METHOD_KEY, serde_json::json!(*current));
        return Err(error.to_string());
    }
    *current = method;
    super::github::forget_cached_auth();
    Ok(())
}

fn credential<T>(action: impl FnOnce(keyring::Entry) -> Result<T, String>) -> Result<T, String> {
    let _guard = KEYRING.lock().unwrap_or_else(|e| e.into_inner());
    let entry = keyring::Entry::new("ce-git", "github-fine-grained-token")
        .map_err(|_| "Cannot open the system credential manager.")?;
    action(entry)
}

fn read_token() -> Result<Option<String>, String> {
    credential(|entry| match entry.get_password() {
        Ok(value) => Ok(Some(value)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(_) => Err("Cannot read the GitHub token. Unlock the system credential manager.".into()),
    })
}

fn valid_token(value: &str) -> bool {
    !value.is_empty() && value.len() <= 1024 && value.bytes().all(|b| b.is_ascii_graphic())
}

fn fine_grained(value: &str) -> bool {
    valid_token(value)
        && value
            .strip_prefix("github_pat_")
            .is_some_and(|s| !s.is_empty())
}

#[tauri::command]
pub(crate) async fn github_token_saved() -> Result<bool, String> {
    crate::spawn_git(|| read_token().map(|token| token.is_some())).await?
}

#[tauri::command]
pub(crate) async fn save_github_token(token: String) -> Result<String, String> {
    let token = token.trim().to_owned();
    if !fine_grained(&token) {
        return Err(
            "Enter a fine-grained GitHub personal access token starting with github_pat_.".into(),
        );
    }
    // A failed validation must leave an existing credential intact.
    let account = super::github::verify_account(&token).await?;
    crate::spawn_git(move || {
        credential(|entry| {
            entry.set_password(&token).map_err(|_| {
                "Cannot save the GitHub token in the system credential manager.".to_string()
            })
        })
    })
    .await??;
    super::github::forget_cached_auth();
    Ok(account)
}

#[tauri::command]
pub(crate) async fn delete_github_token() -> Result<(), String> {
    crate::spawn_git(|| {
        credential(|entry| match entry.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(_) => {
                Err("Cannot remove the GitHub token from the system credential manager.".into())
            }
        })
    })
    .await??;
    super::github::forget_cached_auth();
    Ok(())
}

#[tauri::command]
pub(crate) async fn check_github_auth() -> Result<String, String> {
    let token = crate::spawn_git(|| access_token(method())).await??;
    super::github::verify_account(&token).await
}

pub(super) fn access_token(method: GithubMethod) -> Result<String, String> {
    match method {
        GithubMethod::Token => read_token()?
            .filter(|token| fine_grained(token))
            .ok_or_else(|| "Save a fine-grained GitHub token in Settings → Git.".into()),
        GithubMethod::Cli => cli_token(),
    }
}

fn cli_token() -> Result<String, String> {
    let program = super::sync::gh_executable()
        .ok_or("Install GitHub CLI or choose a token in Settings → Git.")?;
    let mut command = Command::new(program);
    command
        .args([
            "auth",
            "token",
            "--hostname",
            "github.com",
            "--secure-storage",
        ])
        .env_remove("GH_TOKEN")
        .env_remove("GITHUB_TOKEN")
        .env("GH_PROMPT_DISABLED", "1")
        .stdin(Stdio::null())
        .stderr(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000);
    }
    let output = command
        .output()
        .map_err(|_| "Could not start GitHub CLI.")?;
    // Never include command output in errors. Even a failed command may contain a token.
    if output.status.success() {
        if let Ok(value) = std::str::from_utf8(&output.stdout) {
            let token = value.trim();
            if valid_token(token) {
                return Ok(token.to_owned());
            }
        }
    }
    Err("No secure GitHub CLI sign-in found. Unlock your OS credential store and run gh auth login with a current version of GitHub CLI, or choose a token in Settings → Git.".into())
}

// Per-invocation Git helpers keep secrets out of URLs, argv, the environment and
// repository configuration. Clear inherited helpers only for these HTTPS hosts.
pub(super) fn configure_git(command: &mut Command) -> Result<(), String> {
    let exe = std::env::current_exe().map_err(|_| "Cannot locate ce-git.")?;
    let path = exe
        .to_str()
        .ok_or("Cannot use this ce-git installation path with Git.")?;
    #[cfg(windows)]
    let path = path.trim_start_matches(r"\\?\").replace('\\', "/");
    let quoted = path.replace('\'', "'\\''");
    let source = match method() {
        GithubMethod::Cli => "cli",
        GithubMethod::Token => "token",
    };
    install_helpers(command, &format!("!'{quoted}' {HELPER_FLAG} {source}"));
    Ok(())
}

fn install_helpers(command: &mut Command, helper: &str) {
    for host in HOSTS {
        let key = format!("credential.https://{host}.helper=");
        command
            .arg("-c")
            .arg(&key)
            .arg("-c")
            .arg(format!("{key}{helper}"));
    }
}

// Git also calls helpers with "store" or "erase". Only "get" may return data.
// Never let a redirect, look-alike host or non-HTTPS URL request a credential.
fn matches_request(input: impl BufRead) -> bool {
    let mut protocol = None;
    let mut host = None;
    for line in input.lines() {
        let Ok(line) = line else { return false };
        if line.is_empty() {
            break;
        }
        let Some((key, value)) = line.split_once('=') else {
            return false;
        };
        match key {
            "protocol" if protocol.is_none() => protocol = Some(value.to_owned()),
            "host" if host.is_none() => host = Some(value.to_ascii_lowercase()),
            "protocol" | "host" | "url" => return false,
            _ => {}
        }
    }
    protocol.as_deref() == Some("https") && host.as_deref().is_some_and(|h| HOSTS.contains(&h))
}

pub(crate) fn run_helper() -> bool {
    let mut args = std::env::args_os().skip(1);
    if args.next().as_deref() != Some(std::ffi::OsStr::new(HELPER_FLAG)) {
        return false;
    }
    let method = match args.next().as_deref().and_then(|s| s.to_str()) {
        Some("cli") => GithubMethod::Cli,
        Some("token") => GithubMethod::Token,
        _ => return true,
    };
    if args.next().as_deref() != Some(std::ffi::OsStr::new("get")) || args.next().is_some() {
        return true;
    }
    if matches_request(io::stdin().lock()) {
        match access_token(method) {
            Ok(token) => {
                let _ = writeln!(
                    io::stdout().lock(),
                    "username=x-access-token\npassword={token}\n"
                );
            }
            Err(message) => {
                eprintln!("{message}");
                println!("quit=true\n");
            }
        }
    }
    true
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn local_method_defaults_and_round_trips() {
        assert_eq!(stored_method(None), GithubMethod::Cli);
        assert_eq!(
            stored_method(Some(serde_json::json!("retired"))),
            GithubMethod::Cli
        );
        assert_eq!(
            stored_method(Some(serde_json::json!(42))),
            GithubMethod::Cli
        );
        for source in [GithubMethod::Cli, GithubMethod::Token] {
            assert_eq!(stored_method(Some(serde_json::json!(source))), source);
        }
    }

    #[test]
    fn secret_input_cannot_inject_credential_fields() {
        assert!(fine_grained("github_pat_example"));
        for input in [
            "",
            "ghp_example",
            "github_pat_",
            "github_pat_x\nhost=other",
            "github_pat_a b",
            "github_pat_a\0",
        ] {
            assert!(!fine_grained(input));
        }
    }

    #[test]
    fn real_git_overrides_inherited_helpers_only_on_github_https() {
        for (url, expected) in [
            ("https://github.com/team/demo", "selected"),
            ("https://alice@github.com/team/demo", "selected"),
            ("https://gist.github.com/123", "selected"),
            ("http://github.com/team/demo", "other"),
            ("https://github.com.example/team/demo", "other"),
        ] {
            // Use only synthetic helpers. No network or credential store needed.
            let mut command = Command::new("git");
            command
                .current_dir(std::env::temp_dir())
                .env("GIT_CONFIG_NOSYSTEM", "1")
                .env(
                    "GIT_CONFIG_GLOBAL",
                    if cfg!(windows) { "NUL" } else { "/dev/null" },
                )
                .env("GIT_TERMINAL_PROMPT", "0")
                .args([
                    "-c",
                    "credential.helper=",
                    "-c",
                    "credential.helper=!f() { echo username=demo; echo password=other; }; f",
                ]);
            install_helpers(
                &mut command,
                "!f() { echo username=demo; echo password=selected; }; f",
            );
            let mut child = command
                .args(["credential", "fill"])
                .stdin(Stdio::piped())
                .stdout(Stdio::piped())
                .stderr(Stdio::piped())
                .spawn()
                .unwrap();
            writeln!(child.stdin.take().unwrap(), "url={url}\n").unwrap();
            let result = child.wait_with_output().unwrap();
            assert!(
                result.status.success(),
                "credential lookup failed for {url}"
            );
            assert!(
                String::from_utf8_lossy(&result.stdout)
                    .lines()
                    .any(|line| line == format!("password={expected}")),
                "wrong helper for {url}"
            );
        }
    }

    #[test]
    fn credential_requests_must_be_unambiguous_github_https() {
        for host in HOSTS {
            assert!(matches_request(
                format!("protocol=https\nhost={host}\npath=a/b\nusername=alice\n\n").as_bytes()
            ));
        }
        for input in [
            "protocol=http\nhost=github.com",
            "protocol=https\nhost=github.com.example",
            "protocol=https\nhost=user@github.com",
            "protocol=https\nhost=github.com:8080",
            "protocol=https\nhost=github.com\nhost=example.org",
            "protocol=https\nhost=github.com\nurl=https://example.org",
            "host=github.com",
        ] {
            assert!(!matches_request(input.as_bytes()));
        }
    }
}
