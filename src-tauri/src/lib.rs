mod ai;
mod app_settings;
mod batch;
mod dev_feedback;
mod editor;
mod files;
mod git;
mod programs;
mod security;
mod terminal;
mod update;

use std::path::{Path, PathBuf};
use std::sync::Arc;

use tauri::Manager;

use dev_feedback::{dev_feedback_probe, dev_feedback_push};

use batch::CommitRequest;
use git::{RepoDiff, RepoStatus, TreeNode, refresh_status, repo_diff as read_repo_diff, status_of};

#[tauri::command]
fn git_available() -> bool {
    git::git_available()
}

#[tauri::command]
fn git_settings() -> Result<git::GitSettings, String> {
    git::read_git_settings()
}

#[tauri::command]
fn save_git_settings(
    name: String,
    email: String,
    default_branch: String,
    autocrlf: String,
) -> Result<(), String> {
    git::save_git_settings(name, email, default_branch, autocrlf)
}

#[tauri::command]
fn app_settings(app: tauri::AppHandle) -> Result<app_settings::AppSettings, String> {
    app_settings::app_settings(&app)
}

#[tauri::command]
fn save_app_settings(
    app: tauri::AppHandle,
    settings_folder: String,
    font_zoom: u32,
    theme: String,
    color_mode: String,
    toolbar_labels: bool,
    folder_color_background: bool,
    folder_color_background_unique: bool,
    folder_font_color: bool,
    folder_font_color_unique: bool,
    folder_indicator: bool,
    default_editor: String,
    menu_editors: Vec<String>,
    open_in_commands: Option<Vec<app_settings::OpenInCommand>>,
    selected_prompt: Option<u8>,
    prompts: Vec<String>,
    folder_ignore: String,
) -> Result<app_settings::AppSettings, String> {
    app_settings::save_app_settings(
        &app,
        settings_folder,
        font_zoom,
        theme,
        color_mode,
        toolbar_labels,
        folder_color_background,
        folder_color_background_unique,
        folder_font_color,
        folder_font_color_unique,
        folder_indicator,
        default_editor,
        menu_editors,
        open_in_commands.unwrap_or_default(),
        selected_prompt,
        prompts,
        folder_ignore,
    )
}

#[tauri::command]
async fn app_release() -> Result<update::AppRelease, String> {
    update::app_release().await
}

#[tauri::command]
fn app_executable() -> Result<String, String> {
    let path = std::env::current_exe()
        .map_err(|error| format!("Couldn't find this application: {error}"))?;
    Ok(files::display_path(&path).display().to_string())
}

#[tauri::command]
fn theme_css(app: tauri::AppHandle) -> Result<String, String> {
    app_settings::theme_css(&app)
}

#[tauri::command]
fn preview_app_settings(settings_folder: String) -> Result<app_settings::AppSettings, String> {
    app_settings::preview_app_settings(settings_folder)
}

#[tauri::command]
fn patch_app_settings(
    app: tauri::AppHandle,
    patch: app_settings::AppSettingsPatch,
) -> Result<(), String> {
    app_settings::patch_app_settings(&app, patch)
}

#[tauri::command]
fn openai_configured(app: tauri::AppHandle) -> bool {
    ai::openai_configured(&app)
}

#[tauri::command]
fn ai_settings(app: tauri::AppHandle) -> Result<ai::AiSettings, String> {
    ai::ai_settings(&app)
}

#[tauri::command]
fn save_ai_settings(
    app: tauri::AppHandle,
    key: String,
    model: String,
    thinking: String,
    security_review: app_settings::SecurityReviewSettings,
    prompts: Vec<String>,
    clear_key: bool,
) -> Result<(), String> {
    ai::save_ai_settings(&app, key, model, thinking, security_review, prompts, clear_key)
}

#[tauri::command]
async fn list_openai_models(
    app: tauri::AppHandle,
    key: String,
    include: String,
) -> Result<Vec<ai::OpenAiModel>, String> {
    ai::list_openai_models(app, key, include).await
}

#[tauri::command]
async fn discover_repos(root: String) -> Result<TreeNode, String> {
    // Synchronous commands run on the WebView UI thread. A click while that
    // thread is inside a scan crashes the window, so this stays off-thread.
    spawn_git(move || git::discover(Path::new(&root))).await?
}

#[tauri::command]
async fn repo_statuses(paths: Vec<String>, fetch: Option<bool>) -> Result<Vec<RepoStatus>, String> {
    let fetch = fetch.unwrap_or(false);
    spawn_git(move || repo_statuses_blocking(paths, fetch)).await
}

#[tauri::command]
async fn repo_diff(path: String) -> Result<RepoDiff, String> {
    spawn_git(move || read_repo_diff(Path::new(&path))).await?
}

