<img src="apps/desktop/assets/kumpanya-app-icon.svg" alt="Kumpanya" width="96" />

# Kumpanya

A calm, open-source, cross-platform desktop orchestrator for local AI coding agents (BYOS: Bring Your Own Subscription).

`Kumpanya` sits one layer above your existing CLI coding agents (`claude`, `codex`, `gemini`, `opencode`, `copilot`). It never sells API tokens or replaces agent loops: every task runs inside an isolated Git worktree using your already-authenticated local CLIs, with a quiet light or dark workbench for streaming runs, reviewing diffs, and running **independent cross-agent verification**.

## Architecture

```text
kumpanya/
├── packages/
│   ├── protocol/    # Pure TypeScript types, Zod RPC schemas, AgentEvent contracts
│   └── daemon/      # Pure Node 24 engine (zero Electron imports)
│                    # - node:sqlite (DatabaseSync) + append-only JSONL run logs
│                    # - External short-root Git worktrees + non-invasive temp-index diffs
│                    # - Safe Windows .exe/.cmd unwrapping (no shell:true, no .ps1)
│                    # - Loopback HTTP JSON-RPC + WebSocket with bearer-token auth
└── apps/
    └── desktop/     # Thin Electron + React + Tailwind v4 shell (electron-vite)
                     # Launches @kumpanya/daemon via utilityProcess.fork()
```

### Core Design Principles
- **Daemon decoupled from Electron:** `packages/daemon` never imports `electron`, runs cleanly under Node 24, and communicates exclusively over authenticated loopback RPC + WebSocket.
- **Zero `node-gyp` on Windows:** The terminal uses the prebuilt `node-pty` binaries (Linux compiles them on install). Persistence uses Node 24's built-in `node:sqlite` (`DatabaseSync`) alongside append-only JSONL event logs (`~/.kumpanya/runs/<runId>.jsonl`).
- **Safe Windows spawning:** Resolves `.exe` binaries and statically unwraps npm/nvm4w `.cmd` shims (`claude.cmd`, `gemini.cmd`, `opencode.cmd`, `copilot.cmd`) directly to native `.exe` or system `node.exe` + `.js` entrypoints, never `shell: true`, never `.ps1`, never `ELECTRON_RUN_AS_NODE`.
- **Non-invasive Git worktree diffs:** Worktrees live under `~/.kumpanya/wt/<repoHash>/<slug>` with `-c core.longpaths=true`. Diffs stage tracked + untracked changes into a temporary `GIT_INDEX_FILE` so the worktree's real `.git/index` is never mutated.
- **Cross-Agent Verification:** Run a second CLI in strict read-only mode (`plan` / `read-only` sandbox) against the worktree's diff, validate post-run integrity via status/diff fingerprinting, inspect findings in a slide-in drawer, jump directly to `file:line`, and send findings back to the author agent.
- **No-Project Chat:** Start standalone conversations with any detected local CLI without opening a Git repository (clean single-column view with no worktree/diff chrome).
- **Local Bots (`~/.kumpanya/bots/<slug>/BOT.md`):** Persistent, persona-driven assistants with custom instructions, default CLI, permission mode, and optional repository binding.
- **Commit Reviewer:** Browse recent commits (`git log`), inspect their diffs, run read-only reviews with any installed CLI, and spawn an isolated fix task straight from any finding.
- **3-Level Permission Modes:** Switch cleanly between `Plan` (read-only), `Auto-edit` (file edits), and `Turbo` (full access including shell commands and tests) directly in the composer and bot editor.
- **Model Selection:** Choose per-task, per-bot, and per-worker models (`Default (CLI)`, provider presets, or any custom model ID) across all 5 CLIs (`--model` / `-m`).
- **Tasks-first sidebar:** Tasks and chats are grouped by status or by project, with the reason shown for anything that needs you. Bots sit in a foldable section above Settings. Finished work can be archived.
- **Attachments:** Attach, drop or paste files and images. Files from outside the worktree are copied, so an agent sees only that file.
- **Built-in browser:** The side panel of each task can open browser tabs. Claude Code, Codex, OpenCode and Copilot can use it over a loopback MCP server, except in `Plan` mode. Its cookies are separate from your own browser, and it can be turned off in Settings.
- **Scheduled bots:** Start a bot on chosen days at a set time while Kumpanya is open, with an option to run missed starts.
- **Built-in terminal:** The side panel also has a shell in the task's folder. It keeps running while the panel is closed and stops when the task is merged, discarded or archived.
- **Adjustable layout:** Hide the usage bar, bots, AI review button, commit reviewer or orchestrator in Settings.
- **GitHub:** Push a task branch and open a pull request through the `gh` CLI. Without `gh`, the pull request page opens in your browser.
- **Search and notifications:** The command palette also searches message text. A desktop notification appears when an agent finishes in the background.
- **Orchestrator Mode:** A 3-phase multi-agent workflow: a read-only Lead Planner splits a goal into disjoint file-ownership subtasks, you review/edit prompts and assign a Provider, Model, and Permission mode to each worker, then launch all workers concurrently in isolated Git worktrees.

## Supported Local CLIs (BYOS)

| CLI | Headless Streaming | Session Resume | Read-Only Verify |
| --- | --- | --- | --- |
| **Claude Code** (`claude`) | `stream-json` (partial deltas) | `--resume <id>` | `--permission-mode plan --restricted` |
| **Codex** (`codex`) | `exec --json` | `exec resume <id>` | `-s read-only --ephemeral` |
| **Gemini CLI** (`gemini`) | `-o stream-json` | `--resume <id>` | `--approval-mode plan` |
| **OpenCode** (`opencode`) | `run --format json` | `--session <id>` | Omits `--auto` |
| **Copilot CLI** (`copilot`) | `--output-format json` | `--resume=<id>` | `--plan` |

## Development

Requirements: **Node 24+**, **pnpm 10+**, **Git 2.38+** (for `git merge-tree --write-tree`), and at least one authenticated local CLI above.

```bash
pnpm install
pnpm build       # Builds @kumpanya/protocol, @kumpanya/daemon, and @kumpanya/desktop
pnpm dev         # Starts Electron desktop app with built daemon
pnpm typecheck   # Typechecks all workspace packages
pnpm test        # Runs Vitest suite (SQLite store, Git worktrees, CLI adapters)
```

## Keyboard Shortcuts

| Shortcut | Action |
| --- | --- |
| `Ctrl/Cmd + K` | Command palette |
| `Ctrl/Cmd + N` | New worktree task |
| `Ctrl/Cmd + 1` / `2` | Switch `Stream` / `Diff` |
| `Ctrl/Cmd + Shift + V` | Quick cross-agent verify |
| `Ctrl/Cmd + B` | Toggle left rail |
| `Ctrl/Cmd + Enter` | Send prompt / follow-up |
| `Alt + Up / Down` | Cycle tasks |
| `Esc` | Close active popover, drawer, or modal |

## License

MIT
