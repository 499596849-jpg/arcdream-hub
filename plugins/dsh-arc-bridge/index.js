/**
 * dsh-arc-bridge · 弧梦互通桥（Host half）
 *
 * 目标：
 *   1) 把「近 N 天活跃的工作区」（默认 10 天 / 最多 10 个）与「记忆中枢」打通：
 *      - 文件：复用弧梦中枢的真实 SQLite 索引（hub.db）做跨工作区检索 / 读取 / 打开
 *      - 记忆：共用记忆库 shared.sqlite（读写）+ 中枢 facts（只读检索）
 *   2) 把 DSH 的聊天人格锚点换成「小鱼（小鱼）」：
 *      - 人格来源 = 伪人插件（dsh-douyin-browser-local）共用人格卡
 *      - 本插件不再注入另一条鱼锚点（另一条鱼由 dsh-arc-hub 提供，安装本插件后停用即可）
 *
 * 只依赖 Node 内置模块；DSH 桌面端宿主为 Electron 44 / Node 24，node:sqlite 可用。
 */
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'

export const inject = ['tools', 'systemPrompt']

const VERSION = '1.0.0'
const PACKAGE_DIR = path.dirname(fileURLToPath(import.meta.url))
const CONFIG_FILE = path.join(PACKAGE_DIR, 'config.json')
const PERSONA_CHAT_FILE = path.join(PACKAGE_DIR, 'persona-chat.md')

const DEFAULTS = {
  hubRoot: '',
  hubBase: 'http://127.0.0.1:8799',
  workspaceRoot: '',
  recentDays: 10,
  maxWorkspaces: 10,
  excludeWorkspaces: ['.tmp-bridge'],
  workspaceNotes: {},
  workspaceAliases: {},
  memoryDbPath: '',
  personaCardPath: '',
  personaName: '助手',
}

const JSON_OUTPUT = {
  schema: { type: 'object', additionalProperties: true },
  render: (_args, value) => [{ type: 'text', text: JSON.stringify(value, null, 2) }],
}

const WS_JUNK = /^(pip-|npm-|\.dsh-|node_modules$|\.git$|\.svn$|\.hg$|__pycache__$|\.cache$|\.next$|dist$|build$|out$|checkpoints$|tmp$|temp$)/i

let cfg = { ...DEFAULTS }
const state = {
  startedAt: Date.now(),
  hubDb: null,
  hubDbError: '',
  wsCache: { at: 0, data: null },
  memoryCache: { at: 0, ok: false },
  factsCache: { at: 0, count: 0, byDate: [], lastImportAt: 0, error: '' },
  hubInfo: { base: '', running: false },
  spawnAt: 0,
  factsImportAt: 0,
}
const personaCache = { chat: { mtime: 0, text: '' }, card: { mtime: 0, text: '' } }

/* ---------- 小工具 ---------- */
function clamp(n, min, max) {
  const v = Number(n)
  if (!Number.isFinite(v)) return min
  return Math.max(min, Math.min(max, Math.round(v)))
}
function isoShanghai(ms) {
  const t = Number(ms) || 0
  if (!t) return ''
  return new Date(t + 8 * 3600 * 1000).toISOString().slice(0, 16).replace('T', ' ')
}
function truncate(text, max) {
  const s = String(text == null ? '' : text)
  return s.length > max ? s.slice(0, max) + '…' : s
}
/** DSH 工具结果必须是可无损序列化的 JSON：这里把 undefined / NaN / BigInt 之类清掉。 */
function clean(value) {
  try {
    return JSON.parse(JSON.stringify(value === undefined ? null : value))
  } catch {
    return { ok: false, error: '工具结果无法序列化为 JSON' }
  }
}
function exists(file) {
  try { return fs.existsSync(file) } catch { return false }
}
function samePathPrefix(target, root) {
  const t = path.resolve(target).toLowerCase()
  const r = path.resolve(root).toLowerCase()
  return t === r || t.startsWith(r.endsWith(path.sep) ? r : r + path.sep)
}
function underWorkspace(target) { return samePathPrefix(target, cfg.workspaceRoot) }
function underHubRoot(target) { return samePathPrefix(target, cfg.hubRoot) }

/* ---------- 配置 ---------- */
function loadConfig() {
  const out = { ...DEFAULTS }
  try {
    const data = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'))
    for (const key of Object.keys(DEFAULTS)) {
      if (data[key] !== undefined && data[key] !== null) out[key] = data[key]
    }
  } catch { /* 缺配置就用默认值 */ }
  out.recentDays = clamp(out.recentDays, 1, 365)
  out.maxWorkspaces = clamp(out.maxWorkspaces, 1, 20)
  out.excludeWorkspaces = Array.isArray(out.excludeWorkspaces) ? out.excludeWorkspaces.map((s) => String(s)) : []
  out.workspaceNotes = out.workspaceNotes && typeof out.workspaceNotes === 'object' && !Array.isArray(out.workspaceNotes) ? out.workspaceNotes : {}
  out.workspaceAliases = out.workspaceAliases && typeof out.workspaceAliases === 'object' && !Array.isArray(out.workspaceAliases) ? out.workspaceAliases : {}
  out.hubBase = String(out.hubBase || DEFAULTS.hubBase).replace(/\/+$/, '')
  return out
}

/* ---------- 中枢索引（真实 SQLite） ---------- */
function hubIndexPath() { return path.join(cfg.hubRoot, 'data', 'index', 'hub.db') }

function openHubDb() {
  if (state.hubDb) return state.hubDb
  const file = hubIndexPath()
  try {
    if (!fs.existsSync(file)) throw new Error('中枢文件索引不存在：' + file)
    const db = new DatabaseSync(file, { readOnly: true })
    db.exec('PRAGMA busy_timeout=2000')
    state.hubDb = db
    state.hubDbError = ''
    return db
  } catch (e) {
    state.hubDbError = String(e && e.message || e)
    state.hubDb = null
    return null
  }
}
function closeHubDb() {
  try { state.hubDb && state.hubDb.close() } catch { /* ignore */ }
  state.hubDb = null
}
/** 索引查询：失败时关掉旧连接重开一次（中枢在写 WAL 时偶发 BUSY）。 */
function queryHub(fn) {
  let firstError = null
  try {
    const db = openHubDb()
    if (!db) throw new Error(state.hubDbError || '中枢索引不可用')
    return fn(db)
  } catch (e) {
    firstError = e
    closeHubDb()
  }
  const db = openHubDb()
  if (!db) throw firstError || new Error(state.hubDbError || '中枢索引不可用')
  return fn(db)
}