#[tauri::command]
async fn review_push(path: String, head: Option<String>) -> Result<git::PushReview, String> {
    spawn_git(move || git::review_push(Path::new(&path), head.as_deref())).await?
}

#[tauri::command]
async fn file_diff(path: String, file: git::FileChange) -> Result<git::FilePatch, String> {
    spawn_git(move || git::file_diff(Path::new(&path), &file)).await?
}

#[tauri::command]
async fn search_change_text(path: String, query: String) -> Result<git::ChangeTextSearch, String> {
    spawn_git(move || git::search_change_text(Path::new(&path), &query)).await?
}

#[tauri::command]
async fn repo_graph(path: String, limit: u32) -> Result<git::RepoGraph, String> {
    spawn_git(move || git::repo_graph(Path::new(&path), limit)).await?
}

#[tauri::command]
async fn commit_diff(path: String, hash: String) -> Result<git::CommitDiff, String> {
    spawn_git(move || git::commit_diff(Path::new(&path), &hash)).await?
}

#[tauri::command]
async fn list_branches(
    repo: String,
    include_tracked: Option<bool>,
) -> Result<Vec<git::RepoBranch>, String> {
    spawn_git(move || {
        if include_tracked.unwrap_or(false) {
            git::comparison_branches(Path::new(&repo))
        } else {
            git::list_branches(Path::new(&repo))
        }
    })
    .await?
}

#[tauri::command]
async fn branch_preview(
    repo: String,
    head: git::BranchRef,
    base: git::BranchRef,
) -> Result<git::BranchPreview, String> {
    spawn_git(move || git::branch_preview(Path::new(&repo), head, base)).await?
}

#[tauri::command]
async fn branch_file_diff(
    repo: String,
    merge_base: String,
    head_sha: String,
    file: git::FileChange,
) -> Result<git::FilePatch, String> {
    spawn_git(move || git::branch_file_diff(Path::new(&repo), &merge_base, &head_sha, &file))
        .await?
}

#[tauri::command]
async fn checkout_branch(repo: String, name: String) -> Result<(), String> {
    spawn_git(move || git::checkout_branch(Path::new(&repo), &name)).await?
}

#[tauri::command]
async fn create_branch(repo: String, name: String) -> Result<(), String> {
    spawn_git(move || git::create_branch(Path::new(&repo), &name)).await?
}

#[tauri::command]
async fn delete_branch(
    repo: String,
    name: String,
    force: bool,
    remote: bool,
) -> Result<git::BranchDeletion, String> {
    spawn_git(move || git::delete_branch(Path::new(&repo), &name, force, remote)).await?
}

#[tauri::command]
async fn remove_worktree(
    repo: String,
    branch: String,
    path: String,
    include_ignored: bool,
    force: bool,
) -> Result<Option<String>, String> {
    spawn_git(move || {
        git::remove_worktree(Path::new(&repo), &branch, &path, include_ignored, force)
    })
    .await?
}

async fn spawn_git<T: Send + 'static>(
    work: impl FnOnce() -> T + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(work)
        .await
        .map_err(|error| error.to_string())
}

fn status_concurrency(count: usize) -> usize {
    let cpus = std::thread::available_parallelism()
        .map(|value| value.get())
        .unwrap_or(8);
    cpus.clamp(8, 32).min(count.max(1))
}

fn repo_statuses_blocking(paths: Vec<String>, fetch: bool) -> Vec<RepoStatus> {
    let width = status_concurrency(paths.len());
    std::thread::scope(|scope| {
        let mut statuses = Vec::with_capacity(paths.len());
        for chunk in paths.chunks(width) {
            let handles: Vec<_> = chunk
                .iter()
                .map(|path| {
                    let path = path.clone();
                    scope.spawn(move || {
                        if fetch {
                            refresh_status(Path::new(&path))
                        } else {
                            status_of(Path::new(&path))
                        }
                    })
                })
                .collect();
            for handle in handles {
                if let Ok(status) = handle.join() {
                    statuses.push(status);
                }
            }
        }
        statuses
    })
}

#[tauri::command]
async fn search_repos(
    paths: Vec<String>,
    query: String,
    match_case: bool,
    regex: bool,
    whole_word: bool,
    glob: String,
) -> Result<Vec<git::RepoSearchResult>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        git::search_repos(paths, query, match_case, regex, whole_word, glob)
    })
    .await
    .map_err(|error| error.to_string())
}

#[tauri::command]
async fn generate_commit_message(
    app: tauri::AppHandle,
    path: String,
    prompt: String,
) -> Result<ai::GeneratedCommit, String> {
    ai::generate_commit_message(app, path, prompt).await
}

