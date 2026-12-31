# eGitUI — Electron + libgit2 Demo

A clean, minimal Git client built with Electron, React, TypeScript, TailwindCSS, Zustand, and RSuite. **Every Git operation is performed by the main process via a C++ Native Addon (`node-addon-api` + CMake.js + libgit2)** — no external `git` CLI is used.

[Chinese documentation](README-cn.md)

- GitHub: https://github.com/kaelshawn/eGitUI
- Gitee (China mirror): https://gitee.com/carlininus/e-git-ui

## Features

- Clone remote repositories (HTTPS / SSH / local path, with authentication, detailed logs, and optional recursive submodule cloning; the log panel is expanded by default, auto-scrolls, and can be collapsed)
  - **Resumable clone**: downloads branches in batches with automatic retries. On failure, downloaded objects are preserved; click **Continue download (resume)** to pick up from the checkpoint
  - **Chunked download for large repositories**: optionally fetches history in depth slices and persists progress, suitable for multi-GB repositories; interrupted downloads resume from the last chunk
- Open a local repository or initialize a new one (normal / bare)
- Working tree status, stage / unstage / discard changes
- Commit (uses `git config` automatically, with custom author support)
- Push and Fetch / Pull (fast-forward and automatic merge); libgit2 does not call the system `git credential helper`, so HTTPS pushes require a username and Personal Access Token (PAT). On authentication failure, a **Remote Authentication** dialog opens with the full error details; credentials are kept in memory for the current session only. If GitHub returns HTTP 401 for Git operations with a fine-grained PAT (`github_pat_...`) even though the REST API accepts it, use a classic PAT with the `repo` scope or an SSH key instead. Pushing changes that include `.github/workflows/` also requires the `workflow` scope on a classic PAT. When the remote rejects a push, the exact `Push rejected` reason returned by the Git server is displayed instead of falsely reporting success. The Windows vcpkg build of libgit2 does not enable SSH, so only HTTPS remotes are currently supported
- File diffs (working tree / index / commit, rendered line-by-line by hunk)
- Branch management (local and remote branch list, create, checkout, delete, add remote)
- Branch checkout & merge workflow:
  - Analyzes working tree changes before checkout; a dialog lists modified files and asks whether to stash them (stash and switch / keep changes / discard changes)
  - Merge analysis (fast-forward / normal / up-to-date) with file-level diff summary
  - Conflict resolution: take current branch / incoming branch, edit manually, or launch an external merge tool (Beyond Compare, P4Merge, WinMerge, KDiff3, VS Code, or custom); continue or abort merge
  - Stash management (Save / Apply / Pop / Drop)
- Commit history topology graph: cross-branch commit DAG, colored fork/merge lines, branch tags (merged / unmerged), merge commit markers, "All branches / Current branch only" toggle, and click-to-view commit diff. The current branch is highlighted by default while others are dimmed; right-click any branch to **Highlight branch**, which dims the current branch. The top branch-tag strip filters noise refs (`refs/agents/`, `refs/notes/`, `refs/replace/`, `refs/stash`), defaults to a single horizontally scrollable row (~42px), and supports expand/collapse or hiding completely to free space for the history list
- Context menu actions:
  - Branch name (sidebar branch tree, graph branch tags): rename branch, push branch, highlight / unhighlight
  - Commit (graph commit row): create branch from commit, Cherry Pick, reset to commit (Soft / Mixed / Hard)
- Recent repositories list
- Global **Git Settings** in the top bar:
  - Network proxy: auto-detect / custom HTTP, HTTPS, SOCKS5 proxy (with optional credentials) / force direct connection; applies to Clone, Fetch, Pull, Push, and submodule fetches, with proxy passwords masked in logs
  - External merge tool: Beyond Compare, P4Merge, WinMerge, KDiff3, VS Code, or custom, with auto-detection and argument templates
- Language switcher: top-bar selector for **Chinese / English / Spanish**, covering Home, repository toolbar, Changes, Diff, History, Branches, Checkout, Clone, Settings, context menus, and notifications; takes effect immediately and persists to `localStorage` (`egitui.locale`)
- Theme switcher: top-bar **Light / Dark** toggle built on CSS variables + Tailwind token overrides + RSuite `CustomProvider`; takes effect immediately and persists to `localStorage` (`egitui.theme`), defaulting to dark
- Frameless window: hides Electron's native title bar (`frame: false`) and draws custom minimize / maximize (restore) / close buttons on the right of the top bar; double-clicking blank space in the top bar toggles maximize. Click blank areas anywhere in the UI to drag the window; buttons, inputs, list rows, modals, and other interactive elements are excluded from the drag region

## Screenshots

### Home — Dark theme
![eGitUI home in dark theme](screenshots/demo-home-dark.png)

### Home — Light theme
![eGitUI home in light theme](screenshots/demo-home-light.png)

### Repository — Changes
![eGitUI repository changes view](screenshots/demo-repo-changes.png)

### Repository — History topology
![eGitUI commit history topology graph](screenshots/demo-repo-history.png)

## Architecture

```
Renderer (React + Zustand + RSuite + Tailwind)
   │  window.api.git(method, args)
   ▼
Preload (contextBridge)
   │  ipcRenderer.invoke('git:invoke')
   ▼
Main Process (src/main/index.ts + git-bridge.ts)
   │  require('git-helper.node')
   ▼
C++ Addon (src/addons/GitAddonAPI.cpp + GitAddonCore.cpp)
   │  libgit2 1.9.4
   ▼
.git repository
```

Asynchronous network operations (clone / fetch / pull / push) run on the libuv thread pool via `Napi::AsyncWorker` and report progress back to the UI through `Napi::ThreadSafeFunction`. The main process guards async operations with a stall timeout (reset on every progress event) and a maximum duration (60s stall / 30 min cap for fetch/pull/push; 180s stall / 6 hour cap for clone by default), so a hung connection cannot leave the UI stuck on "in progress"; thresholds can be tuned with `EGITUI_NETWORK_STALL_MS`, `EGITUI_NETWORK_MAX_MS`, `EGITUI_CLONE_STALL_MS`, and `EGITUI_CLONE_MAX_MS`.

> On Chinese Windows, terminals default to the GBK code page and display UTF-8 logs as garbled text. `npm run dev` / `npm run start` automatically run `chcp 65001`; if running directly in PowerShell, use `[Console]::OutputEncoding = [Text.Encoding]::UTF8`. The `main.log` file written by `electron-log` is always UTF-8.

## Build & Run

```bash
npm install
npm run build:addons   # Build git-helper.node with CMake.js + vcpkg
npm run dev            # Start development mode
npm run build          # TypeScript check + bundle renderer/main processes
npm run build:win      # Produce Windows installer
```

> Native addon artifacts live in `addons/bin/Release/` (development) and `resources/addons/` (packaged), including `git-helper.node`, `git2.dll`, `pcre.dll`, and `z.dll`.
