#!/usr/bin/env node
/**
 * XINHU Digital Hub · built-in CLI (v1.1.0)
 *
 * A zero-dependency, agent-friendly client for the local Hub.
 * - Works right after unzipping: no npm install, no build step.
 * - If the Hub is not running, commands that need it start it in the background.
 * - Add --json to any command to get one machine-readable JSON object on stdout.
 *
 * Usage: xinhu <command> [options]   (or: node app/cli.mjs <command>)
 */
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { spawn, spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const APP_DIR = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(APP_DIR, '..')
const SERVER = path.join(APP_DIR, 'server.mjs')
const DATA_DIR = path.join(ROOT, 'data')
const PID_FILE = path.join(DATA_DIR, 'hub-cli.pid')
const LOG_FILE = path.join(DATA_DIR, 'hub-server.log')
const CLI_VERSION = '1.1.0'
const DEFAULT_PORT = 4787
const DEFAULT_READ_CHARS = 6000
const MAX_READ_CHARS = 200000
const DEFAULT_LIMIT = 12

/* ---------------- args & output ---------------- */

const VALUE_FLAGS = new Set([
  'port', 'url', 'limit', 'max-chars', 'title', 'kind', 'type', 'sort', 'date',
  'project', 'workspace', 'role', 'body', 'data', 'id', 'name',
])
const BOOL_FLAGS = new Set(['json', 'help', 'version', 'no-start', 'full', 'wait', 'qq', 'all'])

function camel(key) {
  return key.replace(/-([a-z])/g, (_, c) => c.toUpperCase())
}

function parseArgs(argv) {
  const opts = { _: [] }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--') { opts._.push(...argv.slice(i + 1)); break }
    if (a === '-h' || a === '--help') { opts.help = true; continue }
    if (a === '-v' || a === '--version') { opts.version = true; continue }
    if (a === '-j' || a === '--json') { opts.json = true; continue }
    if (a === '-p') {
      if (argv[i + 1] === undefined) throw new CliError('参数 -p 缺少端口号')
      opts.port = argv[++i]; continue
    }
    if (a.startsWith('--')) {
      const eq = a.indexOf('=')
      const key = eq > 0 ? a.slice(2, eq) : a.slice(2)
      const inline = eq > 0 ? a.slice(eq + 1) : undefined
      if (BOOL_FLAGS.has(key)) {
        opts[camel(key)] = inline === undefined ? true : !['false', '0', 'no', 'off'].includes(inline.toLowerCase())
        continue
      }
      if (VALUE_FLAGS.has(key)) {
        const value = inline !== undefined ? inline : argv[++i]
        if (value === undefined) throw new CliError(`参数 --${key} 缺少值`)
        opts[camel(key)] = value
        continue
      }
      throw new CliError(`未知选项：${a}（xinhu --help 查看用法）`)
    }
    opts._.push(a)
  }
  return opts
}

class CliError extends Error {
  constructor(message, code = 'ERROR', payload = null) {
    super(message)
    this.code = code
    this.payload = payload
  }
}

const out = (line = '') => process.stdout.write(line + '\n')
const printJson = (value) => process.stdout.write(JSON.stringify(value, null, 2) + '\n')

function fmtBytes(n) {
  const value = Number(n) || 0
  if (value < 1024) return value + ' B'
  const units = ['KB', 'MB', 'GB', 'TB']
  let v = value / 1024
  let i = 0
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i++ }
  return (v >= 100 ? v.toFixed(0) : v.toFixed(1)) + ' ' + units[i]
}

function fmtTime(ms) {
  const n = Number(ms) || 0
  if (!n) return ''
  const d = new Date(n)
  if (Number.isNaN(d.getTime())) return ''
  return d.toLocaleString('zh-CN', { hour12: false })
}

function oneLine(text, max = 200) {
  let s = String(text ?? '').replace(/\s+/g, ' ').trim()
  if (s.length > max) s = s.slice(0, max) + '…'
  return s
}

function stamp(ms) {
  const t = fmtTime(ms)
  return t ? '  (' + t + ')' : ''
}

/* ---------------- hub url & http ---------------- */

let BASE = ''
function resolveBase(opts) {
  const envPort = process.env.XINHU_HUB_PORT
  const port = Number(opts.port || envPort || DEFAULT_PORT)
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new CliError('端口不合法：' + (opts.port || envPort))
  const raw = String(opts.url || process.env.XINHU_HUB_URL || `http://127.0.0.1:${port}`).replace(/\/+$/, '')
  let u
  try { u = new URL(raw) } catch { throw new CliError('Hub 地址不合法：' + raw) }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new CliError('Hub 地址必须是 http(s)：' + raw)
  return raw
}