#[tauri::command]
async fn review_security_changes(
    app: tauri::AppHandle,
    path: String,
    files: Vec<String>,
) -> Result<ai::SecurityReview, String> {
    ai::review_security_changes(app, path, files).await
}

#[tauri::command]
async fn batch_pull(app: tauri::AppHandle, paths: Vec<String>) -> Vec<batch::BatchProgress> {
    batch::batch_pull(app, paths).await
}

#[tauri::command]
async fn batch_push(app: tauri::AppHandle, paths: Vec<String>) -> Vec<batch::BatchProgress> {
    batch::batch_push(app, paths).await
}

#[tauri::command]
async fn batch_commit(
    app: tauri::AppHandle,
    commits: Vec<CommitRequest>,
) -> Vec<batch::BatchProgress> {
    batch::batch_commit(app, commits).await
}

#[tauri::command]
async fn publish_repo(
    app: tauri::AppHandle,
    path: String,
    options: git::PublishOptions,
) -> Result<(), String> {
    batch::run_publish(app, path, options).await
}

#[tauri::command]
async fn publish_gist(
    app: tauri::AppHandle,
    path: String,
    options: git::GistPublishOptions,
) -> Result<(), String> {
    batch::run_publish_gist(app, path, options).await
}

#[tauri::command]
fn init_repo(path: String) -> Result<(), String> {
    git::init_repo(Path::new(&path))
}

#[tauri::command]
async fn clone_repo(url: String, path: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || git::clone_repo(&url, Path::new(&path)))
        .await
        .map_err(|error| error.to_string())?
}

#[tauri::command]
async fn list_github_repos(account: String) -> Result<git::GithubRepos, String> {
    let prepared =
        tauri::async_runtime::spawn_blocking(move || git::prepare_github_repos(&account))
            .await
            .map_err(|error| error.to_string())??;
    let (repos, truncated) = git::fetch_github_repos(&prepared.token).await?;
    let account = prepared.account.clone();
    let repos = repos
        .into_iter()
        .map(|mut repo| {
            repo.url = git::clone_url_for_account(&repo.url, &account);
            repo
        })
        .collect();
    Ok(git::GithubRepos {
        accounts: prepared.accounts,
        account: prepared.account,
        repos,
        truncated,
        notice: None,
    })
}

#[tauri::command]
async fn list_github_gists(account: String) -> Result<git::GithubGists, String> {
    let prepared =
        tauri::async_runtime::spawn_blocking(move || git::prepare_github_repos(&account))
            .await
            .map_err(|error| error.to_string())??;
    let (gists, truncated) = git::fetch_github_gists(&prepared.token).await?;
    let account = prepared.account.clone();
    let gists = gists
        .into_iter()
        .map(|mut gist| {
            gist.url = git::clone_url_for_account(&gist.url, &account);
            gist
        })
        .collect();
    Ok(git::GithubGists {
        accounts: prepared.accounts,
        account: prepared.account,
        gists,
        truncated,
        notice: None,
    })
}

#[tauri::command]
async fn list_pull_requests(
    path: String,
    state: String,
    filter: String,
) -> Result<git::PullRequestList, String> {
    git::list_pull_requests(path, state, filter).await
}

#[tauri::command]
async fn pull_request_detail(path: String, number: u64) -> Result<git::PullRequestDetail, String> {
    git::pull_request_detail(path, number).await
}

#[tauri::command]
async fn action_runs(path: String) -> Result<Vec<git::ActionRun>, String> {
    tauri::async_runtime::spawn_blocking(move || git::action_runs(Path::new(&path)))
        .await
        .map_err(|error| error.to_string())?
}

#[tauri::command]
async fn pull_request_counts(paths: Vec<String>) -> Result<Vec<git::PullRequestCounts>, String> {
    Ok(git::pull_request_counts(paths).await)
}

#[tauri::command]
async fn create_pull_request(
    path: String,
    request: git::CreatePullRequestRequest,
) -> Result<git::CreatedPullRequest, String> {
    git::create_pull_request(path, request).await
}

#[tauri::command]
async fn merge_pull_request(
    path: String,
    request: git::MergePullRequestRequest,
) -> Result<String, String> {
    git::merge_pull_request(path, request).await
}

#[tauri::command]
async fn review_pull_request(
    path: String,
    number: u64,
    event: String,
    body: String,
) -> Result<String, String> {
    git::review_pull_request(path, number, event, body).await
}

#[tauri::command]
async fn comment_pull_request(path: String, number: u64, body: String) -> Result<String, String> {
    git::comment_pull_request(path, number, body).await
}

#[tauri::command]
async fn update_pull_request(
    path: String,
    request: git::UpdatePullRequestRequest,
) -> Result<String, String> {
    git::update_pull_request(path, request).await
}