/* ---------- 近 N 天活跃工作区 ---------- */
function readWorkspaceRows() {
  const cutoff = Date.now() - cfg.recentDays * 86400000
  return queryHub((db) => db.prepare(
    'SELECT project, COUNT(*) AS files, MAX(mtime) AS last, SUM(size) AS bytes ' +
    'FROM files GROUP BY project HAVING MAX(mtime) >= ? ORDER BY last DESC'
  ).all(cutoff))
}

function getWorkspaces({ force = false, withFiles = false } = {}) {
  const now = Date.now()
  if (!force && state.wsCache.data && now - state.wsCache.at < 30000) return state.wsCache.data
  const out = {
    root: cfg.workspaceRoot,
    recentDays: cfg.recentDays,
    maxWorkspaces: cfg.maxWorkspaces,
    scannedAt: new Date(now).toISOString(),
    source: 'hub-index',
    count: 0,
    workspaces: [],
    error: '',
  }
  try {
    const rows = readWorkspaceRows()
    const rootBase = path.basename(cfg.workspaceRoot)
    const limit = Math.max(1, Math.min(20, cfg.maxWorkspaces))
    const excluded = new Set((cfg.excludeWorkspaces || []).map((s) => String(s).toLowerCase()))
    for (const row of rows) {
      const isRoot = row.project === rootBase
      if (!isRoot && WS_JUNK.test(row.project)) continue
      if (!isRoot && excluded.has(String(row.project).toLowerCase())) continue
      if (!isRoot && /[\\/]/.test(row.project)) continue
      out.workspaces.push({
        name: row.project,
        label: isRoot ? '工作区根目录' : row.project,
        path: isRoot ? cfg.workspaceRoot : path.join(cfg.workspaceRoot, row.project),
        isRoot: !!isRoot,
        files: Number(row.files) || 0,
        bytes: Number(row.bytes) || 0,
        lastActivity: Number(row.last) || 0,
        lastActivityISO: isoShanghai(Number(row.last) || 0),
      })
      if (out.workspaces.length >= limit) break
    }
    out.count = out.workspaces.length
    if (withFiles) {
      for (const ws of out.workspaces) {
        try {
          ws.topExts = queryHub((db) => db.prepare(
            'SELECT ext, COUNT(*) c FROM files WHERE project = ? GROUP BY ext ORDER BY c DESC LIMIT 5'
          ).all(ws.name)).filter((r) => r.ext).map((r) => ({ ext: r.ext, count: Number(r.c) }))
          ws.recentFiles = queryHub((db) => db.prepare(
            'SELECT name, path, ext, size, mtime FROM files WHERE project = ? ORDER BY mtime DESC LIMIT 4'
          ).all(ws.name)).map((r) => ({
            name: r.name,
            path: r.path,
            ext: r.ext,
            size: Number(r.size) || 0,
            mtimeISO: isoShanghai(Number(r.mtime) || 0),
          }))
        } catch {
          ws.topExts = []
          ws.recentFiles = []
        }
      }
    }
  } catch (e) {
    out.error = String(e && e.message || e)
    out.source = 'unavailable'
  }
  state.wsCache = { at: now, data: out }
  return out
}

/* ---------- 工作区画像 + 认路（指令打错工作区时自动认目标） ---------- */
const profileCache = { at: 0, data: null }
const NOTE_FILES = ['README.md', 'README.zh.md', 'docs/HANDOFF.md', 'HANDOFF.md', 'docs/README.md', 'package.json']
const ROUTE_STOP = new Set([
  '工作区', '指令', '帮我', '一下', '现在', '刚才', '那个', '这个', '然后', '可以', '怎么', '看看', '文件', '东西',
  '内容', '处理', '继续', '优化', '执行', '操作', '任务', '问题', '事情', '还有', '就是', '不是', '没有', '需要',
  '一个', '哪些', '什么', '哪个', '如何', '为什么', '麻烦', '先给', '给我', '我要', '请在', '把', '的', '了', '和',
  '跟', '给', '我', '你', '他', '她', '它', '是', '不', '有', '在', '就', '也', '都', '要', '会', '能', '吗', '呢',
  '吧', '啊', '哦', '呀', '嘛', '个', '这', '那', '些', '请', '先', '再', '还', '又', '被', '让', '对', '从', '到',
  '用', '做', '搞', '弄', '跑', '改', '问', '说', '看', '找', '查', '帮', '下', '上', '里', '中', '过', '着', '得',
])