async function api(pathname, { method = 'GET', body, timeoutMs = 30000, base = BASE } = {}) {
  let res
  try {
    res = await fetch(base + pathname, {
      method,
      headers: {
        accept: 'application/json',
        'user-agent': 'xinhu-cli/' + CLI_VERSION,
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(timeoutMs),
    })
  } catch (error) {
    const code = error?.cause?.code || error?.code || ''
    throw new CliError(`连不上数字中枢（${base}）${code ? '：' + code : ''}。先运行 xinhu start 或 xinhu init <目录>；也可以加 --no-start 查看原始错误。`, 'HUB_UNREACHABLE')
  }
  const text = await res.text()
  let data = null
  try { data = text ? JSON.parse(text) : null } catch { data = { ok: false, error: text.slice(0, 400) } }
  if (!res.ok || (data && data.ok === false)) {
    throw new CliError(`接口 ${pathname} 失败：${(data && data.error) || 'HTTP ' + res.status}`, 'API_ERROR', data)
  }
  return data
}

async function probeHub(base = BASE, timeoutMs = 1200) {
  try {
    const res = await fetch(base + '/api/status', { signal: AbortSignal.timeout(timeoutMs), headers: { accept: 'application/json', 'user-agent': 'xinhu-cli/' + CLI_VERSION } })
    if (!res.ok) return null
    const data = await res.json()
    return data && data.ok ? data : null
  } catch { return null }
}

function delay(ms) { return new Promise((r) => setTimeout(r, ms)) }

function pidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false
  try { process.kill(pid, 0); return true } catch (error) { return error.code === 'EPERM' }
}

function processMatchesHub(pid) {
  if (!pidAlive(pid)) return false
  if (process.platform === 'win32') {
    const r = spawnSync('powershell.exe', ['-NoProfile', '-Command', `try { (Get-CimInstance Win32_Process -Filter "ProcessId=${pid}").CommandLine } catch { '' }`], { encoding: 'utf8', windowsHide: true })
    const cmd = String(r.stdout || '').toLowerCase()
    return cmd.includes(SERVER.toLowerCase())
  }
  try {
    const cmd = fs.readFileSync(`/proc/${pid}/cmdline`, 'utf8').split('\0').join(' ')
    return cmd.includes(SERVER) || (cmd.includes('server.mjs') && cmd.includes(path.basename(ROOT)))
  } catch { return false }
}

function readPid() {
  try {
    const pid = Number(String(fs.readFileSync(PID_FILE, 'utf8')).trim())
    return Number.isInteger(pid) && pid > 0 ? pid : 0
  } catch { return 0 }
}

async function ensureHub(opts, { allowStart = true } = {}) {
  let status = await probeHub()
  if (status) return { status, started: false }
  if (opts.noStart || !allowStart) {
    throw new CliError(`数字中枢没有运行（${BASE}）。先运行 xinhu start，或 xinhu init <目录>。`, 'HUB_DOWN')
  }
  if (!fs.existsSync(SERVER)) throw new CliError('找不到 Hub 程序：' + SERVER, 'NO_SERVER')
  const port = Number(new URL(BASE).port || (new URL(BASE).protocol === 'https:' ? 443 : 80))
  let logFd
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true })
    logFd = fs.openSync(LOG_FILE, 'a')
  } catch { logFd = undefined }
  const child = spawn(process.execPath, [SERVER], {
    cwd: ROOT,
    detached: true,
    windowsHide: true,
    stdio: ['ignore', logFd === undefined ? 'ignore' : logFd, logFd === undefined ? 'ignore' : logFd],
    env: { ...process.env, XINHU_HUB_PORT: String(port), XINHU_HUB_NO_BROWSER: '1' },
  })
  child.unref()
  try { if (logFd !== undefined) fs.closeSync(logFd) } catch {}
  if (child.pid) {
    try { fs.mkdirSync(DATA_DIR, { recursive: true }); fs.writeFileSync(PID_FILE, String(child.pid), 'utf8') } catch {}
  }
  const deadline = Date.now() + 30000
  while (Date.now() < deadline) {
    await delay(300)
    status = await probeHub()
    if (status) return { status, started: true, pid: child.pid }
  }
  throw new CliError(`已尝试在后台启动数字中枢（端口 ${port}），但 30 秒内没有响应。查看日志：${LOG_FILE}`, 'HUB_START_FAILED')
}

/* ---------------- global commands ---------------- */