#[tauri::command]
async fn set_pull_request_draft(path: String, number: u64, draft: bool) -> Result<String, String> {
    git::set_pull_request_draft(path, number, draft).await
}

#[tauri::command]
async fn checkout_pull_request(path: String, number: u64) -> Result<String, String> {
    git::checkout_pull_request(path, number).await
}

#[tauri::command]
async fn generate_pull_request_description(
    app: tauri::AppHandle,
    path: String,
    comparison: git::BranchComparison,
    prompt: String,
) -> Result<ai::GeneratedCommit, String> {
    ai::generate_pull_request_description(app, path, comparison, prompt).await
}

#[tauri::command]
async fn open_github_url(url: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || files::open_github_url(&url))
        .await
        .map_err(|error| error.to_string())?
}

fn custom_open_in(app: &tauri::AppHandle, editor: &str) -> Result<Option<String>, String> {
    if app_settings::is_open_in_id(editor) {
        app_settings::open_in_command(app, editor).map(Some)
    } else {
        Ok(None)
    }
}

#[tauri::command]
async fn drag_folders(
    app: tauri::AppHandle,
    window: tauri::Window,
    paths: Vec<PathBuf>,
) -> Result<(), String> {
    if paths.is_empty()
        || paths
            .iter()
            .any(|path| !path.is_absolute() || !path.is_dir())
    {
        return Err("Drag requires one or more existing absolute folder paths".into());
    }
    let (tx, rx) = std::sync::mpsc::channel();
    app.run_on_main_thread(move || {
        #[cfg(target_os = "linux")]
        let raw_window = window.gtk_window();
        #[cfg(not(target_os = "linux"))]
        let raw_window = tauri::Result::Ok(window);
        let result = raw_window.map_err(|e| e.to_string()).and_then(|window| {
            drag::start_drag(
                &window,
                drag::DragItem::Files(paths),
                drag::Image::Raw(include_bytes!("../icons/icon.png").to_vec()),
                |_, _| {},
                drag::Options {
                    mode: drag::DragMode::Copy,
                    ..Default::default()
                },
            )
            .map_err(|e| e.to_string())
        });
        let _ = tx.send(result);
    })
    .map_err(|e| e.to_string())?;
    rx.recv().map_err(|e| e.to_string())?
}

#[tauri::command]
async fn list_launch_programs() -> Result<Vec<programs::LaunchProgram>, String> {
    Ok(spawn_git(programs::list_launch_programs).await?)
}

#[tauri::command]
async fn launch_program_icon(path: String) -> Result<String, String> {
    Ok(spawn_git(move || programs::launch_program_icon(&path)).await?)
}

#[tauri::command]
async fn open_in_editor(app: tauri::AppHandle, path: String, editor: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let custom = custom_open_in(&app, &editor)?;
        crate::editor::open_in_editor(Path::new(&path), &editor, custom.as_deref())
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
async fn open_merge_in_editor(
    app: tauri::AppHandle,
    path: String,
    editor: String,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let custom = custom_open_in(&app, &editor)?;
        let repo = PathBuf::from(&path);
        let files = git::conflict_files(&repo)
            .into_iter()
            .map(|relative| repo.join(relative))
            .filter(|file| file.is_file())
            .take(12)
            .collect::<Vec<_>>();
        crate::editor::open_in_editor_with_files(&repo, &files, &editor, custom.as_deref())
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
async fn finish_merge(path: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || git::continue_merge(Path::new(&path)))
        .await
        .map_err(|error| error.to_string())?
}

#[tauri::command]
async fn abort_merge(path: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || git::abort_merge(Path::new(&path)))
        .await
        .map_err(|error| error.to_string())?
}

#[tauri::command]
async fn delete_path(root: String, path: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        files::delete_folder(Path::new(&root), Path::new(&path))
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
async fn list_stashes(repo: String) -> Result<Vec<git::StashEntry>, String> {
    spawn_git(move || git::list_stashes(Path::new(&repo))).await?
}

#[tauri::command]
async fn stash_paths(repo: String, paths: Vec<String>, message: String) -> Result<(), String> {
    spawn_git(move || git::stash_paths(Path::new(&repo), &paths, &message)).await?
}

#[tauri::command]
async fn show_stash(repo: String, id: String) -> Result<git::StashPatch, String> {
    spawn_git(move || git::show_stash(Path::new(&repo), &id)).await?
}

#[tauri::command]
async fn apply_stash(repo: String, id: String, pop: bool) -> Result<(), String> {
    spawn_git(move || git::apply_stash(Path::new(&repo), &id, pop)).await?
}

#[tauri::command]
async fn drop_stash(repo: String, id: String) -> Result<(), String> {
    spawn_git(move || git::drop_stash(Path::new(&repo), &id)).await?
}

#[tauri::command]
async fn stash_files(repo: String, id: String) -> Result<Vec<git::StashFile>, String> {
    spawn_git(move || git::stash_files(Path::new(&repo), &id)).await?
}

#[tauri::command]
async fn stash_file_sides(
    repo: String,
    id: String,
    path: String,
) -> Result<git::StashFileView, String> {
    spawn_git(move || git::stash_file_sides(Path::new(&repo), &id, &path)).await?
}

#[tauri::command]
async fn keep_stash_file(
    repo: String,
    id: String,
    path: String,
    source: String,
) -> Result<(), String> {
    spawn_git(move || git::keep_stash_file(Path::new(&repo), &id, &path, &source)).await?
}

#[tauri::command]
async fn discard_change(repo: String, path: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || git::discard_change(Path::new(&repo), &path))
        .await
        .map_err(|error| error.to_string())?
}

