# dsh-xinhu-hub · XINHU Digital Hub (DSH plugin) v1.0.6

> [中文](README.md) | English

One DSH plugin that installs the **XINHU Digital Hub** on your machine, starts it automatically and exposes 18 tools to the conversation.

## What you get

- **Settings → Digital Hub / 数字中枢**: one package ships the host plugin and `client.js` (composer「中枢模式」, sidebar「记忆」, assistant quick actions, settings page). No separate UI package is needed.
- **Auto-index**: on install / when the workspace list is empty, default workspaces are seeded and the first index runs; an incremental sync runs in the background (default every 300 s, `XINHU_HUB_AUTO_INDEX_SEC`).
- **Automatic recovery**: stale `hub.pid` files from crashed processes are ignored and the Hub is started again.
- **Fast cross-workspace bridge**: `files(path)` index + range queries keep `/api/bridge/status` around 0.6 s and `/api/memory` around 5 ms.
- **DSH 0.2.x / 0.3.x** compatible (verified on DSH 0.3.0-rc.2, DeepSeek V4.1 1214). Bilingual settings UI follows the DSH language.

## Tools

`xinhu_hub_status`, `xinhu_hub_open`, `xinhu_hub_update`, `xinhu_thread_context`, `xinhu_thread_search`, `xinhu_thread_append`, `xinhu_files_search`, `xinhu_file_read`, `xinhu_papers_search`, `xinhu_novel_context`, `xinhu_novel_search`, `xinhu_bridge_route`, `xinhu_bridge_search`, `xinhu_bridge_recall`, `xinhu_bridge_import`, `xinhu_bridge_remember`, `xinhu_bridge_read`, `xinhu_bridge_open`.

## Works with

- **General Chat plugin** `dsh-arc-fishperson` 2.2.1+ (same shared memory, persona card and Hub 4787).
- **Arc Bridge** `dsh-arc-bridge` 0.2.0+ (reads `hub-v0922.sqlite` and `/api/status`, `/api/search`, `/api/memory`).
- **Arc Hub (legacy compat)** `dsh-arc-hub` 0.2.0+ (redirects `arc_hub_*` to the new Hub).
- Persona plugin `dsh-douyin-browser-local` 1.5.2+ on DSH 0.3 (provides the Douyin settings entry).

## Install

Download `dsh-xinhu-hub-1.0.6.zip`, install it in DSH plugin manager, restart DSH once. Settings should show **Digital Hub / 数字中枢**, **Arc Bridge / 互通桥**, **Arc Chat / 通用聊天插件**, **Arc Hub / 弧梦中枢** and **Douyin / 刷抖音**.

## Boundaries

Local only: data stays in `%DSH_HOME%/xinhu-hub/data`; no telemetry, no cloud upload; does not read personal chats unless you explicitly index those folders.