function printHelp() {
  out(`XINHU 数字中枢 · 内置 CLI v${CLI_VERSION}`)
  out('零依赖命令行客户端：Hub 没开时，需要它的命令会自动在后台拉起。')
  out('')
  out('用法: xinhu <命令> [选项]')
  out('')
  out('入门:')
  out('  init [目录...]         首次使用：把目录加入工作区（默认当前目录）并开始索引')
  out('  status                查看版本、索引、工作区、记忆概况')
  out('  doctor                自检（Node 版本、数据目录、Hub 是否在线）')
  out('')
  out('文件:')
  out('  search <关键词>       全文/文件名搜索  [--limit N] [--type code|document|image|media|archive] [--sort relevance|mtime|size]')
  out('  read <路径>           读取文本文件片段（默认 6000 字，可加 --max-chars）')
  out('  recent               最近索引到的文件 [--limit N]')
  out('  index [start [--full]|wait]   索引状态 / 启动索引 / 等待完成')
  out('')
  out('工作区与记忆:')
  out('  workspaces [list|add <目录>|remove <目录>|detect]')
  out('  memory [list|search <词>|add <内容> [--title T] [--kind K]|delete <id>]')
  out('  route <一句指令>      认路：这句话最可能属于哪个工作区')
  out('  recall [关键词]       共用记忆/事实召回（需配置共用记忆库） [--date YYYY-MM-DD] [--qq]')
  out('')
  out('其他:')
  out('  thread [workspaces|context|search <词>|append <内容>]  [--workspace 路径] [--role user|assistant] [--limit N]')
  out('  papers [list|search <词>|import <路径>]')
  out('  novel [list|chapters|search <词>]  [--project 项目ID]')
  out('  api <GET|POST> <路径> [--body JSON]   直接调用 Hub 接口（高级用法）')
  out('  start | stop          后台启动 / 停止本目录启动的 Hub')
  out('  version               显示 CLI 与 Hub 版本')
  out('')
  out('全局选项:')
  out('  --json                输出单个 JSON 对象（给脚本 / AI 助手用）')
  out('  --port <n>            指定端口（默认 4787，也可用环境变量 XINHU_HUB_PORT）')
  out('  --url <地址>          指定 Hub 地址（默认 http://127.0.0.1:<port>，也可用 XINHU_HUB_URL）')
  out('  --no-start            不自动启动 Hub，未运行时直接报错')
  out('  -h, --help            显示本帮助      -v, --version  显示版本')
  out('')
  out(`数据目录: ${DATA_DIR}`)
  out(`程序目录: ${APP_DIR}`)
  out('')
  out('给 AI 助手：每条命令加 --json 拿结构化结果；先 status，再 search/read；不要一次读取整份长文。')
  out('示例:')
  out('  xinhu init D:\\my-project')
  out('  xinhu search 周报 --json')
  out('  xinhu read "D:\\my-project\\docs\\plan.md" --max-chars 3000')
}

async function cmdVersion(opts) {
  const hub = await probeHub()
  if (opts.json) return printJson({ ok: true, cli: CLI_VERSION, hub: hub ? hub.version : null, url: BASE, dataDir: DATA_DIR })
  out(`XINHU 数字中枢 CLI v${CLI_VERSION}`)
  out(`Hub: ${hub ? 'v' + hub.version + ' 在线（' + BASE + '）' : '未运行（' + BASE + '）'}`)
}

async function cmdStatus(opts) {
  const { status } = await ensureHub(opts)
  if (opts.json) return printJson({ ok: true, url: BASE, dataDir: status.dataDir || DATA_DIR, ...status })
  out(`${status.app || 'XINHU 数字中枢'} v${status.version}  ·  ${BASE}`)
  const ix = status.indexing || {}
  out(`索引: ${status.files ?? 0} 个文件 / ${fmtBytes(status.bytes)}${status.workspaces != null ? ' · ' + status.workspaces + ' 个工作区' : ''}${status.memories != null ? ' · ' + status.memories + ' 条记忆' : ''}`)
  out(`状态: ${ix.running ? (ix.phase || '索引中') + '（已扫描 ' + (ix.scanned ?? 0) + '）' : '空闲'}${status.autoIndex?.enabled ? ' · 自动增量 ' + (status.autoIndex.intervalSec ?? 300) + 's' : ''}${status.lastIndexedAt ? ' · 最近索引 ' + fmtTime(status.lastIndexedAt) : ''}`)
  if (ix.error) out('索引错误: ' + ix.error)
  const roots = Array.isArray(status.roots) ? status.roots : []
  if (roots.length) {
    out(`工作区（${roots.length}）:`)
    for (const root of roots) out('  ' + root)
  } else {
    out('工作区: 还没有。运行 xinhu init <目录> 添加要索引的目录。')
  }
  if (status.onboarding && !status.onboarding.done && roots.length) out('提示: 运行 xinhu init 完成初始化。')
}

async function cmdStart(opts) {
  const before = await probeHub()
  if (before) {
    if (opts.json) return printJson({ ok: true, url: BASE, version: before.version, alreadyRunning: true })
    out(`数字中枢已在线：${BASE}（v${before.version}）`)
    return
  }
  const { status, started, pid } = await ensureHub(opts)
  if (opts.json) return printJson({ ok: true, url: BASE, version: status.version, alreadyRunning: !started, pid: pid || null })
  out(`数字中枢已启动：${BASE}（v${status.version}${pid ? '，pid ' + pid : ''}）`)
}

async function cmdStop(opts) {
  const pid = readPid()
  if (!pid) {
    const online = await probeHub()
    const reason = online
      ? `Hub 在运行（${BASE}），但不是由本目录的 CLI 启动的（没有 pid 记录），未停止。可在对应的 DSH 插件或原启动窗口里停止它。`
      : '没有找到本 CLI 启动的 Hub（未运行）。'
    if (opts.json) return printJson({ ok: false, stopped: false, reason })
    throw new CliError(reason, 'NOT_OWNED')
  }
  if (!processMatchesHub(pid)) {
    try { fs.rmSync(PID_FILE, { force: true }) } catch {}
    const reason = `pid ${pid} 已不在运行（或进程不匹配），已清理过期 pid 记录。`
    if (opts.json) return printJson({ ok: true, stopped: false, stalePid: pid, reason })
    out(reason)
    return
  }
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' })
  } else {
    try { process.kill(pid, 'SIGTERM') } catch {}
    await delay(700)
    if (pidAlive(pid)) { try { process.kill(pid, 'SIGKILL') } catch {} }
  }
  try { fs.rmSync(PID_FILE, { force: true }) } catch {}
  const alive = pidAlive(pid)
  if (opts.json) return printJson({ ok: !alive, stopped: !alive, pid })
  out(alive ? `未能停止 pid ${pid}，请手动结束该进程。` : `已停止数字中枢（pid ${pid}）。`)
}