#[tauri::command]
async fn restore_commit(
    repo: String,
    hash: String,
    paths: Option<Vec<String>>,
) -> Result<(), String> {
    spawn_git(move || git::restore_commit(Path::new(&repo), &hash, paths.as_deref())).await?
}

#[tauri::command]
async fn discard_changes(repo: String, paths: Vec<String>) -> Result<(), String> {
    spawn_git(move || git::discard_changes(Path::new(&repo), &paths)).await?
}

#[tauri::command]
async fn restore_all_stashes(repo: String) -> Result<git::BulkStashResult, String> {
    spawn_git(move || git::restore_all_stashes(Path::new(&repo))).await?
}

#[tauri::command]
async fn drop_all_stashes(repo: String) -> Result<git::BulkStashResult, String> {
    spawn_git(move || git::drop_all_stashes(Path::new(&repo))).await?
}

#[tauri::command]
async fn last_commit(repo: String) -> Result<Option<git::LastCommit>, String> {
    spawn_git(move || git::last_commit(Path::new(&repo))).await?
}

#[tauri::command]
async fn go_back_preview(repo: String, hash: String) -> Result<git::GoBackPreview, String> {
    spawn_git(move || git::go_back_preview(Path::new(&repo), &hash)).await?
}

#[tauri::command]
async fn go_to_commit(
    repo: String,
    hash: String,
    dirty: Option<String>,
    update_remote: Option<bool>,
) -> Result<String, String> {
    spawn_git(move || {
        git::go_to_commit(
            Path::new(&repo),
            &hash,
            dirty.as_deref(),
            update_remote.unwrap_or(false),
        )
    })
    .await?
}

#[tauri::command]
async fn match_remote(repo: String, dirty: Option<String>) -> Result<String, String> {
    spawn_git(move || git::match_remote(Path::new(&repo), dirty.as_deref())).await?
}

#[tauri::command]
async fn uncommit_last(repo: String) -> Result<String, String> {
    spawn_git(move || git::uncommit_last(Path::new(&repo))).await?
}

#[tauri::command]
async fn amend_commit(repo: String, message: String) -> Result<String, String> {
    spawn_git(move || git::amend_commit(Path::new(&repo), &message)).await?
}

#[tauri::command]
async fn branch_from_commit(repo: String, name: String, hash: String) -> Result<String, String> {
    spawn_git(move || git::branch_from_commit(Path::new(&repo), &name, &hash)).await?
}

#[tauri::command]
async fn cherry_pick(repo: String, hash: String) -> Result<String, String> {
    spawn_git(move || git::cherry_pick(Path::new(&repo), &hash)).await?
}

#[tauri::command]
async fn last_undo(repo: String) -> Result<Option<git::UndoSummary>, String> {
    spawn_git(move || git::last_undo(Path::new(&repo))).await?
}

#[tauri::command]
async fn undo_last_action(repo: String) -> Result<String, String> {
    spawn_git(move || git::undo_last_action(Path::new(&repo))).await?
}

#[tauri::command]
async fn ignore_change(repo: String, kind: String, path: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || git::ignore_change(Path::new(&repo), &kind, &path))
        .await
        .map_err(|error| error.to_string())?
}

#[tauri::command]
async fn open_in_terminal(path: String, command: Option<String>) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        files::open_in_terminal(Path::new(&path), command.as_deref())
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
async fn security_terminal_open(
    app: tauri::AppHandle,
    path: String,
    rows: u16,
    cols: u16,
) -> Result<terminal::OpenedTerminal, String> {
    tauri::async_runtime::spawn_blocking(move || terminal::open(app, Path::new(&path), rows, cols))
        .await
        .map_err(|error| error.to_string())?
}

#[tauri::command]
async fn security_terminal_write(data: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || terminal::write(&data))
        .await
        .map_err(|error| error.to_string())?
}

