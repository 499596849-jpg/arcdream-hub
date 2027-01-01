# XINHU Digital Hub · v1.1.0

> Local file index, workspaces, memory, bridge, single-thread chat archive, papers, novel mode — with a built-in zero-dependency CLI (`xinhu`). Data stays on your machine.

## What's new in v1.1.0

- **Built-in CLI (`xinhu`)**: works right after unzipping; `xinhu init <dir>` adds a workspace and starts indexing; `status / search / read / recent / index / workspaces / memory / route / recall / thread / papers / novel / doctor / api`; every command supports `--json` for AI agents and scripts; commands auto-start the Hub in the background when needed.
- **Launchers on every OS**: `xinhu.cmd`, `xinhu.ps1` (Windows), `xinhu` (macOS / Linux); `npm i -g .` also exposes `xinhu`.
- **Node.js >= 22.5** (uses the built-in `node:sqlite`; Node 24 LTS recommended).
- **DSH plugin payload sync**: `dsh-xinhu-hub` 1.1.0 refreshes `app/` from its bundled payload on install/upgrade without touching `data/`.
- **Cleaner releases**: the package builder excludes `data/`, `*.bak*`, local `config.json`, logs, pid files and databases, then re-checks each zip and writes `.sha256`.
- Compatible with DSH 0.3.0-rc.2 / 0.4.0-rc.2 (tested on 0.4.0-rc.2).

## CLI quick start

```bash
xinhu init D:\my-project     # first run: add a workspace and start indexing (defaults to cwd)
xinhu status                 # version, index, workspaces, memory
xinhu search report --json   # full-text search, one JSON object on stdout
xinhu read "D:\my-project\docs\plan.md" --max-chars 3000
xinhu recent                 # recently indexed files
xinhu doctor                 # self-check
```

Windows: `xinhu.cmd` or `xinhu.ps1`. macOS / Linux: `./xinhu`. Or run `node app/cli.mjs ...` directly. Use `--no-start` to forbid auto-start, `--port` / `XINHU_HUB_PORT` for the port, `--url` / `XINHU_HUB_URL` for the base URL. Full help: `xinhu --help`.

## DSH plugin

`dsh-xinhu-hub-1.1.0.zip` installs the Hub (`%USERPROFILE%\.dsh\xinhu-hub`), starts it on `http://127.0.0.1:4787`, adds the settings page **Digital Hub / 数字中枢** and 18 tools:
`xinhu_hub_status`, `xinhu_hub_open`, `xinhu_hub_update`, `xinhu_thread_context`, `xinhu_thread_search`, `xinhu_thread_append`, `xinhu_files_search`, `xinhu_file_read`, `xinhu_papers_search`, `xinhu_novel_context`, `xinhu_novel_search`, `xinhu_bridge_route`, `xinhu_bridge_search`, `xinhu_bridge_recall`, `xinhu_bridge_import`, `xinhu_bridge_remember`, `xinhu_bridge_read`, `xinhu_bridge_open`.

- Settings → 数字中枢 / Digital Hub, bilingual UI.
- Auto-index and automatic GitHub Release updates (SHA256 digest required, rollback on failure).
- Install: download `dsh-xinhu-hub-1.1.0.zip`, install it in DSH plugin manager, restart DSH once.
- The plugin's hub directory also ships the CLI: `node %USERPROFILE%\.dsh\xinhu-hub\app\cli.mjs --help`.

## Standalone

Download `XINHU-Hub-1.1.0.zip`, unzip, run `xinhu.cmd` (or `xinhu` on macOS/Linux) or `启动数字中枢.cmd`. No `npm install` needed: `node_modules` is bundled. Data lives in `data/` next to `app/`.

## Privacy

Local only: no telemetry, no cloud upload; doesn't read personal chats unless you explicitly index those folders. The package excludes all runtime data, local configuration and machine-specific paths.