async function cmdInit(opts) {
  const dirs = opts._.slice(1)
  const targets = (dirs.length ? dirs : [process.cwd()]).map((d) => path.resolve(String(d)))
  const { status: first } = await ensureHub(opts)
  const results = []
  for (const dir of targets) {
    let stat = null
    try { stat = fs.statSync(dir) } catch {}
    if (!stat || !stat.isDirectory()) throw new CliError('目录不存在或不是目录：' + dir, 'BAD_DIR')
    const r = await api('/api/workspaces', { method: 'POST', body: { path: dir } })
    results.push({ path: dir, added: r.added !== false, roots: r.roots || [] })
  }
  const onboarding = await api('/api/onboarding')
  let done = onboarding
  if (!onboarding.done) {
    done = await api('/api/onboarding', { method: 'POST', body: { done: true, useDefaultRoots: false } })
  }
  await delay(400)
  const after = await api('/api/status', { timeoutMs: 8000 }).catch(() => null)
  if (opts.json) {
    return printJson({
      ok: true, dataDir: DATA_DIR, url: BASE, added: results.map((r) => r.path),
      roots: (after && after.roots) || done.roots || results[results.length - 1].roots,
      onboarding: { done: !!(done.done ?? true) },
      indexing: after ? { running: !!after.indexing?.running, phase: after.indexing?.phase || 'idle' } : null,
    })
  }
  out(`已加入工作区（${results.length}）:`)
  for (const r of results) out(`  ${r.added ? '+' : '='} ${r.path}`)
  const roots = (after && after.roots) || []
  out(`当前工作区根（${roots.length}）:`)
  for (const root of roots) out('  ' + root)
  if (after && after.indexing?.running) out('索引已开始，进度可用 xinhu index 查看。')
  else out('索引已触发。用 xinhu index 查看状态；完成后可 xinhu search <关键词>。')
}

/* ---------------- file commands ---------------- */

async function cmdSearch(opts) {
  await ensureHub(opts)
  const q = opts._.slice(1).join(' ').trim()
  if (!q) throw new CliError('缺少搜索词。用法：xinhu search <关键词>')
  const limit = Math.min(100, Math.max(1, Number(opts.limit) || DEFAULT_LIMIT))
  const params = new URLSearchParams({ q, limit: String(limit) })
  if (opts.type) params.set('type', opts.type)
  if (opts.sort) params.set('sort', opts.sort)
  const data = await api('/api/search?' + params.toString(), { timeoutMs: 30000 })
  if (opts.json) return printJson(data)
  const rows = Array.isArray(data.rows) ? data.rows : []
  out(`搜索「${q}」：${data.total ?? rows.length} 条${data.mode ? '（' + data.mode + '）' : ''}`)
  for (const row of rows) {
    out(`${row.path}${stamp(row.mtime)}`)
    if (row.preview) out('   ' + oneLine(row.preview, 220))
  }
  if (!rows.length) out('没有命中。')
}

async function cmdRead(opts) {
  await ensureHub(opts)
  const target = opts._.slice(1).join(' ').trim()
  if (!target) throw new CliError('缺少文件路径。用法：xinhu read <路径>')
  const maxChars = Math.min(MAX_READ_CHARS, Math.max(100, Number(opts.maxChars) || DEFAULT_READ_CHARS))
  const data = await api('/api/file?' + new URLSearchParams({ path: target }).toString(), { timeoutMs: 30000 })
  if (data.text === undefined) {
    if (opts.json) return printJson(data)
    out(`非文本文件：${data.path || target}（${fmtBytes(data.size)}，${data.kind || 'file'}）`)
    if (data.rawUrl) out('原始内容接口：' + BASE + data.rawUrl)
    return
  }
  const full = String(data.text)
  const truncatedByCli = full.length > maxChars
  const text = truncatedByCli ? full.slice(0, maxChars) : full
  if (opts.json) return printJson({ ...data, text, truncated: !!(data.truncated || truncatedByCli), shownChars: text.length })
  out(text)
  if (data.truncated || truncatedByCli) {
    out('')
    out(`…（已截断，显示 ${text.length} 字${data.truncated ? '；Hub 预览本身有上限' : ''}；可用 --max-chars 调整）`)
  }
}

async function cmdRecent(opts) {
  await ensureHub(opts)
  const limit = Math.min(100, Math.max(1, Number(opts.limit) || 20))
  const data = await api('/api/recent?limit=' + limit)
  if (opts.json) return printJson(data)
  const rows = Array.isArray(data.rows) ? data.rows : []
  out(`最近 ${rows.length} 个文件:`)
  for (const row of rows) out(`${row.path}${stamp(row.mtime)}${row.size != null ? '  ' + fmtBytes(row.size) : ''}`)
}