#[tauri::command]
async fn security_terminal_resize(rows: u16, cols: u16) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || terminal::resize(rows, cols))
        .await
        .map_err(|error| error.to_string())?
}

#[tauri::command]
async fn security_terminal_close(generation: u64) {
    tauri::async_runtime::spawn_blocking(move || terminal::close(generation))
        .await
        .ok();
}

#[tauri::command]
fn security_catalog() -> Vec<security::CatalogItem> {
    security::catalog()
}

#[tauri::command]
async fn security_plan(
    app: tauri::AppHandle,
    path: String,
) -> Result<security::SecurityPlan, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let settings = app_settings::app_settings(&app)?;
        security::plan(
            Path::new(&path),
            &security::SecurityPrefs::from_settings(&settings),
        )
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
async fn security_script_text(app: tauri::AppHandle, script_id: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let settings = app_settings::app_settings(&app)?;
        files::security_script_body(Path::new(&settings.security_script_dir), &script_id)
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
async fn open_security_script(
    app: tauri::AppHandle,
    path: String,
    script_id: String,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let settings = app_settings::app_settings(&app)?;
        let line = security::terminal_line(
            Path::new(&path),
            &script_id,
            &security::SecurityPrefs::from_settings(&settings),
        )?;
        terminal::run_line(Path::new(&path), &line)
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
async fn reveal_in_explorer(path: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || files::reveal_path(Path::new(&path)))
        .await
        .map_err(|error| error.to_string())?
}

#[tauri::command]
async fn reveal_change(repo: String, path: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let full = git::contained_path(Path::new(&repo), &path)?;
        files::reveal_path(&full)
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
async fn list_directory(repo: String, path: String) -> Result<Vec<files::DirEntry>, String> {
    tauri::async_runtime::spawn_blocking(move || files::list_directory(Path::new(&repo), &path))
        .await
        .map_err(|error| error.to_string())?
}

#[tauri::command]
async fn search_directory(repo: String, query: String) -> Result<files::DirSearch, String> {
    tauri::async_runtime::spawn_blocking(move || files::search_directory(Path::new(&repo), &query))
        .await
        .map_err(|error| error.to_string())?
}

#[tauri::command]
async fn open_change(
    app: tauri::AppHandle,
    repo: String,
    path: String,
    mode: String,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let full = git::contained_path(Path::new(&repo), &path)?;
        match mode.as_str() {
            "default" => files::open_with_default(&full),
            "editor" => crate::editor::open_file_in_editor(&full, "default", None),
            other if crate::editor::is_agent(other) => {
                crate::editor::open_in_editor(Path::new(&repo), other, None)
            }
            other => {
                let custom = custom_open_in(&app, other)?;
                crate::editor::open_file_in_editor(&full, other, custom.as_deref())
            }
        }
    })
    .await
    .map_err(|error| error.to_string())?
}