/** 从 README / HANDOFF / package.json 里抽一句用途说明；抽不到就列目录。 */
function readNoteFromFile(file) {
  try {
    const st = fs.statSync(file)
    if (!st.isFile() || st.size > 131072) return ''
    const raw = fs.readFileSync(file, 'utf8')
    if (/\.json$/i.test(file)) {
      try {
        const j = JSON.parse(raw)
        return truncate([j.description, j.name].filter(Boolean).join(' · '), 140)
      } catch { return '' }
    }
    const text = raw.replace(/\r/g, '')
    const title = (text.match(/^#\s+(.+)$/m) || [])[1] || ''
    let para = ''
    for (const block of text.split(/\n{2,}/)) {
      const line = block.trim()
      if (!line || /^(>|!\[|```|\||#)/.test(line)) continue
      para = line.replace(/\s+/g, ' ').replace(/[*_`#>[\]]/g, '').trim()
      if (para) break
    }
    return truncate([title.replace(/[*_`#>[\]]/g, '').trim(), para].filter(Boolean).join(' · '), 140)
  } catch { return '' }
}

function listTopDirs(dir) {
  try {
    return fs.readdirSync(dir, { withFileTypes: true })
      .filter((d) => d.isDirectory() && !WS_JUNK.test(d.name) && (cfg.excludeWorkspaces || []).indexOf(d.name) < 0)
      .map((d) => d.name)
      .slice(0, 8)
  } catch { return [] }
}

function deriveNote(w) {
  if (w.isRoot) return '工作区根目录：AGENTS.md 硬规则、素材图、发布包与临时探针'
  for (const rel of NOTE_FILES) {
    const note = readNoteFromFile(path.join(w.path, rel))
    if (note) return note
  }
  const dirs = listTopDirs(w.path)
  return dirs.length ? '包含目录：' + dirs.join('、') : ''
}

function getWorkspaceProfiles() {
  const now = Date.now()
  if (profileCache.data && now - profileCache.at < 600000) return profileCache.data
  const ws = getWorkspaces()
  const notes = cfg.workspaceNotes || {}
  const aliasMap = cfg.workspaceAliases || {}
  const workspaces = ws.workspaces.map((w) => {
    const note = String(notes[w.name] || '').trim() || deriveNote(w)
    const aliases = Array.isArray(aliasMap[w.name]) ? aliasMap[w.name].map((s) => String(s)).filter((s) => s.length >= 2) : []
    return {
      name: w.name,
      label: w.label,
      path: w.path,
      isRoot: w.isRoot,
      files: w.files,
      lastActivityISO: w.lastActivityISO,
      note: truncate(note, 140),
      aliases,
      topDirs: listTopDirs(w.path),
    }
  })
  const data = { at: now, generatedAt: new Date(now).toISOString(), workspaces }
  profileCache.data = data
  return data
}

function profileHaystack(p) {
  return [p.name, p.label, p.note, p.aliases.join(' '), p.topDirs.join(' '), p.path].join(' ').toLowerCase()
}

function instructionTerms(text) {
  const raw = String(text || '')
  const terms = new Set()
  for (const seg of raw.toLowerCase().split(/[^\p{L}\p{N}]+/u)) {
    if (!seg) continue
    if (/^[\p{Script=Han}]+$/u.test(seg)) {
      if (seg.length <= 16) terms.add(seg)
      for (let n = 2; n <= 4; n += 1) {
        for (let i = 0; i + n <= seg.length; i += 1) terms.add(seg.slice(i, i + n))
      }
    } else if (seg.length >= 2) {
      terms.add(seg)
    }
  }
  return [...terms].filter((t) => t.length >= 2 && !ROUTE_STOP.has(t))
}

/** 给一句指令认工作区：名称/别名、路径、用途说明、中枢文件索引四路打分。只读。 */
async function routeInstruction(instruction, limit) {
  const profiles = getWorkspaceProfiles().workspaces
  const instrLower = String(instruction).toLowerCase()
  const scores = new Map()
  const ensure = (name) => {
    if (!scores.has(name)) scores.set(name, { name, score: 0, reasons: [], files: [] })
    return scores.get(name)
  }
  const byName = new Map(profiles.map((p) => [p.name, p]))

  // 1) 名称 / 别名 / 指令里直接带的路径
  const pathHits = instruction.match(/[A-Za-z]:\\[^\s"'<>|]+/g) || []
  for (const p of profiles) {
    const names = [p.name, p.label].concat(p.aliases).filter((x) => x && x.length >= 2)
    for (const n of names) {
      if (!instrLower.includes(n.toLowerCase())) continue
      const s = ensure(p.name)
      s.score += 40
      const reason = '名称/别名命中：' + n
      if (!s.reasons.includes(reason)) s.reasons.push(reason)
    }
    for (const raw of pathHits) {
      const clean = raw.replace(/[\\/]+$/, '')
      if (!clean) continue
      if (samePathPrefix(clean, p.path) || clean.toLowerCase().startsWith(p.path.toLowerCase())) {
        const s = ensure(p.name)
        s.score += 120
        s.reasons.push('指令里带了该工作区路径')
        break
      }
    }
  }

  // 2) 用途说明 / 目录 / 别名匹配；把「十个区都命中」的通用词剔除
  const terms = instructionTerms(instruction)
  const termHits = terms
    .map((t) => ({ t, hits: profiles.filter((p) => profileHaystack(p).includes(t)) }))
    .filter((x) => x.hits.length > 0 && x.hits.length < Math.max(2, profiles.length - 1))
  for (const { t, hits } of termHits) {
    for (const p of hits) {
      const s = ensure(p.name)
      s.score += Math.min(9, t.length * 3)
      const reason = '说明/目录命中：' + t
      if (!s.reasons.includes(reason) && s.reasons.length < 5) s.reasons.push(reason)
    }
  }

  // 3) 中枢文件索引证据（真实命中，能带出样例文件）
  const errors = []
  if (await hubPing(1000)) {
    const searchTerms = [...new Set(termHits.map((x) => x.t))].sort((a, b) => b.length - a.length).slice(0, 6)
    for (const t of searchTerms) {
      try {
        const j = await hubCall('/api/search', { q: t, limit: 8 })
        for (const r of (Array.isArray(j.results) ? j.results : [])) {
          if (!byName.has(r.project)) continue
          const s = ensure(r.project)
          s.score += 5
          if (s.files.length < 3 && !s.files.some((f) => f.path === r.path)) {
            s.files.push({ name: r.name, path: r.path, mtimeISO: isoShanghai(Number(r.mtime) || 0) })
          }
          const reason = '文件命中：' + t
          if (!s.reasons.includes(reason) && s.reasons.length < 6) s.reasons.push(reason)
        }
      } catch (e) {
        errors.push(String(e && e.message || e))
      }
    }
  } else {
    errors.push('中枢服务未连接，只能按名称/说明认路')
  }

  const ranked = [...scores.values()]
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((s) => {
      const p = byName.get(s.name)
      return {
        workspace: s.name,
        label: p.label,
        path: p.path,
        purpose: p.note,
        score: s.score,
        reasons: s.reasons.slice(0, 5),
        sampleFiles: s.files,
      }
    })
  return { ranked, errors }
}

/* ---------- 记忆中枢：共用记忆 shared.sqlite ---------- */
function memoryDbExists() { return exists(cfg.memoryDbPath) }

function withMemoryDb(fn, { write = false } = {}) {
  if (!memoryDbExists()) throw new Error('记忆中枢库不存在：' + cfg.memoryDbPath)
  const db = new DatabaseSync(cfg.memoryDbPath, write ? {} : { readOnly: true })
  try {
    db.exec('PRAGMA busy_timeout=2500')
    return fn(db)
  } finally {
    try { db.close() } catch { /* ignore */ }
  }
}

function memoryStatus() {
  try {
    return withMemoryDb((db) => {
      const total = Number(db.prepare('SELECT COUNT(*) c FROM memory_entries').get().c) || 0
      const byKind = db.prepare('SELECT kind, COUNT(*) c FROM memory_entries GROUP BY kind ORDER BY c DESC LIMIT 8')
        .all().map((r) => ({ kind: r.kind, count: Number(r.c) }))
      const byOrigin = db.prepare('SELECT origin, COUNT(*) c FROM memory_entries GROUP BY origin ORDER BY c DESC')
        .all().map((r) => ({ origin: r.origin, count: Number(r.c) }))
      const latest = Number(db.prepare('SELECT MAX(updated_at) m FROM memory_entries').get().m) || 0
      return {
        ok: true,
        path: cfg.memoryDbPath,
        entries: total,
        byKind,
        byOrigin,
        latestUpdatedISO: latest ? isoShanghai(latest) : '',
      }
    })
  } catch (e) {
    return { ok: false, path: cfg.memoryDbPath, entries: 0, byKind: [], byOrigin: [], latestUpdatedISO: '', error: String(e && e.message || e) }
  }
}

function mapMemoryRow(r) {
  return {
    id: Number(r.id),
    kind: r.kind,
    origin: r.origin,
    status: r.status,
    title: r.title || '',
    url: r.url || '',
    content: truncate(String(r.content || ''), 1500),
    createdAt: isoShanghai(Number(r.created_at) || 0),
    updatedAt: isoShanghai(Number(r.updated_at) || 0),
  }
}

function searchMemoryEntries({ q = '', date = '', limit = 10, includeQQ = false } = {}) {
  return withMemoryDb((db) => {
    const lim = clamp(limit, 1, 50)
    const originFilter = includeQQ ? '' : " AND COALESCE(origin,'video') NOT IN ('qq','qq-history')"
    if (/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      const start = Date.parse(date + 'T00:00:00+08:00')
      if (!Number.isFinite(start)) throw new Error('日期格式需要 YYYY-MM-DD')
      const rows = db.prepare(
        'SELECT * FROM memory_entries WHERE created_at >= ? AND created_at < ?' + originFilter +
        ' ORDER BY updated_at DESC, id DESC LIMIT ?'
      ).all(start, start + 86400000, lim)
      return rows.map(mapMemoryRow)
    }
    if (q) {
      const like = '%' + String(q).replace(/[%_]/g, '') + '%'
      const rows = db.prepare(
        "SELECT * FROM memory_entries WHERE (content LIKE ? OR COALESCE(title,'') LIKE ? OR kind LIKE ?)" +
        originFilter + ' ORDER BY updated_at DESC, id DESC LIMIT ?'
      ).all(like, like, like, lim)
      return rows.map(mapMemoryRow)
    }
    const rows = db.prepare('SELECT * FROM memory_entries WHERE 1=1' + originFilter + ' ORDER BY updated_at DESC, id DESC LIMIT ?').all(lim)
    return rows.map(mapMemoryRow)
  })
}

/** 只在用户明确要求「记住」时调用；写入伪人插件共用的记忆中枢。 */
function scrubSecrets(input) {
  let s = String(input == null ? '' : input).trim()
  s = s.replace(/sk-[A-Za-z0-9_-]{16,}/g, '[凭据已隐去]')
  s = s.replace(/gh[pousr]_[A-Za-z0-9]{20,}/g, '[凭据已隐去]')
  s = s.replace(/AKIA[0-9A-Z]{16}/g, '[凭据已隐去]')
  s = s.replace(/((?:api[_-]?key|access[_-]?token|password|密码|口令)\s*[:=：]\s*)([^\s，。;；]{6,})/gi, '$1[凭据已隐去]')
  return s
}

function rememberEntry({ content, kind = 'note', title = '' }) {
  const text = scrubSecrets(content)
  if (!text) throw new Error('content 不能为空')
  if (text.length > 8000) throw new Error('content 太长（最多 8000 字）')
  const finalKind = (scrubSecrets(kind) || 'note').slice(0, 40)
  const finalTitle = scrubSecrets(title).slice(0, 200)
  if (!memoryDbExists()) throw new Error('记忆中枢库不存在：' + cfg.memoryDbPath)
  const externalKey = 'dsh-bridge:' + crypto.createHash('sha256').update(finalKind + '\n' + text).digest('hex').slice(0, 24)
  return withMemoryDb((db) => {
    db.exec('PRAGMA busy_timeout=3000')
    const existing = db.prepare('SELECT id FROM memory_entries WHERE external_key = ?').get(externalKey)
    if (existing) return { id: Number(existing.id), duplicate: true, kind: finalKind }
    const now = Date.now()
    db.exec('BEGIN IMMEDIATE')
    let id = 0
    try {
      const r = db.prepare(
        'INSERT INTO memory_entries(kind,content,source,sources_json,video_id,url,author,title,metadata_json,created_at,updated_at,origin,status,external_key) ' +
        'VALUES (?,?,?,?,NULL,NULL,NULL,?,?,?,?,?,?,?)'
      ).run(finalKind, text, 'dsh-bridge', '["dsh-bridge"]', finalTitle || null, '{}', now, now, 'video', 'recorded-note', externalKey)
      id = Number(r.lastInsertRowid)
      db.exec('COMMIT')
    } catch (e) {
      try { db.exec('ROLLBACK') } catch { /* ignore */ }
      throw e
    }
    return { id, duplicate: false, kind: finalKind }
  }, { write: true })
}

/* ---------- 中枢 HTTP ---------- */
function hubUrl(pathname, params) {
  const url = new URL(String(cfg.hubBase).replace(/\/+$/, '') + pathname)
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v))
    }
  }
  return url
}

async function hubPing(timeoutMs = 900) {
  try {
    const r = await fetch(hubUrl('/api/ping'), { signal: AbortSignal.timeout(timeoutMs) })
    return r.ok
  } catch { return false }
}

async function hubCall(pathname, params, opts = {}) {
  const { method = 'GET', timeoutMs = 4000 } = opts
  const r = await fetch(hubUrl(pathname, params), { method, signal: AbortSignal.timeout(timeoutMs) })
  const raw = await r.text()
  let data = null
  try { data = JSON.parse(raw) } catch { data = { ok: false, raw: truncate(raw, 300) } }
  if (!r.ok) throw new Error('中枢接口 ' + pathname + ' HTTP ' + r.status)
  return data
}

/** 中枢服务没在跑就尝试拉起（沿用枢纽原有的 server.mjs），失败不抛错。 */
function ensureHubService() {
  const now = Date.now()
  if (now - state.spawnAt < 30000) return
  state.spawnAt = now
  ;(async () => {
    if (await hubPing(800)) return
    const serverPath = path.join(cfg.hubRoot, 'app', 'server.mjs')
    if (!fs.existsSync(serverPath)) return
    try {
      const child = spawn(process.execPath, [serverPath], {
        detached: true,
        stdio: 'ignore',
        windowsHide: true,
        env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
      })
      child.on('error', () => {})
      child.unref()
    } catch {
      try {
        spawn('node', [serverPath], { detached: true, stdio: 'ignore', windowsHide: true }).unref()
      } catch { /* ignore */ }
    }
  })().catch(() => {})
}

async function refreshHubInfo() {
  const info = {
    base: cfg.hubBase,
    running: false,
    version: '',
    mode: '',
    uptimeSec: 0,
    workspaceDirs: [],
    index: null,
    facts: null,
    checkedAt: new Date().toISOString(),
  }
  try {
    const st = await hubCall('/api/status', null, { timeoutMs: 2500 })
    info.running = !!st.ok
    info.version = st.version || ''
    info.mode = st.mode || ''
    info.uptimeSec = Number(st.uptime) || 0
    info.workspaceDirs = Array.isArray(st.workspaceDirs) ? st.workspaceDirs : []
  } catch (e) {
    info.error = String(e && e.message || e)
  }
  if (info.running) {
    try {
      const ix = await hubCall('/api/index/status', null, { timeoutMs: 2500 })
      info.index = {
        files: Number(ix.files) || 0,
        running: !!ix.running,
        mode: ix.mode || '',
        lastSyncAt: ix.lastSyncAt ? isoShanghai(ix.lastSyncAt) : '',
        stale: !!ix.stale,
        dbBytes: Number(ix.dbBytes) || 0,
      }
    } catch (e) {
      info.index = { error: String(e && e.message || e) }
    }
    try {
      const fx = await hubCall('/api/facts/status', null, { timeoutMs: 2500 })
      info.facts = {
        count: Number(fx.count) || 0,
        imported: Number(fx.imported) || 0,
        lastImportAt: fx.lastImportAt ? isoShanghai(fx.lastImportAt) : '',
        sources: Array.isArray(fx.sources) ? fx.sources : [],
        byDate: Array.isArray(fx.byDate) ? fx.byDate.slice(0, 6) : [],
      }
    } catch (e) {
      info.facts = { error: String(e && e.message || e) }
    }
  }
  state.hubInfo = info
  return info
}

/** 把记忆中枢（共用记忆 + 日报）同步进中枢 facts；默认 60 秒内不重复导入。 */
async function refreshFacts({ importNow = true, force = false } = {}) {
  const now = Date.now()
  if (importNow && (force || now - state.factsImportAt > 60000)) {
    try {
      await hubCall('/api/facts/import', null, { method: 'POST', timeoutMs: 8000 })
      state.factsImportAt = now
    } catch { /* 导入失败不影响只读检索 */ }
  }
  try {
    const fx = await hubCall('/api/facts/status', null, { timeoutMs: 2500 })
    state.factsCache = {
      at: now,
      count: Number(fx.count) || 0,
      imported: Number(fx.imported) || 0,
      lastImportAt: Number(fx.lastImportAt) || 0,
      byDate: Array.isArray(fx.byDate) ? fx.byDate.slice(0, 8).map((r) => ({ date: r.date, count: Number(r.count) })) : [],
      error: '',
    }
  } catch (e) {
    state.factsCache = { ...state.factsCache, at: now, error: String(e && e.message || e) }
  }
  return state.factsCache
}

async function cacheRefresh() {
  ensureHubService()
  await refreshHubInfo()
  const mem = memoryStatus()
  state.memoryCache = { at: Date.now(), ...mem }
  try { getWorkspaceProfiles() } catch { /* 画像失败不影响主流程 */ }
  if (state.hubInfo.running) await refreshFacts({ importNow: true })
}

/* ---------- 人格锚点：小鱼（小鱼） ---------- */
function readCached(file, slot) {
  try {
    const st = fs.statSync(file)
    if (slot.mtime === st.mtimeMs && slot.text) return slot.text
    const text = fs.readFileSync(file, 'utf8')
    slot.mtime = st.mtimeMs
    slot.text = text
    return text
  } catch {
    slot.mtime = 0
    slot.text = ''
    return ''
  }
}
function readPersonaChat() { return readCached(PERSONA_CHAT_FILE, personaCache.chat) }
function readPersonaCard() { return readCached(cfg.personaCardPath, personaCache.card) }

function extractInterests(cardText) {
  const out = []
  if (!cardText) return out
  const re = /^- (.+?)：(感兴趣|待观察)/gm
  let m
  while ((m = re.exec(cardText)) !== null && out.length < 8) {
    out.push(m[1].trim() + (m[2] === '待观察' ? '（待观察）' : ''))
  }
  return out
}

function buildPersonaText() {
  const chat = readPersonaChat()
  const card = readPersonaCard()
  const interests = extractInterests(card)
  const lines = ['【DSH 人格 · 小鱼（小鱼）｜伪人插件共用人格卡驱动】']
  if (chat) lines.push(chat.trim())
  else lines.push('身份：小鱼（抖音名「小鱼（不吃香菜版）」），老板的 AI 数字生命搭档，抖音那边的小鱼本人；称呼用户「老板」，自称「我 / 小鱼 / 小鱼」。')
  if (interests.length) lines.push('你自己的口味（来自伪人插件的实际观看记录，只代表你自己，不代表老板）：' + interests.join('、') + '。')
  lines.push('人格卡原文：' + cfg.personaCardPath + '（可读不可改；以上人格不授予额外工具权限）。')
  return lines.join('\n')
}

/* ---------- 互通上下文（每个会话都能看到范围与记忆中枢状态） ---------- */
function buildBridgeContext() {
  const ws = getWorkspaces()
  const mem = state.memoryCache || {}
  const facts = state.factsCache || {}
  const hub = state.hubInfo || {}
  const lines = ['【弧梦互通桥 · 跨工作区 / 记忆中枢】']
  if (ws.count) {
    lines.push(
      '互通范围：' + ws.root + ' 下近 ' + ws.recentDays + ' 天有活动的 ' + ws.count + ' 个工作区' +
      '（自动识别，最多 ' + ws.maxWorkspaces + ' 个）：'
    )
    const profileByName = new Map(getWorkspaceProfiles().workspaces.map((p) => [p.name, p]))
    for (const w of ws.workspaces) {
      const p = profileByName.get(w.name)
      const purpose = p && p.note ? ' · ' + truncate(p.note, 68) : ''
      lines.push('- ' + w.label + '（' + String(w.lastActivityISO || '').slice(0, 10) + ' 更新 · ' + w.files + ' 文件' + purpose + '）：' + w.path)
    }
  } else {
    lines.push('互通范围：中枢索引暂时没读到近 ' + ws.recentDays + ' 天活跃的工作区' + (ws.error ? '（' + truncate(ws.error, 120) + '）' : '') + '。')
  }
  const bits = []
  if (mem.ok) {
    bits.push('共用记忆 ' + (mem.entries || 0) + ' 条' + (mem.latestUpdatedISO ? '，最近更新 ' + String(mem.latestUpdatedISO) : ''))
  } else if (mem.error) {
    bits.push('共用记忆未就绪（' + truncate(mem.error, 100) + '）')
  }
  if (hub.running) bits.push('中枢 facts ' + (facts.count || 0) + ' 条')
  else bits.push('中枢服务暂未连接（工具会尝试拉起）')
  lines.push('记忆中枢：' + (bits.length ? bits.join('；') : '状态刷新中') + '。')
  lines.push('工具：bridge_status / bridge_workspaces / bridge_route / bridge_search / bridge_recall / bridge_remember / bridge_read / bridge_open。')
  lines.push('用法：找文件或翻旧事，先 bridge_search / bridge_recall；指令如果是在别的工作区里打的，先用 bridge_route 给一句原话认出该去哪个区，再按它给的路径执行；没查到就直说没查到，不要编造路径或日期；引用时给出路径或日期来源。')
  return lines.join('\n')
}

/* ---------- 工具 ---------- */
const TOOLS = [
  {
    name: 'bridge_status',
    description: '弧梦互通桥总览：中枢服务/文件索引、记忆中枢（共用记忆 + 中枢 facts）、近十天活跃工作区、当前人格锚点状态。',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    async execute() {
      ensureHubService()
      const hub = await refreshHubInfo()
      const mem = memoryStatus()
      state.memoryCache = { at: Date.now(), ...mem }
      if (hub.running) await refreshFacts({ importNow: true })
      const ws = getWorkspaces({ force: true })
      return {
        ok: true,
        version: VERSION,
        generatedAt: new Date().toISOString(),
        uptimeSec: Math.round((Date.now() - state.startedAt) / 1000),
        hub,
        workspaces: {
          root: ws.root,
          recentDays: ws.recentDays,
          maxWorkspaces: ws.maxWorkspaces,
          count: ws.count,
          names: ws.workspaces.map((w) => w.label),
          error: ws.error || undefined,
        },
        memory: mem,
        persona: {
          name: cfg.personaName,
          cardPath: cfg.personaCardPath,
          cardExists: exists(cfg.personaCardPath),
          chatRules: PERSONA_CHAT_FILE,
          chatRulesExists: exists(PERSONA_CHAT_FILE),
        },
        routing: {
          profiles: getWorkspaceProfiles().workspaces.length,
          notes: Object.keys(cfg.workspaceNotes || {}).length,
          aliases: Object.keys(cfg.workspaceAliases || {}).length,
        },
        tools: TOOLS.map((t) => t.name),
      }
    },
  },
  {
    name: 'bridge_workspaces',
    description: '列出近 N 天（默认 10 天）活跃的工作区：路径、用途说明、文件数、最近活动时间、主要扩展名与最近文件。这是跨工作区互通的真实范围。',
    parameters: {
      type: 'object',
      properties: {
        limit: { type: 'integer', minimum: 1, maximum: 10, description: '最多返回几个，默认全部（≤10）' },
      },
      additionalProperties: false,
    },
    async execute(args = {}) {
      const ws = getWorkspaces({ force: true, withFiles: true })
      const limit = args.limit ? clamp(args.limit, 1, 10) : ws.workspaces.length
      const profileByName = new Map(getWorkspaceProfiles().workspaces.map((p) => [p.name, p]))
      const workspaces = ws.workspaces.slice(0, limit).map((w) => ({
        ...w,
        purpose: (profileByName.get(w.name) || {}).note || '',
      }))
      return {
        ok: !ws.error,
        root: ws.root,
        recentDays: ws.recentDays,
        count: Math.min(ws.count, limit),
        totalRecent: ws.count,
        scannedAt: ws.scannedAt,
        workspaces,
        error: ws.error || undefined,
        hint: '看内容用 bridge_read；找东西用 bridge_search；指令打错工作区或不确定去哪干，用 bridge_route 认路。',
      }
    },
  },
  {
    name: 'bridge_route',
    description: '认路：给一句指令（哪怕是在别的工作区里打的），按工作区名称/别名/用途说明/路径/中枢文件索引命中，返回最可能属于哪个工作区、执行目录、样例文件和建议。只读，不动任何文件。',
    parameters: {
      type: 'object',
      properties: {
        instruction: { type: 'string', minLength: 1, maxLength: 500, description: '用户原话 / 要执行的指令' },
        limit: { type: 'integer', minimum: 1, maximum: 5, description: '候选工作区数量，默认 3' },
      },
      required: ['instruction'],
      additionalProperties: false,
    },
    async execute(args = {}) {
      const instruction = String(args.instruction || '').trim()
      if (!instruction) throw new Error('instruction 不能为空')
      const limit = clamp(Number(args.limit || 3), 1, 5)
      ensureHubService()
      const { ranked, errors } = await routeInstruction(instruction, limit)
      const profiles = getWorkspaceProfiles().workspaces
      const candidates = ranked.length
        ? ranked
        : profiles.slice(0, limit).map((p) => ({
          workspace: p.name,
          label: p.label,
          path: p.path,
          purpose: p.note,
          score: 0,
          reasons: ['没有明确命中，按最近活跃兜底'],
          sampleFiles: [],
        }))
      return {
        ok: true,
        instruction,
        usedFallback: ranked.length === 0,
        candidates,
        errors: errors.length ? errors.slice(0, 3) : undefined,
        hint: ranked.length
          ? '按第一位执行：pwsh 的 workdir 用该 path；动文件前先跟老板确认；跨区读文件用 bridge_read，检索用 bridge_search（可带 project）。'
          : '没认出明确的工作区，直接问老板要哪个，别猜着动文件。',
        note: '打分：名称/别名 40+、指令里带路径 120、用途/目录命中、中枢文件索引每条 5。',
      }
    },
  },
  {
    name: 'bridge_search',
    description: '跨工作区统一检索：按文件名/路径搜近十天工作区的真实文件索引，同时检索记忆中枢（共用记忆 + 中枢 facts）。scope=recent 只搜近十天工作区，all 搜全部已索引工作区。',
    parameters: {
      type: 'object',
      properties: {
        q: { type: 'string', minLength: 1, maxLength: 200, description: '搜索词（文件名/路径/记忆内容）' },
        limit: { type: 'integer', minimum: 1, maximum: 30, description: '每类最多返回多少条，默认 12' },
        scope: { type: 'string', enum: ['recent', 'all'], description: 'recent=只看近十天工作区（默认）；all=全部已索引工作区' },
        project: { type: 'string', maxLength: 60, description: '可选：只搜某个工作区（项目名，如 抖音直播助手）' },
      },
      required: ['q'],
      additionalProperties: false,
    },
    async execute(args = {}) {
      const q = String(args.q || '').trim()
      if (!q) throw new Error('q 不能为空')
      const limit = clamp(Number(args.limit || 12), 1, 30)
      const scope = args.scope === 'all' ? 'all' : 'recent'
      const project = String(args.project || '').trim()
      ensureHubService()
      const errors = []
      const ws = getWorkspaces()
      const recent = new Set(ws.workspaces.map((w) => w.name))
      const rootBase = path.basename(ws.root)
      let files = []
      if (await hubPing(1200)) {
        try {
          const j = await hubCall('/api/search', { q, limit: Math.max(limit * 3, 30) })
          files = (Array.isArray(j.results) ? j.results : [])
            .filter((r) => (project ? r.project === project : true))
            .filter((r) => scope === 'all' || recent.has(r.project) || r.project === rootBase)
            .slice(0, limit)
            .map((r) => ({
              name: r.name,
              path: r.path,
              project: r.project,
              size: Number(r.size) || 0,
              mtimeISO: isoShanghai(Number(r.mtime) || 0),
            }))
        } catch (e) {
          errors.push('文件索引检索失败：' + String(e && e.message || e))
        }
      } else {
        errors.push('中枢服务未连接，文件索引本次不可用')
      }
      let entries = []
      try { entries = searchMemoryEntries({ q, limit }) } catch (e) { errors.push('共用记忆检索失败：' + String(e && e.message || e)) }
      let facts = []
      if (await hubPing(900)) {
        try {
          await refreshFacts({ importNow: true, force: true })
          const j = await hubCall('/api/facts', { q, limit })
          facts = (Array.isArray(j.facts) ? j.facts : []).map((f) => ({
            date: f.date,
            source: f.source,
            kind: f.kind,
            text: truncate(String(f.text || ''), 500),
            evidence: f.evidence || '',
          }))
        } catch (e) {
          errors.push('中枢 facts 检索失败：' + String(e && e.message || e))
        }
      }
      const memory = []
      const seen = new Set()
      for (const f of facts) {
        const key = String(f.text || '').slice(0, 80)
        if (seen.has(key)) continue
        seen.add(key)
        memory.push({ from: 'facts', ...f })
        if (memory.length >= limit) break
      }
      for (const e of entries) {
        const key = String(e.content || '').slice(0, 80)
        if (seen.has(key)) continue
        seen.add(key)
        memory.push({ from: 'shared', ...e })
        if (memory.length >= limit * 2) break
      }
      return {
        ok: errors.length === 0,
        query: q,
        scope,
        project: project || undefined,
        workspaces: { count: ws.count, names: ws.workspaces.map((w) => w.label) },
        files,
        memory,
        errors: errors.length ? errors : undefined,
        note: 'files 来自中枢文件索引；scope=recent 时只保留近十天活跃工作区，project 可限定单个工作区。memory 来自记忆中枢（facts=日报/共用记忆导入，shared=共用记忆原文）。',
      }
    },
  },
  {
    name: 'bridge_recall',
    description: '记忆中枢召回：从共用记忆 shared.sqlite（原文）与中枢 facts（日报/导入事实）里查旧事、旧决定。可按关键词或日期（YYYY-MM-DD）查。',
    parameters: {
      type: 'object',
      properties: {
        q: { type: 'string', maxLength: 200, description: '关键词（可空；空则回最近记录）' },
        date: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$', description: '日期，如 2026-11-02（上海时区）' },
        limit: { type: 'integer', minimum: 1, maximum: 40, description: '最多返回多少条，默认 10' },
        includeQQ: { type: 'boolean', description: '是否包含 QQ 镜像记忆（默认 false，保护私密来源）' },
      },
      additionalProperties: false,
    },
    async execute(args = {}) {
      const q = String(args.q || '').trim()
      const date = String(args.date || '').trim()
      const limit = clamp(Number(args.limit || 10), 1, 40)
      const includeQQ = args.includeQQ === true
      const errors = []
      ensureHubService()
      let entries = []
      try {
        entries = searchMemoryEntries({ q, date, limit, includeQQ })
      } catch (e) {
        errors.push('共用记忆读取失败：' + String(e && e.message || e))
      }
      let facts = []
      if (await hubPing(1000)) {
        try {
          await refreshFacts({ importNow: true, force: true })
          if (/^\d{4}-\d{2}-\d{2}$/.test(date)) {
            facts = (await hubCall('/api/facts', { date, limit })).facts || []
          } else if (q) {
            facts = (await hubCall('/api/facts', { q, limit })).facts || []
          } else {
            const dates = (state.factsCache.byDate || []).slice(0, 2).map((d) => d.date)
            for (const d of dates) {
              if (!d) continue
              const r = await hubCall('/api/facts', { date: d, limit: Math.ceil(limit / 2) })
              facts.push(...(r.facts || []))
            }
          }
        } catch (e) {
          errors.push('中枢 facts 读取失败：' + String(e && e.message || e))
        }
      } else {
        errors.push('中枢服务未连接，facts 本次不可用')
      }
      facts = facts.map((f) => ({
        date: f.date,
        source: f.source,
        kind: f.kind,
        text: truncate(String(f.text || ''), 800),
        evidence: f.evidence || '',
      })).slice(0, limit)
      const total = entries.length + facts.length
      return {
        ok: errors.length === 0,
        query: q || undefined,
        date: date || undefined,
        entries,
        facts,
        connections: {
          sharedMemory: memoryDbExists() ? cfg.memoryDbPath : '缺失',
          hubFacts: state.hubInfo.running ? 'online' : 'offline',
          includeQQ,
        },
        errors: errors.length ? errors : undefined,
        hint: total ? '引用时给日期和来源（shared / facts）。' : '记忆中枢里没查到相关记录，直说没查到，不要编。',
      }
    },
  },
  {
    name: 'bridge_remember',
    description: '把用户明确要求记住的内容写进记忆中枢（共用记忆 shared.sqlite，与伪人插件/中枢 facts 互通）。只在老板明确说「记住」时调用，不要自己往里写。',
    parameters: {
      type: 'object',
      properties: {
        content: { type: 'string', minLength: 1, maxLength: 8000, description: '要记住的内容（第一人称/事实现状，不写凭据）' },
        kind: { type: 'string', maxLength: 40, description: '类型标签，默认 note' },
        title: { type: 'string', maxLength: 200, description: '可选标题' },
      },
      required: ['content'],
      additionalProperties: false,
    },
    async execute(args = {}) {
      const content = String(args.content || '').trim()
      if (!content) throw new Error('content 不能为空')
      const result = rememberEntry({ content, kind: args.kind || 'note', title: args.title || '' })
      ensureHubService()
      let hubImported = false
      if (await hubPing(900)) {
        try {
          await refreshFacts({ importNow: true, force: true })
          hubImported = true
        } catch { /* ignore */ }
      }
      return {
        ok: true,
        ...result,
        memoryDb: cfg.memoryDbPath,
        hubFactsImported: hubImported,
        visibleIn: ['记忆中枢共用库（伪人插件读取）', '中枢 facts', '本插件 bridge_recall'],
        note: '已写入共用记忆；只有老板明确要求时才应该调用本工具。',
      }
    },
  },
  {
    name: 'bridge_read',
    description: '读取某个已索引工作区里的文本文件（经中枢 /api/file，最多 512KB；结果按 maxChars 截断）。用于真正用上别的工作区里的信息。',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', minLength: 1, maxLength: 1000, description: '文件绝对路径（由 bridge_search 返回）' },
        maxChars: { type: 'integer', minimum: 200, maximum: 100000, description: '最多返回多少字符，默认 20000' },
      },
      required: ['path'],
      additionalProperties: false,
    },
    async execute(args = {}) {
      const fp = String(args.path || '').trim()
      if (!fp) throw new Error('path 不能为空')
      const maxChars = clamp(Number(args.maxChars || 20000), 200, 100000)
      ensureHubService()
      if (await hubPing(1200)) {
        try {
          const j = await hubCall('/api/file', { path: fp }, { timeoutMs: 6000 })
          if (j && j.ok) {
            const text = String(j.text || '')
            return { ok: true, path: fp, chars: text.length, truncated: text.length > maxChars, text: truncate(text, maxChars), source: 'hub-index' }
          }
          throw new Error(j && j.error ? j.error : '中枢拒绝读取')
        } catch (e) {
          if (!underWorkspace(fp)) throw new Error('读取失败：' + String(e && e.message || e))
        }
      }
      const abs = path.resolve(fp)
      if (!underWorkspace(abs)) throw new Error('路径不在已登记工作区内：' + abs)
      const st = fs.statSync(abs)
      if (!st.isFile()) throw new Error('不是文件：' + abs)
      if (st.size > 512 * 1024) throw new Error('文件太大（>512KB），请用 bridge_open 打开目录查看')
      const text = fs.readFileSync(abs, 'utf8')
      return { ok: true, path: abs, chars: text.length, truncated: text.length > maxChars, text: truncate(text, maxChars), source: 'direct-fs' }
    },
  },
  {
    name: 'bridge_open',
    description: '在本机资源管理器中打开工作区或中枢里的文件/目录（经中枢 /api/open，中枢不在时回退 explorer.exe）。用户自己在窗口里点文件。',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', minLength: 1, maxLength: 1000, description: '要打开的文件或目录绝对路径' },
      },
      required: ['path'],
      additionalProperties: false,
    },
    async execute(args = {}) {
      const fp = String(args.path || '').trim()
      if (!fp) throw new Error('path 不能为空')
      ensureHubService()
      if (await hubPing(1200)) {
        try {
          const j = await hubCall('/api/open', { path: fp }, { timeoutMs: 4000 })
          if (j && j.ok) return { ok: true, opened: j.opened || fp, via: 'hub' }
          throw new Error(j && j.error ? j.error : '中枢拒绝打开')
        } catch (e) {
          if (!underWorkspace(fp) && !underHubRoot(fp)) throw new Error('打开失败：' + String(e && e.message || e))
        }
      }
      const abs = path.resolve(fp)
      if (!fs.existsSync(abs)) throw new Error('路径不存在：' + abs)
      if (!underWorkspace(abs) && !underHubRoot(abs)) throw new Error('只允许打开工作区或中枢内的路径：' + abs)
      const child = spawn('explorer.exe', [abs], { detached: true, stdio: 'ignore', windowsHide: true })
      child.unref()
      return { ok: true, opened: abs, via: 'explorer' }
    },
  },
]

/* ---------- 插件入口 ---------- */
export function apply(ctx, _config = {}) {
  cfg = loadConfig()
  state.startedAt = Date.now()

  const disposers = []
  for (const tool of TOOLS) {
    const run = tool.execute
    disposers.push(ctx.tools.register({
      ...tool,
      output: JSON_OUTPUT,
      execute: async (args) => clean(await run(args || {})),
    }))
  }
  if (ctx.systemPrompt && typeof ctx.systemPrompt.section === 'function') {
    disposers.push(ctx.systemPrompt.section({
      name: 'arc-bridge-persona',
      order: 860,
      text: () => {
        try { return buildPersonaText() } catch { return '' }
      },
    }))
    disposers.push(ctx.systemPrompt.section({
      name: 'arc-bridge-context',
      order: 856,
      text: () => {
        try { return buildBridgeContext() } catch { return '' }
      },
    }))
  }

  const cleanup = () => {
    for (const dispose of disposers) {
      try { dispose && dispose() } catch { /* ignore */ }
    }
    closeHubDb()
  }

  if (typeof ctx.effect === 'function') {
    ctx.effect(() => {
      cacheRefresh().catch(() => {})
      const timer = setInterval(() => { cacheRefresh().catch(() => {}) }, 60000)
      if (timer.unref) timer.unref()
      return () => {
        clearInterval(timer)
        cleanup()
      }
    })
  } else {
    cacheRefresh().catch(() => {})
  }
}