async function cmdIndex(opts) {
  await ensureHub(opts)
  const sub = opts._[1] || 'status'
  const show = async () => {
    const status = await api('/api/status')
    const ix = status.indexing || {}
    if (opts.json) return printJson({ ok: true, indexing: ix, files: status.files, bytes: status.bytes, lastIndexedAt: status.lastIndexedAt, autoIndex: status.autoIndex })
    out(`索引: ${ix.running ? (ix.phase || '索引中') : (ix.phase || 'idle')} · 文件 ${status.files ?? 0} / ${fmtBytes(status.bytes)}${status.lastIndexedAt ? ' · 最近 ' + fmtTime(status.lastIndexedAt) : ''}`)
    if (ix.running) out(`进度: 已扫描 ${ix.scanned ?? 0} · 新增 ${ix.added ?? 0} · 更新 ${ix.updated ?? 0} · 跳过 ${ix.skipped ?? 0}${ix.current ? ' · 当前 ' + ix.current : ''}`)
    if (ix.error) out('错误: ' + ix.error)
    if (ix.truncated || ix.timedOut) out('注意: 本次索引有截断/超时，未清理失效记录。')
  }
  if (sub === 'status') return show()
  if (sub === 'wait') {
    for (;;) {
      const status = await api('/api/status')
      if (!status.indexing?.running) return show()
      await delay(1000)
    }
  }
  if (sub === 'start') {
    const full = !!opts.full
    await api('/api/index/start', { method: 'POST', body: { full } })
    if (opts.wait) {
      for (;;) {
        await delay(1000)
        const status = await api('/api/status')
        if (!status.indexing?.running) break
      }
    }
    if (opts.json) {
      const status = await api('/api/status')
      return printJson({ ok: true, started: true, full, indexing: status.indexing, files: status.files })
    }
    out(`索引已开始（${full ? '全量' : '增量'}）。用 xinhu index 查看进度${opts.wait ? '' : '，或 xinhu index wait 等它结束'}。`)
    return
  }
  throw new CliError('未知 index 子命令：' + sub + '（可用 status | start | wait）')
}

/* ---------------- workspaces / memory / bridge ---------------- */

async function cmdWorkspaces(opts) {
  await ensureHub(opts)
  const sub = opts._[1] || 'list'
  if (sub === 'add' || sub === 'remove') {
    const dir = path.resolve(opts._.slice(2).join(' ').trim() || '')
    if (!opts._.slice(2).join(' ').trim()) throw new CliError('用法：xinhu workspaces ' + sub + ' <目录>')
    if (sub === 'add') {
      const data = await api('/api/workspaces', { method: 'POST', body: { path: dir } })
      if (opts.json) return printJson(data)
      out(`${data.added === false ? '已在工作区中' : '已加入'}: ${dir}`)
      out(`当前工作区（${(data.roots || []).length}）:`)
      for (const root of data.roots || []) out('  ' + root)
      return
    }
    const data = await api('/api/workspaces', { method: 'POST', body: { remove: dir } })
    if (opts.json) return printJson(data)
    out(`已移出工作区（只清索引，不动磁盘文件）: ${dir}`)
    out(`清理索引记录: ${data.removedFiles ?? 0}`)
    out(`当前工作区（${(data.roots || []).length}）:`)
    for (const root of data.roots || []) out('  ' + root)
    return
  }
  if (sub === 'detect') {
    const data = await api('/api/workspaces/detect')
    if (opts.json) return printJson(data)
    const rows = Array.isArray(data.rows) ? data.rows : []
    out(`探测到 ${rows.length} 个候选工作区:`)
    for (const row of rows) out(`  ${row.path}${row.markers?.length ? '  [' + row.markers.join(', ') + ']' : ''}`)
    return
  }
  if (sub !== 'list') throw new CliError('未知 workspaces 子命令：' + sub + '（list | add | remove | detect）')
  const data = await api('/api/workspaces')
  if (opts.json) return printJson(data)
  const rows = Array.isArray(data.rows) ? data.rows : []
  out(`工作区（${rows.length}）:`)
  for (const row of rows) out(`  ${row.name}  ${row.path}  · ${row.count ?? 0} 文件 / ${fmtBytes(row.bytes)}`)
  if (!rows.length) out('  （空）用 xinhu init <目录> 或 xinhu workspaces add <目录> 添加。')
}

function printMemoryRows(rows) {
  for (const row of rows) {
    out(`#${row.id} [${row.kind || 'memory'}] ${row.title || ''}${row.updatedAt ? '  ' + fmtTime(row.updatedAt) : ''}`)
    const text = oneLine(row.content || row.text || '', 400)
    if (text) out('   ' + text)
  }
}