/// Shrinks the icon enough to fit a yellow ring, so a dev window is obvious on the taskbar.
#[cfg(debug_assertions)]
fn dev_taskbar_icon(icon: &tauri::image::Image<'_>) -> tauri::image::Image<'static> {
    let width = icon.width() as usize;
    let height = icon.height() as usize;
    let source = icon.rgba();
    let outline = (width.min(height) / 13).max(2);
    if width < 3
        || height < 3
        || outline * 2 >= width
        || outline * 2 >= height
        || source.len() < width * height * 4
    {
        return tauri::image::Image::new_owned(source.to_vec(), icon.width(), icon.height());
    }

    let inner_w = width - outline * 2;
    let inner_h = height - outline * 2;
    let mut scaled = vec![0u8; width * height * 4];
    for y in 0..inner_h {
        for x in 0..inner_w {
            let sx = (x as f32 + 0.5) * width as f32 / inner_w as f32 - 0.5;
            let sy = (y as f32 + 0.5) * height as f32 / inner_h as f32 - 0.5;
            let pixel = sample_rgba(source, width, height, sx, sy);
            let dest = ((y + outline) * width + (x + outline)) * 4;
            scaled[dest..dest + 4].copy_from_slice(&pixel);
        }
    }

    let mut distance = vec![u16::MAX / 2; width * height];
    for index in 0..width * height {
        if scaled[index * 4 + 3] > 16 {
            distance[index] = 0;
        }
    }
    chamfer(&mut distance, width, height);

    let mut rgba = vec![0u8; width * height * 4];
    let yellow = [255.0_f32, 204.0, 0.0];
    for index in 0..width * height {
        let dist = distance[index] as f32 / 3.0;
        let ring = (outline as f32 + 0.75 - dist).clamp(0.0, 1.0);
        let base = index * 4;
        let src_a = scaled[base + 3] as f32 / 255.0;
        let out_a = src_a + ring * (1.0 - src_a);
        if out_a <= 0.0 {
            continue;
        }
        for channel in 0..3 {
            let mixed =
                scaled[base + channel] as f32 * src_a + yellow[channel] * ring * (1.0 - src_a);
            rgba[base + channel] = (mixed / out_a).round().clamp(0.0, 255.0) as u8;
        }
        rgba[base + 3] = (out_a * 255.0).round().clamp(0.0, 255.0) as u8;
    }

    tauri::image::Image::new_owned(rgba, icon.width(), icon.height())
}

#[cfg(debug_assertions)]
fn sample_rgba(source: &[u8], width: usize, height: usize, x: f32, y: f32) -> [u8; 4] {
    let x = x.clamp(0.0, (width - 1) as f32);
    let y = y.clamp(0.0, (height - 1) as f32);
    let x0 = x.floor() as usize;
    let y0 = y.floor() as usize;
    let x1 = (x0 + 1).min(width - 1);
    let y1 = (y0 + 1).min(height - 1);
    let tx = x - x0 as f32;
    let ty = y - y0 as f32;
    let mut pixel = [0.0_f32; 4];
    for (weight_x, sx) in [(1.0 - tx, x0), (tx, x1)] {
        for (weight_y, sy) in [(1.0 - ty, y0), (ty, y1)] {
            let index = (sy * width + sx) * 4;
            let weight = weight_x * weight_y;
            for channel in 0..4 {
                pixel[channel] += source[index + channel] as f32 * weight;
            }
        }
    }
    pixel.map(|channel| channel.round().clamp(0.0, 255.0) as u8)
}

/// Chamfer distance (orthogonal 3, diagonal 4) so the ring follows the icon shape.
#[cfg(debug_assertions)]
fn chamfer(distance: &mut [u16], width: usize, height: usize) {
    for y in 0..height {
        for x in 0..width {
            let index = y * width + x;
            let mut best = distance[index];
            if x > 0 {
                best = best.min(distance[index - 1].saturating_add(3));
            }
            if y > 0 {
                best = best.min(distance[index - width].saturating_add(3));
                if x > 0 {
                    best = best.min(distance[index - width - 1].saturating_add(4));
                }
                if x + 1 < width {
                    best = best.min(distance[index - width + 1].saturating_add(4));
                }
            }
            distance[index] = best;
        }
    }
    for y in (0..height).rev() {
        for x in (0..width).rev() {
            let index = y * width + x;
            let mut best = distance[index];
            if x + 1 < width {
                best = best.min(distance[index + 1].saturating_add(3));
            }
            if y + 1 < height {
                let below = index + width;
                best = best.min(distance[below].saturating_add(3));
                if x + 1 < width {
                    best = best.min(distance[below + 1].saturating_add(4));
                }
                if x > 0 {
                    best = best.min(distance[below - 1].saturating_add(4));
                }
            }
            distance[index] = best;
        }
    }
}

/// Windows debug builds otherwise share the installed app's bundle id.
/// The `.dev` id is only the instance lock. Settings stay in the release
/// folders, and the webview uses its own profile so both processes can run.
#[cfg(all(windows, debug_assertions))]
fn separate_dev_instance(context: &mut tauri::Context<tauri::Wry>) {
    use tauri::utils::config::{AppDirectoriesOverride, AppDirectoryOverrides};
    const RELEASE_ID: &str = "com.ce.git";
    let config = context.config_mut();
    config.identifier = format!("{RELEASE_ID}.dev");
    for window in &mut config.app.windows {
        window.data_directory = Some(std::path::PathBuf::from("webview-dev"));
        window.title = format!("{} (dev)", window.title);
    }
    let roaming = std::env::var_os("APPDATA").map(std::path::PathBuf::from);
    let local = std::env::var_os("LOCALAPPDATA").map(std::path::PathBuf::from);
    let (Some(roaming), Some(local)) = (roaming, local) else {
        return;
    };
    config.app.app_directories_override =
        Some(AppDirectoriesOverride::Directories(AppDirectoryOverrides {
            config: Some(roaming.join(RELEASE_ID)),
            data: Some(roaming.join(RELEASE_ID)),
            local_data: Some(local.join(RELEASE_ID)),
            cache: None,
            log: None,
        }));
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    if git::auth::run_helper() {
        return;
    }
    #[cfg_attr(not(all(windows, debug_assertions)), allow(unused_mut))]
    let mut context = tauri::generate_context!();
    #[cfg(all(windows, debug_assertions))]
    separate_dev_instance(&mut context);
    #[cfg(debug_assertions)]
    if std::env::var("CE_GIT_DEV_HIDDEN").as_deref() == Ok("1") {
        for window in &mut context.config_mut().app.windows {
            window.visible = false;
            window.focus = false;
        }
    }

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_store::Builder::default().build())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .setup(|app| {
            git::auth::load_method(app.handle())?;
            let icon = tauri::image::Image::from_bytes(include_bytes!("../icons/icon.png"))?;
            #[cfg(debug_assertions)]
            let icon = dev_taskbar_icon(&icon);
            if let Some(window) = app.get_webview_window("main") {
                window.set_icon(icon)?;
                // Windows debug builds already suffix the configured title in
                // `separate_dev_instance`. Other debug builds still need a label.
                #[cfg(all(debug_assertions, not(windows)))]
                window.set_title("ce-git (DEV MODE)")?;
            }
            #[cfg(debug_assertions)]
            {
                let feedback = Arc::new(dev_feedback::DevFeedback::enabled());
                if let Err(error) = dev_feedback::start(Arc::clone(&feedback)) {
                    eprintln!("ce-git dev feedback bridge did not start: {error}");
                }
                app.manage(feedback);
            }
            #[cfg(not(debug_assertions))]
            {
                app.manage(Arc::new(dev_feedback::DevFeedback::disabled()));
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            drag_folders,
            git_available,
            git_settings,
            save_git_settings,
            git::auth::set_github_method,
            git::auth::github_token_saved,
            git::auth::save_github_token,
            git::auth::delete_github_token,
            git::auth::check_github_auth,
            app_settings,
            save_app_settings,
            app_release,
            app_executable,
            preview_app_settings,
            theme_css,
            patch_app_settings,
            openai_configured,
            ai_settings,
            save_ai_settings,
            list_openai_models,
            discover_repos,
            repo_statuses,
            repo_diff,
            review_push,
            file_diff,
            search_change_text,
            repo_graph,
            commit_diff,
            list_branches,
            branch_preview,
            branch_file_diff,
            checkout_branch,
            create_branch,
            delete_branch,
            remove_worktree,
            search_repos,
            generate_commit_message,
            review_security_changes,
            batch_pull,
            batch_push,
            batch_commit,
            publish_repo,
            publish_gist,
            list_launch_programs,
            launch_program_icon,
            open_in_editor,
            open_merge_in_editor,
            finish_merge,
            abort_merge,
            open_in_terminal,
            security_terminal_open,
            security_terminal_write,
            security_terminal_resize,
            security_terminal_close,
            security_catalog,
            security_plan,
            security_script_text,
            open_security_script,
            reveal_in_explorer,
            init_repo,
            clone_repo,
            list_github_repos,
            list_github_gists,
            list_pull_requests,
            pull_request_detail,
            pull_request_counts,
            action_runs,
            create_pull_request,
            merge_pull_request,
            review_pull_request,
            comment_pull_request,
            update_pull_request,
            set_pull_request_draft,
            checkout_pull_request,
            generate_pull_request_description,
            open_github_url,
            delete_path,
            list_stashes,
            stash_paths,
            show_stash,
            apply_stash,
            drop_stash,
            stash_files,
            stash_file_sides,
            keep_stash_file,
            discard_change,
            discard_changes,
            restore_commit,
            restore_all_stashes,
            drop_all_stashes,
            last_commit,
            go_back_preview,
            go_to_commit,
            match_remote,
            uncommit_last,
            amend_commit,
            branch_from_commit,
            cherry_pick,
            last_undo,
            undo_last_action,
            ignore_change,
            reveal_change,
            open_change,
            list_directory,
            search_directory,
            dev_feedback_probe,
            dev_feedback_push
        ])
        .build(context)
        .expect("error while building tauri application")
        .run(|_app, event| {
            if let tauri::RunEvent::Exit = event {
                #[cfg(debug_assertions)]
                dev_feedback::clear_port_file();
            }
        });
}

#[cfg(all(test, debug_assertions))]
mod dev_icon_tests {
    use super::dev_taskbar_icon;

    #[test]
    fn dev_icon_keeps_the_folder_and_adds_a_yellow_ring() {
        let icon = tauri::image::Image::from_bytes(include_bytes!("../icons/icon.png")).unwrap();
        let outlined = dev_taskbar_icon(&icon);
        let width = outlined.width() as usize;
        let height = outlined.height() as usize;
        let rgba = outlined.rgba();
        let center = ((height / 2) * width + width / 2) * 4;
        assert!(
            rgba[center] > 180 && rgba[center + 1] < 80,
            "center should stay red"
        );

        let mut yellow = 0;
        for pixel in rgba.chunks_exact(4) {
            if pixel[0] > 220 && pixel[1] > 160 && pixel[1] < 230 && pixel[2] < 40 && pixel[3] > 200
            {
                yellow += 1;
            }
        }
        assert!(yellow > 1000, "yellow ring pixels: {yellow}");
    }
}
