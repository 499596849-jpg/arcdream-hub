import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

/** 一条鱼在插件里的本地档案 */
export function makeFishRecord(partial = {}) {
  return {
    id: '',
    code: '',
    token: '',
    name: '',
    emoji: '🐟',
    color: '',
    persona: '',
    boundSessionId: '',
    enabled: true,
    provider: '',
    model: '',
    journalCursor: 0,
    deliveredSeq: 0,
    journalTail: [],
    ...partial,
  }
}

export const DEFAULT_SETTINGS = {
  serverUrl: '',
  enabled: true,
  quietStart: 0,
  quietEnd: 8,
  provider: '',
  model: '',
  maxAnswersPerHour: 80,
  fishes: [],
}

/** 把 v1 的单鱼设置迁成 v2 的多鱼设置 */
export function migrateSettings(saved = {}) {
  if (Array.isArray(saved.fishes)) {
    return { ...DEFAULT_SETTINGS, ...saved, fishes: saved.fishes.map((fish) => makeFishRecord(fish)) }
  }
  const settings = { ...DEFAULT_SETTINGS }
  for (const key of ['serverUrl', 'enabled', 'quietStart', 'quietEnd', 'provider', 'model', 'maxAnswersPerHour']) {
    if (saved[key] !== undefined) settings[key] = saved[key]
  }
  if (saved.token || saved.code) {
    settings.fishes = [
      makeFishRecord({
        code: saved.code || '',
        token: saved.token || '',
        name: saved.fishName || '',
        persona: saved.persona || '',
        boundSessionId: saved.boundSessionId || '',
        journalCursor: saved.journalCursor || 0,
        deliveredSeq: saved.deliveredSeq || 0,
        journalTail: Array.isArray(saved.journalTail) ? saved.journalTail : [],
      }),
    ]
  }
  return settings
}

export function settingsPath() {
  const home = process.env.DSH_HOME || path.join(os.homedir(), '.dsh')
  return path.join(home, 'arc-town', 'settings.json')
}

export function loadSettings() {
  let saved = {}
  try {
    const file = settingsPath()
    if (fs.existsSync(file)) saved = JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    saved = {}
  }
  const settings = migrateSettings(saved)
  if (!Array.isArray(settings.fishes)) settings.fishes = []
  return settings
}

let saveTimer = null
let pending = null

export function saveSettings(settings, { immediate = false } = {}) {
  pending = settings
  if (immediate) {
    if (saveTimer) {
      clearTimeout(saveTimer)
      saveTimer = null
    }
    writeNow()
    return
  }
  if (saveTimer) return
  saveTimer = setTimeout(() => {
    saveTimer = null
    writeNow()
  }, 500)
  if (typeof saveTimer.unref === 'function') saveTimer.unref()
}

function writeNow() {
  if (!pending) return
  try {
    const file = settingsPath()
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, JSON.stringify(pending, null, 2), 'utf8')
  } catch (error) {
    console.error('[arc-town] 保存设置失败:', error.message)
  }
}