async function cmdMemory(opts) {
  await ensureHub(opts)
  const sub = opts._[1] || 'list'
  if (sub === 'add') {
    const content = opts._.slice(2).join(' ').trim()
    if (!content) throw new CliError('用法：xinhu memory add <内容> [--title 标题] [--kind note]')
    const data = await api('/api/memory', { method: 'POST', body: { content, title: opts.title || '', kind: opts.kind || 'note' } })
    if (opts.json) return printJson(data)
    out(`已写入记忆${data.memory?.id ? ' #' + data.memory.id : ''}。`)
    return
  }
  if (sub === 'delete') {
    const id = Number(opts._[2])
    if (!Number.isInteger(id) || id <= 0) throw new CliError('用法：xinhu memory delete <id>')
    const data = await api('/api/memory', { method: 'POST', body: { delete: id } })
    if (opts.json) return printJson(data)
    out(`已删除记忆 #${id}。`)
    return
  }
  if (sub === 'list' || sub === 'search') {
    const q = sub === 'search' ? opts._.slice(2).join(' ').trim() : ''
    if (sub === 'search' && !q) throw new CliError('用法：xinhu memory search <关键词>')
    const limit = Math.min(100, Math.max(1, Number(opts.limit) || 20))
    const params = new URLSearchParams({ limit: String(limit) })
    if (q) params.set('q', q)
    const data = await api('/api/memory?' + params.toString())
    if (opts.json) return printJson(data)
    out(`记忆：${data.total ?? 0} 条${q ? '（搜索：' + q + '）' : ''}，显示 ${(data.rows || []).length} 条`)
    printMemoryRows(data.rows || [])
    return
  }
  throw new CliError('未知 memory 子命令：' + sub + '（list | search | add | delete）')
}

async function cmdRoute(opts) {
  await ensureHub(opts)
  const instruction = opts._.slice(1).join(' ').trim()
  if (!instruction) throw new CliError('用法：xinhu route <一句指令>')
  const data = await api('/api/bridge/route', { method: 'POST', body: { instruction } })
  if (opts.json) return printJson(data)
  const ranked = data.ranked || data.candidates || []
  if (!ranked.length) { out('没有匹配到工作区。'); return }
  for (let i = 0; i < ranked.length; i++) {
    const c = ranked[i]
    out(`${i === 0 ? '最可能' : '候选 ' + (i + 1)}：${c.label || c.workspace}  (${c.path || ''})  分数 ${c.score ?? '?'}`)
    if (c.purpose) out('   ' + oneLine(c.purpose, 160))
    for (const f of (c.sampleFiles || []).slice(0, 3)) out('   样例: ' + f.path)
  }
  if (data.hint) out(data.hint)
}

async function cmdRecall(opts) {
  await ensureHub(opts)
  const q = opts._.slice(1).join(' ').trim()
  const limit = Math.min(50, Math.max(1, Number(opts.limit) || 10))
  const params = new URLSearchParams({ limit: String(limit) })
  if (q) params.set('q', q)
  if (opts.date) params.set('date', opts.date)
  if (opts.qq) params.set('includeQQ', '1')
  const data = await api('/api/bridge/recall?' + params.toString(), { timeoutMs: 30000 })
  if (opts.json) return printJson(data)
  const rows = Array.isArray(data.rows) ? data.rows : []
  out(`共用记忆召回：${rows.length} 条${q ? '（' + q + '）' : ''}`)
  for (const row of rows) {
    out(`#${row.id} [${row.kind || 'note'}] ${row.title || ''}${row.date ? '  ' + row.date : row.updatedAt ? '  ' + fmtTime(row.updatedAt) : ''}`)
    const text = oneLine(row.content || row.text || '', 400)
    if (text) out('   ' + text)
  }
  if (data.memory && data.memory.ok === false && data.memory.error) out('提示: 共用记忆库不可用：' + data.memory.error)
  else if (data.memory && data.memory.ok === false) out('提示: 还没有配置共用记忆库（可用环境变量或 data/bridge-config.json 的 memoryDbPath 指定）。')
}

/* ---------------- thread / papers / novel ---------------- */

