# XINHU Digital Hub · v1.1.0

> Local file index, workspaces, memory, bridge, single-thread chat archive, papers, novel mode — with a built-in zero-dependency CLI (`xinhu`). Data stays on your machine.

## What's new in v1.1.0

- **Built-in CLI (`xinhu`)**: works right after unzipping; `xinhu init <dir>` adds a workspace and starts indexing; `status / search / read / recent / index / workspaces / memory / route / recall / thread / papers / novel / doctor / api`; every command supports `--json` for AI agents and scripts; commands auto-start the Hub in the background when needed.
- **Launchers on every OS**: `xinhu.cmd`, `xinhu.ps1` (Windows), `xinhu` (macOS / Linux); `npm i -g .` also exposes `xinhu`.
- **Node.js >= 22.5** (uses the built-in `node:sqlite`; Node 24 LTS recommended).
- **DSH plugin payload sync**: `dsh-xinhu-hub` 1.1.0 refreshes `app/` from its bundled payload on install/upgrade without touching `data/`.
- **Cleaner releases**: the package builder excludes `data/`, `*.bak*`, local `config.json`, logs, pid files and databases, then re-checks each zip and writes `.sha256`.
- Compatible with DSH 0.3.0-rc.2 / 0.4.0-rc.2 (tested on 0.4.0-rc.2).

## Memory benchmark (self-test)

Self-test on the **sealed split** of the [Chinese Companion Memory Benchmark 2.2](https://github.com/Ornn8/chat-memory-benchmark) (short-chat 1107 questions, long-chat 1077 questions, natural-use 536 probes; two synthetic personas, ~7000 / ~5400 turns; score and cost ranked together):

| Board | A (95% CI) | C (CNY) | Cost adj. | S |
|---|---|---:|---:|---:|
| Short chat (M01) | 37.12 (32.88–41.09) | 1.858 | −2.19 | 34.93 |
| Long chat (M02) | 40.86 (36.60–45.11) | 7.855 | −2.17 | 38.69 |
| Natural-use memory | 49.79 (43.95–55.25) | 4.345 | +4.21 | 54.00 |
| **Overall** | weighted A 44.39 | | | **45.4** |

- **Overall S 45.4 — 7th of 15** among the 14 sealed-split contest systems plus this self-test (above dsh-memory-keeper 44.4; below reference lines Qwen base 48.7 and BM25+recent-6 46.9).
- Natural-use board: recall rate 31.9%, restraint 93.5%, fabrication 1.9% (floor 5% / 70%, passed); no leaks, no tail contamination.
- Reference: 545 / 714 (76.3%) on the 1.0 six-persona set, roughly 14th of 33 on the same paper.
- **Not an official score.** The 2.2 contest ended in Dec 2026 and the sealed questions were published afterwards. Our self-test used a locally built metering gateway wired directly to `deepseek-flash` (temperature 0, thinking disabled, same judge prompt as the official harness), official C_ref values and scoring formula. The tested memory system is a standalone adapter built along the same shared-memory ideas (BM25 recall + last 6 turns + correction synonyms + memory prompt; zero model calls) — **not the plugin wired into the official gateway**. Details: [docs/benchmark-2.2.md](docs/benchmark-2.2.md).

**v2.2 adapter (not rerun on sealed yet):** see [benchmark/README.md](benchmark/README.md). Fixes the `NAT22-` natural-board prompt bug (86% of sealed natural probes), adds recency weighting, larger top-k/aggregate retrieval and prompt refinements. Offline dev evidence hit 70.2% / 46.7% (first version 65.6% / 39.3%); projected overall 48–50 by dev deltas — a prediction, not a measured score. The sealed self-test remains **45.4 (7th / 15)** until rerun.

## Open source

- Repo: https://github.com/499596849-jpg/arcdream-hub (MIT; `app/` hub, `xinhu` CLI, `plugin/dsh-xinhu-hub` plugin source, `plugins/` bridge and town plugins)
- Releases: `XINHU-Hub-1.1.0.zip` (standalone, CLI + offline PDF/DOCX extractors) and `dsh-xinhu-hub-1.1.0.zip` (DSH plugin, 18 tools)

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