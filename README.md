# ce-git

I built ce-git because I keep dozens of Git repositories in one folder. Some sit side by side. Others live inside another repo. When I sit down to work, I want to see what changed and pull updates across the whole folder without opening each repo in turn.

ce-git is a desktop Git client that shows those repos in the same folder tree you already use. You can review a single diff, pull updates for a group of repos, or draft a separate commit message for each project you changed.

https://github.com/user-attachments/assets/66df062a-c5a1-4f08-8279-45aeaec771b4

## Project goals

- Find repos automatically by scanning folders and their subfolders.
- Make it easy to spot changes across many repos at a glance.
- Explain Git actions in plain language so you know what will happen before you click.
- Draft commit messages in bulk with AI using your own system prompts.

*The rest of this README was generated with AI.*

## Open a workspace

Choose **Open folder** and pick the directory that holds your projects. Use **Add folder** to bring another directory into the same workspace. ce-git periodically rescans the folders and refreshes each repo’s status. Choose **Refresh repositories** to check immediately.

The tree shows each repo’s current branch, uncommitted changes, and how many commits it’s ahead of or behind the branch it tracks. Select a repo to review changed files and diffs, browse the commit graph, compare branches, or manage stashes.

ce-git skips common dependency and build folders such as `node_modules`, `target`, and `dist`. To hide more folders, open **Ignore settings**. Each line is a case-insensitive regular expression matched against folder names and full paths. For example, `^archive$` hides folders named `archive` and everything inside them.

## Pull and push across repos

Use **Pull All** or **Push All** for the whole workspace. For a smaller group, Ctrl-click (Command-click on macOS) to select individual repos or Shift-click to select a range. Then choose **Pull selected repositories** or **Push selected repositories**. Check **Activity** for progress, skipped repos, and errors.

### Pull

ce-git fetches each repo’s default branch from `origin`. If the local default branch is simply behind, ce-git moves it forward without creating a merge commit. It can do this while you stay on a feature branch.

If the checked-out branch and the remote default branch both have new commits, ce-git merges the incoming commits into **the checked-out branch**. This can include a feature branch. When local edits overlap incoming changes, ce-git temporarily stashes those edits and tries to restore them after the update. If a merge conflicts, you can open your editor to resolve it and finish the merge, or abort it.

### Push

ce-git pushes commits from the current branch to GitHub, including GitHub gists. If the branch has no upstream, ce-git sets one with `git push -u origin HEAD`. It skips local-only repos, repos with a non-GitHub `origin`, and branches with nothing to push.

**Pushing can publish a new repo.** If a repo has commits but no `origin`, ce-git can create a private GitHub repository and push to it when the GitHub CLI is signed in. Check the selection before pushing, even if you’ve never set up a remote.

## Review and commit changes

Select a repo, review its diff, and write a commit message. **A commit includes all changes in that repo.** ce-git runs `git add -A` before committing, so it also stages deletions and new files that Git doesn’t ignore.

### Optional AI commit messages

In **AI settings**, enter an OpenAI API key, choose a model and reasoning level, and customize up to three system prompts. ce-git stores the key in your operating system’s credential manager.

Generating a message sends the repo name and change details to OpenAI. Those details can include diffs and the contents of untracked files. Review what changed before generating a draft.

Choose **AI Commits** and pick a prompt to draft a message for each repo with changes. Select a group first to limit drafts to those repos. Edit any message and uncheck repos you want to leave out. You can save the drafts for later, commit them, or commit and push in one step.

## Git and GitHub setup

ce-git uses the `git` executable on your `PATH` and your existing Git authentication setup. To publish repositories, install the [GitHub CLI](https://github.com/cli/cli#installation) and run `gh auth login` in a terminal.

You can also clone repositories and gists, create pull requests, review their changes, and merge them from ce-git.

## Run from source

Install Git, Node.js, pnpm, Rust, and the [Tauri 2 prerequisites for your platform](https://v2.tauri.app/start/prerequisites/). Run these commands from the project root.

```sh
pnpm install
pnpm tauri dev
```

`pnpm tauri dev` starts the frontend and opens the native desktop window. `pnpm dev` starts only Vite. The app needs the Tauri window to access Git and the filesystem.

### Platform builds

Run each command on its target operating system.

| Platform | Command | Output |
| --- | --- | --- |
| Windows x64 | `pnpm build:exe` | NSIS installer and updater signature |
| macOS on Apple Silicon | `pnpm build:app` | Standalone executable |
| Linux x64 or ARM64 | `pnpm build:linux` | AppImage and updater signature |

The Windows and Linux scripts require the project’s updater signing key.

### Debugging with MCP

The debug build exposes a read-only view of the workspace, visible controls, and console warnings and errors. Configure a trusted local MCP client to launch `node` with the absolute path to [`mcp/dev-server.mjs`](mcp/dev-server.mjs) over stdio. With the desktop app running, call `app_status` to check the connection.

See the [MCP setup guide](mcp/MCP.md#connect) for a configuration example and the available tools.