async function cmdThread(opts) {
  await ensureHub(opts)
  const sub = opts._[1] || 'context'
  if (sub === 'workspaces' || sub === 'list') {
    const data = await api('/api/thread/workspaces')
    if (opts.json) return printJson(data)
    for (const row of data.workspaces || []) out(typeof row === 'string' ? row : (row.workspace || row.path || JSON.stringify(row)))
    return
  }
  if (sub === 'context' || sub === 'recent') {
    const limit = Math.min(30, Math.max(1, Number(opts.limit) || 8))
    const params = new URLSearchParams({ limit: String(limit) })
    if (opts.workspace) params.set('workspace', opts.workspace)
    const data = await api('/api/thread/context?' + params.toString())
    if (opts.json) return printJson(data)
    const rows = data.messages || data.rows || []
    out(`单线程上下文：${rows.length} 条${opts.workspace ? ' · ' + opts.workspace : ''}`)
    for (const row of rows) out(`[${row.role || '?'}] ${oneLine(row.content || row.text || '', 600)}`)
    return
  }
  if (sub === 'search') {
    const q = opts._.slice(2).join(' ').trim()
    if (!q) throw new CliError('用法：xinhu thread search <关键词> [--workspace 路径]')
    const limit = Math.min(30, Math.max(1, Number(opts.limit) || 10))
    const params = new URLSearchParams({ q, limit: String(limit) })
    if (opts.workspace) params.set('workspace', opts.workspace)
    const data = await api('/api/thread/search?' + params.toString())
    if (opts.json) return printJson(data)
    const hits = data.hits || data.rows || []
    out(`旧聊天命中：${hits.length} 条`)
    for (const row of hits) {
      out(`[${row.role || '?'}]${row.at || row.atISO ? ' ' + (row.atISO || fmtTime(row.at)) : ''} ${oneLine(row.content || row.snippet || row.text || '', 400)}`)
      if (row.workspace) out('   ' + row.workspace)
    }
    return
  }
  if (sub === 'append') {
    const content = opts._.slice(2).join(' ').trim()
    if (!content) throw new CliError('用法：xinhu thread append <内容> --workspace <路径> [--role user|assistant]')
    const workspace = opts.workspace || process.cwd()
    const role = opts.role === 'assistant' ? 'assistant' : 'user'
    const data = await api('/api/thread/append', { method: 'POST', body: { workspace, role, content } })
    if (opts.json) return printJson(data)
    out(`已写入单线程存档（${role}，${workspace}）。`)
    return
  }
  throw new CliError('未知 thread 子命令：' + sub + '（workspaces | context | search | append | recent）')
}

async function cmdPapers(opts) {
  await ensureHub(opts)
  const sub = opts._[1] || 'list'
  if (sub === 'search') {
    const q = opts._.slice(2).join(' ').trim()
    if (!q) throw new CliError('用法：xinhu papers search <关键词>')
    const params = new URLSearchParams({ q, limit: String(Math.min(50, Math.max(1, Number(opts.limit) || 12))) })
    const data = await api('/api/papers/search?' + params.toString())
    if (opts.json) return printJson(data)
    const hits = data.hits || []
    out(`论文命中：${hits.length} 条`)
    for (const h of hits) {
      out(`- ${h.paper || h.title || h.name || h.paperName || ''}${h.page != null ? '  p.' + h.page : ''}${h.score != null ? '  (' + h.score + ')' : ''}`)
      if (h.snippet || h.text) out('   ' + oneLine(h.snippet || h.text, 300))
    }
    return
  }
  if (sub === 'import') {
    const file = path.resolve(opts._.slice(2).join(' ').trim() || '')
    if (!opts._.slice(2).join(' ').trim()) throw new CliError('用法：xinhu papers import <文件路径>')
    const data = await api('/api/papers/import', { method: 'POST', body: { path: file }, timeoutMs: 120000 })
    if (opts.json) return printJson(data)
    out(`已导入论文：${file}`)
    return
  }
  if (sub === 'list') {
    const data = await api('/api/papers')
    if (opts.json) return printJson(data)
    const papers = data.papers || []
    out(`论文库：${papers.length} 篇`)
    for (const p of papers) out(`- ${p.name || p.title || p.id}${p.pages ? '  (' + p.pages + ' 页)' : ''}`)
    return
  }
  throw new CliError('未知 papers 子命令：' + sub + '（list | search | import）')
}

async function cmdNovel(opts) {
  await ensureHub(opts)
  const sub = opts._[1] || 'list'
  if (sub === 'chapters') {
    const params = new URLSearchParams()
    if (opts.project) params.set('projectId', opts.project)
    const data = await api('/api/novel/chapters' + (params.toString() ? '?' + params.toString() : ''))
    if (opts.json) return printJson(data)
    const chapters = data.chapters || []
    out(`章节：${chapters.length}`)
    for (const c of chapters) out(`- ${c.title || c.name || c.id}${c.wordCount ? '  (' + c.wordCount + ' 字)' : ''}`)
    return
  }
  if (sub === 'search') {
    const q = opts._.slice(2).join(' ').trim()
    if (!q) throw new CliError('用法：xinhu novel search <关键词> [--project 项目ID]')
    const params = new URLSearchParams({ q, limit: String(Math.min(50, Math.max(1, Number(opts.limit) || 20))) })
    if (opts.project) params.set('projectId', opts.project)
    const data = await api('/api/novel/search?' + params.toString())
    if (opts.json) return printJson(data)
    const hits = data.hits || []
    out(`章节命中：${hits.length} 条`)
    for (const h of hits) {
      out(`- ${h.chapter || h.title || h.chapterTitle || ''}${h.score != null ? '  (' + h.score + ')' : ''}`)
      if (h.snippet || h.text) out('   ' + oneLine(h.snippet || h.text, 300))
    }
    return
  }
  if (sub === 'list') {
    const data = await api('/api/novel')
    if (opts.json) return printJson(data)
    const projects = data.projects || []
    out(`小说项目：${projects.length}`)
    for (const p of projects) out(`- ${p.name || p.title || p.id}${data.active && data.active.id === p.id ? '  ← 当前' : ''}`)
    return
  }
  throw new CliError('未知 novel 子命令：' + sub + '（list | chapters | search）')
}

