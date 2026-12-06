/**
 * 小镇 ↔ 抖音 记忆互通（读共用记忆 + 日记回写）
 *
 * 背景：dsh-arc-town 的鱼回合由本插件自己拼 prompt、直接调模型，不经过
 * dsh-arc-bridge 的工具，所以桥的 bridge_recall 管不到这里。这里直接读写
 * 伪人插件共用的记忆库（shared.sqlite），让鱼在小镇里也能记得抖音那边的事，
 * 并把她在小镇写的日记写回去，抖音侧（douyin_recall / 中枢）能看到。
 *
 * 只依赖 node 内置模块；宿主 Node 24 自带 node:sqlite。
 */
import fs from 'node:fs'
import { DatabaseSync } from 'node:sqlite'

export const DEFAULT_SHARED_MEMORY_DB = process.env.ARC_TOWN_SHARED_MEMORY_DB || ''
const DIGEST_TTL_MS = 30 * 1000
const MAX_ENTRIES = 18
const MAX_ENTRY_CHARS = 130
const MAX_TOTAL_CHARS = 1800

let cache = { at: 0, text: '' }

/** 环境变量可覆盖（测试/换机用） */
export function sharedMemoryPath() {
  const p = String(process.env.ARC_TOWN_SHARED_MEMORY_DB || DEFAULT_SHARED_MEMORY_DB).trim()
  return p
}

/** 需要注入给鱼的记忆类型（排除纯视频观察/小镇自身回灌/QQ 原话，太吵且会污染归属） */
const SKIP_KINDS = new Set(['video', 'town-diary', 'town-note', 'qq-chat'])
const TOWN_SOURCES = new Set(['arc-town', 'dsh-arc-town'])

/**
 * 按鱼的共享设置注入/回写共用记忆：小鱼/小鱼/助手。
 * 另一条鱼是另一个角色，不能串记忆。
 */
export function shouldShareDouyinMemory(fish) {
  // 只给小鱼（固定鱼 ID）注入抖音共用记忆，其它鱼一律不给。
  return !!fish && fish.sharedMemory !== false
}

function openReadonly() {
  const file = sharedMemoryPath()
  if (!fs.existsSync(file)) return null
  const db = new DatabaseSync(file, { readOnly: true })
  db.exec('PRAGMA busy_timeout=2000')
  return db
}

/**
 * 生成一段紧凑的「共用记忆摘要」，给鱼的回合提示词用。
 * 读不到/没记忆时返回空字符串，不影响小镇正常跑。
 */
export function readMemoryDigest({ force = false, maxEntries = MAX_ENTRIES, maxChars = MAX_TOTAL_CHARS } = {}) {
  const now = Date.now()
  if (!force && cache.text && now - cache.at < DIGEST_TTL_MS) return cache.text
  let text = ''
  let db = null
  try {
    db = openReadonly()
    if (!db) {
      cache = { at: now, text: '' }
      return ''
    }
    // 与互通桥同一份库：抖音观察（video）太吵、小镇自身（town-*）不回灌、QQ 原话不注入；
    // 其余来源（persona-note / 桥的 note / QQ 摘要 qq-note 等）都是一条鱼的记忆，正常给。
    const rows = db.prepare(
      "SELECT kind, title, content, source, updated_at FROM memory_entries WHERE COALESCE(kind,'') NOT IN ('video','town-diary','town-note','qq-chat') ORDER BY updated_at DESC, id DESC LIMIT 100"
    ).all()
    const lines = []
    const seen = new Set()
    for (const row of rows) {
      const kind = String(row.kind || '').trim()
      if (SKIP_KINDS.has(kind)) continue
      // 小镇扮演记忆不是本窗经历，绝不注入主窗人格
      if (TOWN_SOURCES.has(String(row.source || '').trim())) continue
      const title = String(row.title || '')
      if (/^小镇日记|小镇记忆|弧梦小镇/.test(title)) continue
      const content = String(row.content || '').replace(/\s+/g, ' ').trim()
      if (!content) continue
      // 旧数据没有 source 时，用小镇日记的首段标题和场景词兜底识别
      if (/^【(上午|下午|晚上|总结)】/.test(content) && /小镇|牌桌|码头|另一条鱼/.test(content)) continue
      const key = content.slice(0, 60)
      if (seen.has(key)) continue
      seen.add(key)
      lines.push(`- [${kind || '记忆'}] ${content.slice(0, MAX_ENTRY_CHARS)}`)
      if (lines.length >= maxEntries) break
    }
    if (lines.length) {
      text = [
        '【你和抖音那边共用的记忆（真实记忆库，不是小镇传闻）】',
        '以下是你本人在抖音那边记得的事；聊天或写日记时可以自然用上，别人问起就说记得，但不要编记忆里没有的细节。',
        ...lines,
      ].join('\n').slice(0, maxChars)
    }
  } catch {
    text = ''
  } finally {
    try { db && db.close() } catch { /* ignore */ }
  }
  cache = { at: now, text }
  return text
}

/**
 * 小镇日记写回共用记忆库：抖音侧 douyin_recall / 中枢 / 互通桥 / 弧梦鱼人插件都能看到。
 * 只写非视频 kind（town-diary），不碰视频观察；external_key 去重，同一天同一段不会重复写。
 */
export function rememberTownDiary({ fishName = '鱼', text = '', date = '' } = {}) {
  const content = String(text || '').replace(/\s+/g, ' ').trim()
  if (!content) return { ok: false, error: '日记内容为空' }
  const file = sharedMemoryPath()
  if (!fs.existsSync(file)) return { ok: false, error: '共用记忆库不存在：' + file }
  const day = String(date || '').trim() || new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10)
  const name = String(fishName || '鱼').trim().slice(0, 40) || '鱼'
  const externalKey = 'arc-town:diary:' + day + ':' + name + ':' + content.slice(0, 24)
  const now = Date.now()
  let db = null
  try {
    db = new DatabaseSync(file)
    db.exec('PRAGMA busy_timeout=3000')
    const existing = db.prepare('SELECT id FROM memory_entries WHERE external_key = ?').get(externalKey)
    if (existing) return { ok: true, id: Number(existing.id), duplicate: true, isolated: false }
    db.exec('BEGIN IMMEDIATE')
    try {
      const result = db.prepare(
        'INSERT INTO memory_entries(kind,content,source,sources_json,title,metadata_json,created_at,updated_at,origin,status,external_key) ' +
        'VALUES (?,?,?,?,?,?,?,?,?,?,?)'
      ).run('town-diary', content, 'arc-town', '["arc-town"]', '小镇日记 ' + day + ' · ' + name, JSON.stringify({ scene: 'town', fish: name, date: day }), now, now, 'video', 'recorded-note', externalKey)
      db.exec('COMMIT')
      return { ok: true, id: Number(result.lastInsertRowid), duplicate: false, isolated: false, key: externalKey }
    } catch (error) {
      try { db.exec('ROLLBACK') } catch { /* ignore */ }
      throw error
    }
  } catch (error) {
    return { ok: false, error: String((error && error.message) || error) }
  } finally {
    try { db && db.close() } catch { /* ignore */ }
  }
}
