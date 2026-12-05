use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Mutex, OnceLock};
use std::thread;

use portable_pty::{Child, CommandBuilder, MasterPty, PtySize, native_pty_system};
use serde::Serialize;
use tauri::{AppHandle, Emitter};

use crate::files::{self, base64_encode};

static CURRENT: AtomicU64 = AtomicU64::new(0);

struct Session {
    generation: u64,
    repo: PathBuf,
    writer: Box<dyn Write + Send>,
    master: Box<dyn MasterPty + Send>,
    child: Box<dyn Child + Send + Sync>,
}

struct TerminalState {
    generation: u64,
    session: Option<Session>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenedTerminal {
    pub generation: u64,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct TerminalChunk {
    generation: u64,
    data: String,
}

fn state() -> &'static Mutex<TerminalState> {
    static STATE: OnceLock<Mutex<TerminalState>> = OnceLock::new();
    STATE.get_or_init(|| {
        Mutex::new(TerminalState {
            generation: 0,
            session: None,
        })
    })
}

fn lock() -> std::sync::MutexGuard<'static, TerminalState> {
    state()
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

fn normalize_directory(path: &Path) -> Result<PathBuf, String> {
    let path = if path.exists() {
        files::display_path(path)
    } else {
        return Err(format!("Folder does not exist: {}", path.display()));
    };
    if !path.is_dir() {
        return Err(format!("Folder does not exist: {}", path.display()));
    }
    Ok(path)
}

fn same_directory(left: &Path, right: &Path) -> bool {
    left.as_os_str().eq_ignore_ascii_case(right.as_os_str())
}

fn pty_size(rows: u16, cols: u16) -> PtySize {
    PtySize {
        rows: rows.max(1),
        cols: cols.max(1),
        pixel_width: 0,
        pixel_height: 0,
    }
}

fn shell_command(repo: &Path) -> CommandBuilder {
    #[cfg(windows)]
    {
        let mut command = CommandBuilder::new("powershell.exe");
        command.arg("-NoLogo");
        command.arg("-NoExit");
        command.arg("-Command");
        command.arg("$OutputEncoding = [Console]::InputEncoding = [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new()");
        command.cwd(repo);
        command
    }
    #[cfg(not(windows))]
    {
        let shell = std::env::var("SHELL").unwrap_or_else(|_| "/bin/sh".into());
        let mut command = CommandBuilder::new(shell);
        command.cwd(repo);
        command
    }
}

fn shutdown(mut session: Session) {
    let _ = session.child.kill();
    drop(session.writer);
    drop(session.master);
}

fn spawn_reader(app: AppHandle, generation: u64, mut reader: Box<dyn Read + Send>) {
    thread::Builder::new()
        .name("security-terminal".into())
        .spawn(move || {
            let mut buffer = [0u8; 8192];
            loop {
                if CURRENT.load(Ordering::SeqCst) != generation {
                    break;
                }
                match reader.read(&mut buffer) {
                    Ok(0) | Err(_) => break,
                    Ok(size) => {
                        if CURRENT.load(Ordering::SeqCst) != generation {
                            break;
                        }
                        let _ = app.emit(
                            "security-terminal-data",
                            TerminalChunk {
                                generation,
                                data: base64_encode(&buffer[..size]),
                            },
                        );
                    }
                }
            }
        })
        .ok();
}

pub fn open(app: AppHandle, repo: &Path, rows: u16, cols: u16) -> Result<OpenedTerminal, String> {
    let repo = normalize_directory(repo)?;
    let (generation, previous) = {
        let mut state = lock();
        state.generation = state.generation.saturating_add(1);
        let generation = state.generation;
        CURRENT.store(generation, Ordering::SeqCst);
        let previous = state.session.take();
        (generation, previous)
    };
    if let Some(previous) = previous {
        shutdown(previous);
    }

    let size = pty_size(rows, cols);
    let system = native_pty_system();
    let pair = system
        .openpty(size)
        .map_err(|error| format!("Could not open a terminal: {error}"))?;
    let child = pair
        .slave
        .spawn_command(shell_command(&repo))
        .map_err(|error| format!("Could not open a terminal: {error}"))?;
    let reader = pair
        .master
        .try_clone_reader()
        .map_err(|error| format!("Could not open a terminal: {error}"))?;
    let writer = pair
        .master
        .take_writer()
        .map_err(|error| format!("Could not open a terminal: {error}"))?;
    spawn_reader(app, generation, reader);

    let session = Session {
        generation,
        repo,
        writer,
        master: pair.master,
        child,
    };
    let mut state = lock();
    if state.generation != generation {
        drop(state);
        shutdown(session);
        return Err("The security terminal was replaced.".into());
    }
    state.session = Some(session);
    Ok(OpenedTerminal { generation })
}

pub fn write(data: &str) -> Result<(), String> {
    let mut state = lock();
    let session = state
        .session
        .as_mut()
        .ok_or("The security terminal is not open.")?;
    session
        .writer
        .write_all(data.as_bytes())
        .map_err(|error| format!("Could not write to the terminal: {error}"))?;
    session
        .writer
        .flush()
        .map_err(|error| format!("Could not write to the terminal: {error}"))?;
    Ok(())
}

pub fn resize(rows: u16, cols: u16) -> Result<(), String> {
    let state = lock();
    let session = state
        .session
        .as_ref()
        .ok_or("The security terminal is not open.")?;
    session
        .master
        .resize(pty_size(rows, cols))
        .map_err(|error| format!("Could not resize the terminal: {error}"))?;
    Ok(())
}

pub fn close(generation: u64) {
    let session = {
        let mut state = lock();
        match state.session.as_ref() {
            Some(session) if session.generation == generation => state.session.take(),
            _ => None,
        }
    };
    if let Some(session) = session {
        CURRENT.store(0, Ordering::SeqCst);
        shutdown(session);
    }
}

pub fn run_line(repo: &Path, line: &str) -> Result<(), String> {
    let repo = normalize_directory(repo)?;
    if line.is_empty()
        || line
            .chars()
            .any(|character| matches!(character, '\n' | '\r' | '\0'))
    {
        return Err("The security command is not a single line.".into());
    }
    let mut state = lock();
    let session = state
        .session
        .as_mut()
        .ok_or("The security terminal is not open.")?;
    if !same_directory(&session.repo, &repo) {
        return Err("The security terminal is open in a different repository.".into());
    }
    let command = format!("{line}\r");
    session
        .writer
        .write_all(command.as_bytes())
        .map_err(|error| format!("Could not write to the terminal: {error}"))?;
    session
        .writer
        .flush()
        .map_err(|error| format!("Could not write to the terminal: {error}"))?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::pty_size;

    #[test]
    fn pty_size_rejects_zero() {
        let size = pty_size(0, 0);
        assert_eq!(size.rows, 1);
        assert_eq!(size.cols, 1);
    }
}