async function cmdApi(opts) {
  const method = String(opts._[1] || '').toUpperCase()
  const pathname = String(opts._[2] || '')
  if (!['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(method) || !pathname.startsWith('/')) {
    throw new CliError('用法：xinhu api <GET|POST> <路径> [--body JSON]（路径以 / 开头，例如 /api/status）')
  }
  let body
  const rawBody = opts.body !== undefined ? opts.body : opts.data
  if (rawBody !== undefined) {
    try { body = JSON.parse(String(rawBody)) } catch { throw new CliError('--body 不是合法 JSON') }
  }
  const needsHub = pathname.startsWith('/api/')
  if (needsHub) await ensureHub(opts)
  let data
  if (body !== undefined) data = await api(pathname, { method, body, timeoutMs: 120000 })
  else if (method === 'GET') data = await api(pathname, { method, timeoutMs: 120000 })
  else data = await api(pathname, { method, body: {}, timeoutMs: 120000 })
  printJson(data)
}

/* ---------------- doctor ---------------- */

async function cmdDoctor(opts) {
  const checks = []
  const push = (id, label, ok, detail, critical = true) => checks.push({ id, label, status: ok ? 'pass' : (critical ? 'fail' : 'warn'), detail })
  const nodeMajor = Number(process.versions.node.split('.')[0])
  const nodeMinor = Number(process.versions.node.split('.')[1])
  push('node', 'Node.js 版本', nodeMajor > 22 || (nodeMajor === 22 && nodeMinor >= 5), `v${process.versions.node}（需要 >= 22.5，内置 node:sqlite）`)
  push('server', 'Hub 程序文件', fs.existsSync(SERVER), SERVER)
  let dataWritable = false
  try { fs.mkdirSync(DATA_DIR, { recursive: true }); const probe = path.join(DATA_DIR, '.cli-write-probe-' + process.pid); fs.writeFileSync(probe, 'ok'); fs.rmSync(probe, { force: true }); dataWritable = true } catch {}
  push('dataDir', '数据目录可写', dataWritable, DATA_DIR)
  const status = await probeHub(undefined, 1500)
  push('hub', 'Hub 在线', !!status, status ? `${BASE} · v${status.version}` : `${BASE} 未响应（可运行 xinhu start）`, false)
  if (status) {
    push('index', '索引状态', !status.indexing?.error, `文件 ${status.files ?? 0} · 工作区 ${status.workspaces ?? 0} · ${status.indexing?.running ? '索引中' : '空闲'}${status.indexing?.error ? ' · ' + status.indexing.error : ''}`, false)
    const roots = Array.isArray(status.roots) ? status.roots : []
    push('workspaces', '已添加工作区', roots.length > 0, roots.length ? `${roots.length} 个` : '空：运行 xinhu init <目录>', false)
  }
  const ok = checks.every((c) => c.status !== 'fail')
  if (opts.json) return printJson({ ok, cli: CLI_VERSION, url: BASE, dataDir: DATA_DIR, checks })
  for (const c of checks) out(`[${c.status === 'pass' ? 'OK' : c.status === 'warn' ? 'WARN' : 'FAIL'}] ${c.label}：${c.detail}`)
  out('')
  out(ok ? (status ? '自检通过。' : '基础环境正常；Hub 还没启动，用 xinhu start 或 xinhu init <目录>。') : '自检发现问题，请按上面 FAIL 项处理。')
}

/* ---------------- main ---------------- */

async function main() {
  const opts = parseArgs(process.argv.slice(2))
  if (opts.version) return cmdVersion(opts)
  if (opts.help) return printHelp()
  const cmd = opts._[0]
  if (!cmd || cmd === 'help') return printHelp()
  BASE = resolveBase(opts)

  switch (cmd) {
    case 'version': case '--version': return cmdVersion(opts)
    case 'status': return cmdStatus(opts)
    case 'start': return cmdStart(opts)
    case 'stop': return cmdStop(opts)
    case 'init': case 'use': return cmdInit(opts)
    case 'search': case 'find': return cmdSearch(opts)
    case 'read': case 'cat': return cmdRead(opts)
    case 'recent': return cmdRecent(opts)
    case 'index': return cmdIndex(opts)
    case 'workspaces': case 'ws': case 'sources': return cmdWorkspaces(opts)
    case 'memory': case 'mem': return cmdMemory(opts)
    case 'route': return cmdRoute(opts)
    case 'recall': return cmdRecall(opts)
    case 'thread': return cmdThread(opts)
    case 'papers': case 'paper': return cmdPapers(opts)
    case 'novel': return cmdNovel(opts)
    case 'api': return cmdApi(opts)
    case 'doctor': return cmdDoctor(opts)
    default: throw new CliError(`未知命令：${cmd}（xinhu --help 查看用法）`)
  }
}

main().catch((error) => {
  const message = error instanceof Error ? error.message : String(error)
  const code = error && error.code ? error.code : 'ERROR'
  const optsJson = process.argv.slice(2).some((a) => a === '--json' || a === '-j')
  process.stderr.write('错误：' + message + '\n')
  if (optsJson) process.stdout.write(JSON.stringify({ ok: false, error: message, code }, null, 2) + '\n')
  process.exitCode = 1
})
