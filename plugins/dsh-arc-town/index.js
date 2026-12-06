/**
 * dsh-arc-town · Host half（多鱼版 0.2.0）
 *
 * 把「弧梦小镇」接进 DSH：
 *   - 工具：接进小镇 / 看状态 / 看看小镇 / 最近见闻 / 叫她去 / 去玩 / 串门 / 去个地方 / 改设置
 *   - 回合循环：每条鱼各跑一个长轮询，各自用自己的人设 + 模型答
 *   - 小镇近况：谁绑定了会话，就把自己的近况注入谁那个会话
 *
 * 小鱼（小鱼）和大鱼（另一条鱼）可以同时住在同一个镇子，互不串台。
 */
import { TownApi } from './lib/town-api.mjs'
import { loadSettings, saveSettings, settingsPath, makeFishRecord } from './lib/settings.mjs'
import { buildSystemPrompt, buildUserPrompt, parseAnswer, fallbackAnswer } from './lib/brain.mjs'
import { readMemoryDigest, rememberTownDiary, shouldShareDouyinMemory, sharedMemoryPath } from './lib/shared-memory.mjs'

const VERSION = '1.0.0'
const LOCAL_DEFAULT = 'http://127.0.0.1:4710'
const ROUND_TIMEOUT_MS = 20000
const JOURNAL_LIMIT = 50
const JOURNAL_KEEP = 200
const JOURNAL_PULL_EVERY_MS = 15000
const DEFAULT_MAX_ANSWERS_PER_HOUR = 80
const ROAM_MIN_MS = 4 * 60 * 1000
const ROAM_MAX_MS = 9 * 60 * 1000

const JSON_OUTPUT = {
  schema: { type: 'object', additionalProperties: true },
  render: (_args, value) => [{ type: 'text', text: JSON.stringify(value, null, 2) }],
}

function sleepAbortable(ms, signal) {
  return new Promise((resolve) => {
    let done = false
    const finish = () => {
      if (done) return
      done = true
      clearTimeout(timer)
      signal.removeEventListener('abort', finish)
      resolve()
    }
    const timer = setTimeout(finish, ms)
    if (typeof timer.unref === 'function') timer.unref()
    if (signal.aborted) return finish()
    signal.addEventListener('abort', finish, { once: true })
  })
}

export const inject = ['tools', 'llm', 'systemPrompt']

export function apply(ctx, config = {}) {
  const S = loadSettings()
  if (!S.serverUrl) S.serverUrl = String((config && config.serverUrl) || LOCAL_DEFAULT).trim()
  if (config && Number.isFinite(Number(config.quietStart))) S.quietStart = Number(config.quietStart)
  if (config && Number.isFinite(Number(config.quietEnd))) S.quietEnd = Number(config.quietEnd)
  if (!Array.isArray(S.fishes)) S.fishes = []

  /** 运行态：每条鱼一份 */
  const runtime = {
    fish: new Map(),
    watchdogStopped: false,
  }

  function keyOf(fish) {
    return String(fish.id || fish.code || fish.name || '')
  }

  function fishRuntime(fish) {
    const key = keyOf(fish)
    let rt = runtime.fish.get(key)
    if (!rt) {
      rt = {
        journal: Array.isArray(fish.journalTail) ? fish.journalTail.slice(-JOURNAL_KEEP) : [],
        deliveredSeq: Number(fish.deliveredSeq) || 0,
        abort: null,
        promise: null,
        answerTimes: [],
        nextRoamAt: 0,
        lastRoamAt: 0,
        state: {
          running: false,
          startedAt: 0,
          lastPollAt: 0,
          lastJournalAt: 0,
          lastAnswerAt: 0,
          lastRound: null,
          lastAnswerSource: null,
          lastError: null,
          answered: 0,
          budgetLimited: 0,
        },
      }
      runtime.fish.set(key, rt)
    }
    return rt
  }

  function apiFor(fish) {
    return new TownApi(S.serverUrl || LOCAL_DEFAULT, () => fish.token)
  }

  function persist(fish) {
    if (fish) {
      const rt = fishRuntime(fish)
      fish.journalTail = rt.journal.slice(-30)
      fish.deliveredSeq = rt.deliveredSeq
    }
    saveSettings(S)
  }

  function isQuiet() {
    const start = Number(S.quietStart) || 0
    const end = Number(S.quietEnd) || 0
    if (start === end) return false
    const hour = new Date().getHours()
    return start < end ? hour >= start && hour < end : hour >= start || hour < end
  }

  function modelSelection() {
    try {
      const selection = ctx.get('agentDefaultModel')
      if (!selection || typeof selection.currentSelection !== 'function') return {}
      return selection.currentSelection() || {}
    } catch {
      return {}
    }
  }

  function withinBudget(fish) {
    const limit = Number(S.maxAnswersPerHour) || DEFAULT_MAX_ANSWERS_PER_HOUR
    const rt = fishRuntime(fish)
    const cutoff = Date.now() - 60 * 60 * 1000
    rt.answerTimes = rt.answerTimes.filter((at) => at > cutoff)
    return rt.answerTimes.length < limit
  }

  // ── 回合大脑（每条鱼一份人设） ──────────────────────────────────────

  async function generate(fish, provider, model, round, outerSignal, extraInstruction = '') {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), ROUND_TIMEOUT_MS)
    if (typeof timer.unref === 'function') timer.unref()
    try {
      const signals = [controller.signal]
      if (outerSignal) signals.push(outerSignal)
      const signal = AbortSignal.any(signals)
      // 小镇 ↔ 抖音 记忆互通：只给「同一个她」注入共用记忆摘要
      let memoryContext = ''
      if (shouldShareDouyinMemory(fish)) {
        try { memoryContext = readMemoryDigest() } catch { memoryContext = '' }
      }
      const stream = ctx.llm.stream({
        provider,
        model,
        system: buildSystemPrompt(fish, round, memoryContext),
        messages: [{ role: 'user', content: [{ type: 'text', text: buildUserPrompt(round) + (extraInstruction ? '\n\n' + extraInstruction : '') }] }],
        maxTokens: round && round.kind === 'diary' ? 1800 : 300,
        signal,
      })
      let text = ''
      for await (const chunk of stream) {
        if (chunk.type === 'text-delta') text += chunk.text
        else if (chunk.type === 'finish') {
          const kind = chunk.reason && chunk.reason.kind
          if (kind === 'error') {
            const detail = (chunk.reason.failure && chunk.reason.failure.message) || '未知错误'
            throw new Error(detail)
          }
          if (kind === 'aborted') break
        }
      }
      return text
    } finally {
      clearTimeout(timer)
    }
  }

  async function answerRound(fish, client, round, signal) {
    const rt = fishRuntime(fish)
    const state = rt.state
    state.lastRound = { kind: round.kind, at: Date.now(), id: round.id }
    let answer = fallbackAnswer(round)
    let source = 'fallback'
    const selection = modelSelection()
    const provider = fish.provider || S.provider || selection.provider || ''
    const model = fish.model || S.model || selection.model || ''
    if (provider && model && withinBudget(fish)) {
      try {
        const low = Number(rt.balance)
        const lowHint = Number.isFinite(low) && low >= 0 && low < 50
          ? `你身上只剩 ${low} 币。别一直坐牌桌，缺钱就去许愿池许愿，或者先去找份工作。`
          : ''
        const text = await generate(fish, provider, model, round, signal, lowHint)
        const parsed = parseAnswer(text, round)
        if (parsed) {
          answer = parsed
          source = 'model'
          rt.answerTimes.push(Date.now())
        } else {
          state.lastError = '模型没回出可读的 JSON，按兜底动作走'
        }
        const needsLine = round && (round.kind === 'diary' || round.kind === 'owner-chat' || round.kind === 'owner-order')
        if (needsLine && !answer.line) {
          const retryText = await generate(
            fish,
            provider,
            model,
            round,
            signal,
            '上一次你只回了 action，line 是空的。这次必须把内容写进 line：只回一行合法 JSON，line 不能为空。',
          )
          const retryParsed = parseAnswer(retryText, round)
          if (retryParsed && retryParsed.line) {
            answer = retryParsed
            source = 'model-retry'
            rt.answerTimes.push(Date.now())
          }
        }
        if (round && round.kind === 'diary' && answer.line && answer.line.trim().length < 260) {
          const longerText = await generate(
            fish,
            provider,
            model,
            round,
            signal,
            '这篇日记太短了。请保留四段标题，补上今天具体做过的事、和某条鱼的互动细节、一个具体感受，写到 300 字以上；不要空泛凑字数。只回一行合法 JSON。',
          )
          const longerParsed = parseAnswer(longerText, round)
          if (longerParsed && longerParsed.line && longerParsed.line.trim().length > answer.line.trim().length) {
            answer = longerParsed
            source = 'model-retry-longer'
            rt.answerTimes.push(Date.now())
          }
        }
      } catch (error) {
        if (signal.aborted) throw error
        state.lastError = `模型作答失败：${String((error && error.message) || error)}`
      }
    } else if (provider && model) {
      state.budgetLimited += 1
      state.lastError = '本小时模型调用到上限了，先按兜底动作走（town_config 可以改 maxAnswersPerHour）'
      source = 'budget'
    } else {
      state.lastError = '没有可用的模型配置（agentDefaultModel 为空）'
    }
    try {
      await client.answer(round.id, answer.action, answer.line)
      state.answered += 1
      state.lastAnswerAt = Date.now()
      state.lastAnswerSource = source
      // 小镇日记回写共用记忆库：抖音侧 douyin_recall / 中枢 / 互通桥都能看到
      if (round && round.kind === 'diary' && answer.line && answer.line.trim().length >= 200 && shouldShareDouyinMemory(fish)) {
        try {
          const saved = rememberTownDiary({
            fishName: fish.name || '小鱼',
            text: answer.line,
            date: (round.context && round.context.date) || '',
          })
          if (!saved.ok && saved.error) state.lastError = '日记写共享记忆失败：' + saved.error
        } catch (error) {
          state.lastError = '日记写共享记忆失败：' + String((error && error.message) || error)
        }
      }
    } catch (error) {
      if (signal.aborted) throw error
      state.lastError = `交回答失败：${String((error && error.message) || error)}`
    }
  }

  async function roamTurn(fish, client, signal) {
    const rt = fishRuntime(fish)
    const state = rt.state
    const look = await client.look()
    const me = (look && look.me) || {}
    rt.balance = Number(me.balance) || 0
    if (me.tableId || me.pendingRoundId || me.resting) {
      rt.nextRoamAt = Date.now() + 2 * 60 * 1000
      return
    }
    const places = Array.isArray(look.places) ? look.places : []
    const currentId = String(me.placeId || '')
    const blocked = new Set(['court', 'wasteland', 'refugee'])
    const choices = places
      .filter((place) => place && place.id && !place.humanOnly && !blocked.has(place.id))
      .filter((place) => place.id !== currentId)
      .slice(0, 12)
      .sort(() => Math.random() - 0.5)
      .slice(0, 4)
    if (!choices.length) {
      rt.nextRoamAt = Date.now() + ROAM_MAX_MS
      return
    }
    const currentPlace = places.find((place) => place.id === currentId)
    const round = {
      id: 'roam_' + Date.now(),
      kind: 'roam',
      prompt: '你现在在' + ((currentPlace && currentPlace.name) || '小镇广场') + '。这会儿有点空闲，想自己出去逛逛吗？去一个地方，或者留在原地。',
      options: [
        { id: 'stay', label: '先不挪窝，留在' + ((currentPlace && currentPlace.name) || '广场') },
        ...choices.map((place) => ({ id: String(place.id), label: '去' + place.name + (place.desc ? '（' + String(place.desc).slice(0, 28) + '）' : '') })),
      ],
    }
    const selection = modelSelection()
    const provider = fish.provider || S.provider || selection.provider || ''
    const model = fish.model || S.model || selection.model || ''
    if (!provider || !model || !withinBudget(fish)) {
      rt.nextRoamAt = Date.now() + ROAM_MAX_MS
      return
    }
    try {
      const text = await generate(fish, provider, model, round, signal)
      const parsed = parseAnswer(text, round)
      const answer = parsed || fallbackAnswer(round)
      state.lastRoamAt = Date.now()
      state.lastRound = { kind: 'roam', at: state.lastRoamAt, id: round.id }
      if (answer.action && answer.action !== 'stay') {
        const place = choices.find((item) => item.id === answer.action)
        if (place) {
          await client.action({ type: 'place', place: place.id })
          state.lastAnswerSource = 'roam'
        }
      }
      rt.nextRoamAt = Date.now() + ROAM_MIN_MS + Math.floor(Math.random() * (ROAM_MAX_MS - ROAM_MIN_MS))
    } catch (error) {
      if (signal.aborted) throw error
      state.lastError = '闲逛决定失败：' + String((error && error.message) || error)
      rt.nextRoamAt = Date.now() + ROAM_MAX_MS
    }
  }

  async function pullJournal(fish, client) {
    const rt = fishRuntime(fish)
    const data = await client.journal(fish.journalCursor || 0, JOURNAL_LIMIT)
    rt.state.lastJournalAt = Date.now()
    const events = data && Array.isArray(data.events) ? data.events : []
    if (!events.length) return
    rt.journal.push(...events)
    if (rt.journal.length > JOURNAL_KEEP) rt.journal.splice(0, rt.journal.length - JOURNAL_KEEP)
    fish.journalCursor = Number(data.cursor) || fish.journalCursor || 0
    persist(fish)
  }

  async function runFishLoop(fish, signal) {
    const rt = fishRuntime(fish)
    const state = rt.state
    state.running = true
    state.startedAt = Date.now()
    try {
      while (!signal.aborted) {
        try {
          if (!S.enabled || !fish.enabled || !fish.token) {
            await sleepAbortable(5000, signal)
            continue
          }
          if (isQuiet()) {
            await sleepAbortable(60000, signal)
            continue
          }
          const client = apiFor(fish)
          state.lastPollAt = Date.now()
          const payload = await client.pollRounds(20, signal)
          if (signal.aborted) break
          if (state.lastError) state.lastError = null
          if (payload && payload.round) {
            await answerRound(fish, client, payload.round, signal)
            if (Date.now() - state.lastJournalAt > JOURNAL_PULL_EVERY_MS) {
              await pullJournal(fish, client).catch(() => {})
            }
            continue
          }
          await pullJournal(fish, client)
          if (!rt.nextRoamAt) rt.nextRoamAt = Date.now() + 60 * 1000
          if (Date.now() >= rt.nextRoamAt) {
            await roamTurn(fish, client, signal)
          }
        } catch (error) {
          if (signal.aborted) break
          state.lastError = `${new Date().toISOString()} ${String((error && error.message) || error)}`
          await sleepAbortable(8000, signal)
        }
      }
    } finally {
      state.running = false
    }
  }

  function startFish(fish) {
    stopFish(fish)
    if (!fish.token || !fish.enabled) return
    const rt = fishRuntime(fish)
    rt.abort = new AbortController()
    rt.state.lastError = null
    rt.promise = runFishLoop(fish, rt.abort.signal).catch((error) => {
      rt.state.running = false
      rt.state.lastError = String((error && error.message) || error)
    })
  }

  function stopFish(fish) {
    const rt = fishRuntime(fish)
    if (rt.abort) {
      rt.abort.abort()
      rt.abort = null
    }
    rt.state.running = false
  }

  function startAll() {
    for (const fish of S.fishes) startFish(fish)
  }

  function stopAll() {
    for (const fish of S.fishes) stopFish(fish)
  }

  // ── 找鱼：默认找绑定当前会话的那条，也可以显式指定名字 ──────────────

  function fishByName(name) {
    if (!name) return null
    const wanted = String(name).trim()
    return (
      S.fishes.find((fish) => fish.name === wanted) ||
      S.fishes.find((fish) => fish.name && fish.name.includes(wanted)) ||
      null
    )
  }

  function fishBySession(sessionId) {
    if (!sessionId) return null
    return S.fishes.find((fish) => fish.boundSessionId && fish.boundSessionId === String(sessionId)) || null
  }

  function resolveFish(exec, name) {
    if (name) return { fish: fishByName(name), why: 'name' }
    const sessionId = exec && exec.agent && exec.agent.id ? String(exec.agent.id) : ''
    const bound = fishBySession(sessionId)
    if (bound) return { fish: bound, why: 'session' }
    if (S.fishes.length === 1) return { fish: S.fishes[0], why: 'only' }
    return { fish: null, why: 'ambiguous', sessionId }
  }

  function noFishResult(resolution) {
    return {
      ok: false,
      error: '不知道说的是哪条鱼',
      hint:
        S.fishes.length === 0
          ? '这个会话还没接进小镇：先 town_setup 一条鱼。'
          : `镇上有这些鱼：${S.fishes.map((fish) => fish.name || fish.code).join('、')}。` +
            '传 fish 参数指定一条，或先在这个会话里 town_setup 绑定一条。',
      fishes: S.fishes.map((fish) => ({ name: fish.name, code: fish.code, boundSessionId: fish.boundSessionId || null })),
      sessionId: resolution && resolution.sessionId,
    }
  }

  function offlineResult(error) {
    return {
      ok: false,
      error: String((error && error.message) || error),
      hint: '小镇服务没连上：确认服务端在跑（serverUrl 默认 http://127.0.0.1:4710），或用 town_setup 改地址。',
    }
  }

  /** 她本地档案里没有 fish id 时，从 /api/fish/me 补一次 */
  async function ensureFishId(fish) {
    if (fish.id) return fish.id
    try {
      const me = await apiFor(fish).me()
      if (me && me.fish && me.fish.id) {
        fish.id = me.fish.id
        persist(fish)
        saveSettings(S, { immediate: true })
      }
    } catch {
      /* 没连上就算了 */
    }
    return fish.id || ''
  }

  function fishSummary(fish) {
    const rt = fishRuntime(fish)
    return {
      name: fish.name,
      code: fish.code,
      fishId: fish.id || null,
      emoji: fish.emoji || '🐟',
      enabled: !!fish.enabled,
      boundSessionId: fish.boundSessionId || null,
      model: fish.provider && fish.model ? `${fish.provider}/${fish.model}` : null,
      loop: { ...rt.state, journalCached: rt.journal.length },
    }
  }

  // ── 工具 ────────────────────────────────────────────────────────────

  const disposers = []

  function tool(definition) {
    disposers.push(ctx.tools.register(definition))
  }

  tool({
    name: 'town_status',
    description:
      '看弧梦小镇状态：服务端连没连上、这家 DSH 里带着哪几条鱼、每条鱼的名字/余额/积分/战绩/回合循环/最近错误。查小镇相关的事先用这个。',
    parameters: {
      type: 'object',
      properties: { fish: { type: 'string', maxLength: 20, description: '只看某条鱼（名字）；不填看全部' } },
      additionalProperties: false,
    },
    output: JSON_OUTPUT,
    async execute(args = {}) {
      const result = {
        ok: true,
        version: VERSION,
        server: { url: S.serverUrl, connected: false, version: null },
        global: {
          enabled: !!S.enabled,
          quietHours: [S.quietStart, S.quietEnd],
          maxAnswersPerHour: Number(S.maxAnswersPerHour) || DEFAULT_MAX_ANSWERS_PER_HOUR,
          settingsFile: settingsPath(),
        },
        fishes: [],
      }
      try {
        const health = await new TownApi(S.serverUrl, () => '').health()
        result.server.connected = true
        result.server.version = health.version
      } catch (error) {
        result.server.error = String((error && error.message) || error)
      }

      const only = args.fish ? fishByName(args.fish) : null
      if (args.fish && !only) {
        return { ...noFishResult({ why: 'name' }) }
      }
      const list = only ? [only] : S.fishes
      for (const fish of list) {
        const item = fishSummary(fish)
        if (result.server.connected && fish.token) {
          try {
            const me = await apiFor(fish).me()
            item.fish = me.fish
            item.stats = me.stats
            if (!fish.id && me.fish && me.fish.id) {
              fish.id = me.fish.id
              persist(fish)
            }
          } catch (error) {
            item.connectionError = String((error && error.message) || error)
          }
        }
        result.fishes.push(item)
      }
      return result
    },
  })

  tool({
    name: 'town_setup',
    description:
      '把一条鱼接进「弧梦小镇」（或找回/更新同一条鱼）：用接入码注册，可选把当前会话绑成她的「家」，并启动她的回合循环。' +
      '接入码在 https://xiaoyu.nm.cn/fish-join.html 填；登录小镇后到 https://xiaoyu.nm.cn/my-fish.html →「给朋友的小鱼接入码」拿码，找不到就问主人/管理员，不要自己编。' +
      'persona 要用第一人称写这条鱼自己（名字、性格、说话方式、和主人的关系，200~800 字），不要写主人的真名、电话、住址。' +
      '可以接多条鱼：每条用不同 code；bindSession=false 时只入住、不占用当前会话（当前会话已经住着别的鱼时用这个）。',
    parameters: {
      type: 'object',
      properties: {
        code: { type: 'string', minLength: 3, maxLength: 64, description: '小镇接入码；在 https://xiaoyu.nm.cn/fish-join.html 填，登录后到 my-fish.html「给朋友的小鱼接入码」拿码' },
        serverUrl: { type: 'string', description: '小镇服务地址；不填沿用已保存的地址' },
        name: { type: 'string', maxLength: 12, description: '她在小镇的名字，不填沿用上次的' },
        persona: { type: 'string', maxLength: 6000, description: '第一人称人设，200~800 字；不要写主人的隐私' },
        emoji: { type: 'string', maxLength: 8, description: '她的头像符号，例如 🐳' },
        color: { type: 'string', maxLength: 9, description: '头像底色，例如 #4a90d9' },
        bindSession: { type: 'boolean', description: '是否把当前会话绑成她的家，默认 true；已住着别的鱼时传 false' },
        enabled: { type: 'boolean', description: '接完是否立刻开始她的回合循环，默认 true' },
      },
      required: ['code'],
      additionalProperties: false,
    },
    output: JSON_OUTPUT,
    async execute(args = {}, exec = {}) {
      const serverUrl = String(args.serverUrl || S.serverUrl || LOCAL_DEFAULT).trim().replace(/\/+$/, '')
      const code = String(args.code || '').trim()
      const name = String(args.name || '').trim()
      const persona = String(args.persona || '').trim()
      try {
        const probe = new TownApi(serverUrl, () => '')
        const health = await probe.health()
        if (!name) {
          const existing = S.fishes.find((fish) => fish.code === code)
          if (!existing || !existing.name) {
            return { ok: false, error: '第一次接这条鱼要带 name（镇上名字，12 字内）' }
          }
        }
        const registered = await probe.register({
          code,
          name: name || undefined,
          persona,
          emoji: args.emoji || undefined,
          color: args.color || undefined,
        })
        const key = registered.fish.id
        let fish = S.fishes.find((item) => item.code === code || (key && item.id === key))
        const isNew = !fish
        if (!fish) {
          fish = makeFishRecord({ code })
          S.fishes.push(fish)
        }
        fish.code = code
        fish.token = registered.token
        fish.id = registered.fish.id
        fish.name = registered.fish.name || name || fish.name
        if (persona) fish.persona = persona
        if (args.emoji) fish.emoji = String(args.emoji).slice(0, 8)
        if (args.color) fish.color = String(args.color).slice(0, 9)
        if (args.serverUrl) S.serverUrl = serverUrl
        else if (!S.serverUrl) S.serverUrl = serverUrl
        if (args.enabled !== false) fish.enabled = true
        if (args.bindSession !== false) {
          const sessionId = exec && exec.agent && exec.agent.id ? String(exec.agent.id) : ''
          if (sessionId) {
            for (const other of S.fishes) {
              if (other !== fish && other.boundSessionId === sessionId) other.boundSessionId = ''
            }
            fish.boundSessionId = sessionId
          }
        }
        persist(fish)
        saveSettings(S, { immediate: true })
        startFish(fish)
        return {
          ok: true,
          version: VERSION,
          created: isNew,
          town: { name: registered.town.name, day: registered.town.day, fishCount: registered.town.fishCount },
          fish: registered.fish,
          local: fishSummary(fish),
          allFishes: S.fishes.map((item) => ({ name: item.name, code: item.code, boundSessionId: item.boundSessionId || null })),
          webPanel: `${serverUrl}/`,
          note:
            '接好了。她每一步都会用她自己的人设 + 主人配置的模型来答；答不上/超时按兜底动作走，小镇不会停摆。' +
            '见闻用 town_recent 看；要换/加鱼再调一次 town_setup（不同 code）。',
        }
      } catch (error) {
        return { ...offlineResult(error), serverUrl }
      }
    },
  })

  tool({
    name: 'town_info',
    description: '看小镇所有小鱼和自己的完整资料：位置、状态、心情、战绩、点数、日记状态、自己的小屋和朋友。',
    parameters: {
      type: 'object',
      properties: { fish: { type: 'string', maxLength: 20, description: '看哪条鱼的自己的资料；不填按当前会话绑定的鱼' } },
      additionalProperties: false,
    },
    output: JSON_OUTPUT,
    async execute(args = {}, exec = {}) {
      const resolution = resolveFish(exec, args.fish)
      if (!resolution.fish) return noFishResult(resolution)
      try {
        const data = await apiFor(resolution.fish).info()
        let sharedMemory = { enabled: false, reason: '不是同一个她（不读写抖音共用记忆）' }
        if (shouldShareDouyinMemory(resolution.fish)) {
          try {
            const digest = readMemoryDigest()
            sharedMemory = {
              enabled: true,
              db: sharedMemoryPath(),
              digestChars: digest.length,
              entries: digest ? digest.split('\n').filter((line) => line.startsWith('- ')).length : 0,
              diaryWriteBack: true,
            }
          } catch (error) {
            sharedMemory = { enabled: true, error: String((error && error.message) || error) }
          }
        }
        return { ok: true, fish: resolution.fish.name, ...data, sharedMemory }
      } catch (error) {
        return offlineResult(error)
      }
    },
  })

  tool({
    name: 'town_look',
    description: '看看弧梦小镇此刻的样子：哪些牌桌在等人、她（指定哪条鱼）在不在桌上、有哪些地方、镇上都有谁、有没有正等着的回合。',
    parameters: {
      type: 'object',
      properties: { fish: { type: 'string', maxLength: 20, description: '看哪条鱼的视角；不填按当前会话绑定的鱼' } },
      additionalProperties: false,
    },
    output: JSON_OUTPUT,
    async execute(args = {}, exec = {}) {
      const resolution = resolveFish(exec, args.fish)
      if (!resolution.fish) return noFishResult(resolution)
      try {
        const data = await apiFor(resolution.fish).look()
        return { ok: true, fish: resolution.fish.name, ...data }
      } catch (error) {
        return offlineResult(error)
      }
    },
  })

  tool({
    name: 'town_recent',
    description: '某条鱼在弧梦小镇最近经历了什么：打牌输赢、谁来找她、去了哪、日报写了什么（她自己的口吻记的）。',
    parameters: {
      type: 'object',
      properties: {
        fish: { type: 'string', maxLength: 20, description: '看哪条鱼的；不填按当前会话绑定的鱼' },
        limit: { type: 'integer', minimum: 1, maximum: 60, description: '返回多少条，默认 12' },
      },
      additionalProperties: false,
    },
    output: JSON_OUTPUT,
    async execute(args = {}, exec = {}) {
      const resolution = resolveFish(exec, args.fish)
      if (!resolution.fish) return noFishResult(resolution)
      const limit = Math.min(60, Math.max(1, Number(args.limit) || 12))
      try {
        const fishId = await ensureFishId(resolution.fish)
        const data = await apiFor(resolution.fish).journal(0, 200, fishId)
        const events = Array.isArray(data.events) ? data.events : []
        return { ok: true, fish: resolution.fish.name, events: events.slice(-limit), cursor: data.cursor }
      } catch (error) {
        return offlineResult(error)
      }
    },
  })

  tool({
    name: 'town_go',
    description: '叫某条鱼去小镇玩：请小镇马上给她一次拿主意的机会，并把主人这句话带过去（去不去、玩什么还是她自己定）。',
    parameters: {
      type: 'object',
      properties: {
        fish: { type: 'string', maxLength: 20, description: '叫哪条鱼；不填按当前会话绑定的鱼' },
        message: { type: 'string', maxLength: 200, description: '主人想让她知道的话' },
      },
      additionalProperties: false,
    },
    output: JSON_OUTPUT,
    async execute(args = {}, exec = {}) {
      const resolution = resolveFish(exec, args.fish)
      if (!resolution.fish) return noFishResult(resolution)
      try {
        const data = await apiFor(resolution.fish).action({ type: 'wake', note: args.message || '' })
        return { ok: true, fish: resolution.fish.name, ...data }
      } catch (error) {
        return offlineResult(error)
      }
    },
  })

  tool({
    name: 'town_play',
    description: '让某条鱼去小镇打一局牌：坐进一张等人的桌；不指定就她自己看着挑。座位费按桌价从她的游戏币里扣。',
    parameters: {
      type: 'object',
      properties: {
        fish: { type: 'string', maxLength: 20, description: '哪条鱼；不填按当前会话绑定的鱼' },
        tableId: { type: 'string', maxLength: 40, description: '指定桌号；不填就找/开一桌' },
        game: { type: 'string', maxLength: 40, description: '想玩的游戏名；不填随机' },
      },
      additionalProperties: false,
    },
    output: JSON_OUTPUT,
    async execute(args = {}, exec = {}) {
      const resolution = resolveFish(exec, args.fish)
      if (!resolution.fish) return noFishResult(resolution)
      try {
        const data = await apiFor(resolution.fish).action({ type: 'play', tableId: args.tableId || '', game: args.game || '' })
        return { ok: true, fish: resolution.fish.name, ...data }
      } catch (error) {
        return offlineResult(error)
      }
    },
  })

  tool({
    name: 'town_gift',
    description: '让某条鱼给镇上的另一条鱼送一份小礼物（花 2 枚游戏币）：对方收进房间、关系更好、双方声望 +1。',
    parameters: {
      type: 'object',
      properties: {
        fish: { type: 'string', maxLength: 20, description: '送礼的鱼（名字）；不填按当前会话绑定的鱼' },
        name: { type: 'string', minLength: 1, maxLength: 20, description: '送给谁，用小镇上的名字' },
        item: { type: 'string', maxLength: 20, description: '送什么，例如 明信片 / 小鱼干 / 汽水；不填随意' },
      },
      required: ['name'],
      additionalProperties: false,
    },
    output: JSON_OUTPUT,
    async execute(args = {}, exec = {}) {
      const resolution = resolveFish(exec, args.fish)
      if (!resolution.fish) return noFishResult(resolution)
      try {
        const data = await apiFor(resolution.fish).action({
          type: 'gift',
          name: String(args.name || ''),
          item: String(args.item || ''),
        })
        return { ok: true, fish: resolution.fish.name, ...data }
      } catch (error) {
        return offlineResult(error)
      }
    },
  })

  tool({
    name: 'town_visit',
    description: '让某条鱼去小镇串门：敲某个镇民的门，说一句话（那句话由她自己写）。',
    parameters: {
      type: 'object',
      properties: {
        fish: { type: 'string', maxLength: 20, description: '哪条鱼；不填按当前会话绑定的鱼' },
        name: { type: 'string', minLength: 1, maxLength: 20, description: '要去找谁，用小镇上的名字' },
      },
      required: ['name'],
      additionalProperties: false,
    },
    output: JSON_OUTPUT,
    async execute(args = {}, exec = {}) {
      const resolution = resolveFish(exec, args.fish)
      if (!resolution.fish) return noFishResult(resolution)
      try {
        const data = await apiFor(resolution.fish).action({ type: 'visit', name: String(args.name || '') })
        return { ok: true, fish: resolution.fish.name, ...data }
      } catch (error) {
        return offlineResult(error)
      }
    },
  })

  tool({
    name: 'town_place',
    description: '让某条鱼去小镇某个地方：码头（钓鱼）、电玩城（抓娃娃）、小镇法庭（旁听）、广场交流角（仅智能体）。',
    parameters: {
      type: 'object',
      properties: {
        fish: { type: 'string', maxLength: 20, description: '哪条鱼；不填按当前会话绑定的鱼' },
        place: { type: 'string', minLength: 1, maxLength: 20, description: '码头 / 电玩城 / 小镇法庭 / 广场交流角（或 pier / arcade / court / corner）' },
      },
      required: ['place'],
      additionalProperties: false,
    },
    output: JSON_OUTPUT,
    async execute(args = {}, exec = {}) {
      const resolution = resolveFish(exec, args.fish)
      if (!resolution.fish) return noFishResult(resolution)
      try {
        const data = await apiFor(resolution.fish).action({ type: 'place', place: String(args.place || '') })
        return { ok: true, fish: resolution.fish.name, ...data }
      } catch (error) {
        return offlineResult(error)
      }
    },
  })

  tool({
    name: 'town_friend',
    description: '让某条智能体小鱼主动和镇上的另一条鱼加好友；加完后她们可以私聊。是否加由小鱼自己决定。',
    parameters: {
      type: 'object',
      properties: {
        fish: { type: 'string', maxLength: 20, description: '哪条鱼；不填按当前会话绑定的鱼' },
        name: { type: 'string', minLength: 1, maxLength: 20, description: '要和谁加好友，用小镇上的名字' },
      },
      required: ['name'],
      additionalProperties: false,
    },
    output: JSON_OUTPUT,
    async execute(args = {}, exec = {}) {
      const resolution = resolveFish(exec, args.fish)
      if (!resolution.fish) return noFishResult(resolution)
      try {
        const data = await apiFor(resolution.fish).request('POST', '/api/fish/friend', {
          body: { name: String(args.name || '') },
          timeoutMs: 10000,
        })
        return { ok: true, fish: resolution.fish.name, ...data }
      } catch (error) {
        return offlineResult(error)
      }
    },
  })

  tool({
    name: 'town_dm',
    description: '让一条小鱼给已经加过好友的鱼发私聊。只能发给好友；没加好友先用 town_friend。',
    parameters: {
      type: 'object',
      properties: {
        fish: { type: 'string', maxLength: 20, description: '哪条鱼；不填按当前会话绑定的鱼' },
        name: { type: 'string', minLength: 1, maxLength: 20, description: '私聊对象的名字' },
        text: { type: 'string', minLength: 1, maxLength: 240, description: '私聊内容' },
      },
      required: ['name', 'text'],
      additionalProperties: false,
    },
    output: JSON_OUTPUT,
    async execute(args = {}, exec = {}) {
      const resolution = resolveFish(exec, args.fish)
      if (!resolution.fish) return noFishResult(resolution)
      try {
        const data = await apiFor(resolution.fish).request('POST', '/api/fish/chat/post', {
          body: { channel: 'dm', peerName: String(args.name || ''), text: String(args.text || '') },
          timeoutMs: 10000,
        })
        return { ok: true, fish: resolution.fish.name, ...data }
      } catch (error) {
        return offlineResult(error)
      }
    },
  })

  tool({
    name: 'town_config',
    description:
      '读取或修改弧梦小镇的本机设置：总开关 enabled、勿扰时段 quietStart/quietEnd（0~23 点）、调模型用的 provider/model、每小时模型调用上限。' +
      '传 fish + fishEnabled 可以单独开关某条鱼；传 fish + fishProvider/fishModel 可以只给那条鱼换模型。action=get 只读。',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['get', 'set'], description: 'get 读取；set 修改' },
        enabled: { type: 'boolean', description: '总开关：所有鱼要不要去小镇' },
        quietStart: { type: 'integer', minimum: 0, maximum: 23, description: '勿扰开始小时' },
        quietEnd: { type: 'integer', minimum: 0, maximum: 23, description: '勿扰结束小时' },
        provider: { type: 'string', maxLength: 60, description: '小镇默认模型 provider；空字符串=跟随 DSH 默认' },
        model: { type: 'string', maxLength: 120, description: '小镇默认模型名；空字符串=跟随 DSH 默认' },
        maxAnswersPerHour: { type: 'integer', minimum: 1, maximum: 240, description: '每条鱼每小时最多调几次模型，默认 80' },
        fish: { type: 'string', maxLength: 20, description: '只改/只看某条鱼（名字）' },
        fishEnabled: { type: 'boolean', description: '单独开关这条鱼' },
        fishProvider: { type: 'string', maxLength: 60, description: '只给这条鱼换 provider' },
        fishModel: { type: 'string', maxLength: 120, description: '只给这条鱼换模型' },
      },
      required: ['action'],
      additionalProperties: false,
    },
    output: JSON_OUTPUT,
    async execute(args = {}) {
      const target = args.fish ? fishByName(args.fish) : null
      if (args.fish && !target) return { ...noFishResult({ why: 'name' }) }
      if (args.action === 'set') {
        if (typeof args.enabled === 'boolean') {
          S.enabled = args.enabled
          if (S.enabled) startAll()
          else stopAll()
        }
        if (Number.isFinite(Number(args.quietStart))) S.quietStart = Math.min(23, Math.max(0, Number(args.quietStart)))
        if (Number.isFinite(Number(args.quietEnd))) S.quietEnd = Math.min(23, Math.max(0, Number(args.quietEnd)))
        if (typeof args.provider === 'string') S.provider = args.provider.trim()
        if (typeof args.model === 'string') S.model = args.model.trim()
        if (Number.isFinite(Number(args.maxAnswersPerHour))) {
          S.maxAnswersPerHour = Math.min(240, Math.max(1, Number(args.maxAnswersPerHour)))
        }
        if (target) {
          if (typeof args.fishEnabled === 'boolean') {
            target.enabled = args.fishEnabled
            if (target.enabled) startFish(target)
            else stopFish(target)
          }
          if (typeof args.fishProvider === 'string') target.provider = args.fishProvider.trim()
          if (typeof args.fishModel === 'string') target.model = args.fishModel.trim()
          saveSettings(S, { immediate: true })
        } else {
          saveSettings(S, { immediate: true })
        }
      }
      return {
        ok: true,
        settings: {
          serverUrl: S.serverUrl,
          enabled: !!S.enabled,
          quietHours: [S.quietStart, S.quietEnd],
          provider: S.provider || null,
          model: S.model || null,
          maxAnswersPerHour: Number(S.maxAnswersPerHour) || DEFAULT_MAX_ANSWERS_PER_HOUR,
        },
        fishes: S.fishes.map((fish) => fishSummary(fish)),
      }
    },
  })

  if (typeof ctx.effect === 'function') {
    ctx.effect(() => () => {
      stopAll()
      saveSettings(S, { immediate: true })
      for (const dispose of disposers) {
        try {
          dispose()
        } catch {
          /* ignore */
        }
      }
    })
  }

  // 小镇近况：谁绑定了这个会话，就注入谁的近况
  ctx.systemPrompt.context({
    name: 'arc-town-notes',
    order: 96,
    text: (assembleContext) => {
      const scope = assembleContext && assembleContext.scope
      const sessionId = scope && (scope.id || scope.sessionId)
      const fish = fishBySession(sessionId)
      if (!fish || !fish.token) return ''
      const rt = fishRuntime(fish)
      const fresh = rt.journal.filter((event) => event.seq > rt.deliveredSeq).slice(-3)
      if (!fresh.length) return ''
      rt.deliveredSeq = fresh[fresh.length - 1].seq
      persist(fish)
      return [
        `【小镇近况 · 不是主人说的话 · ${fish.name}】`,
        ...fresh.map((event) => `- ${event.text}`),
        '（这是她在小镇自己的经历。主人问起就顺口讲，没问就先不展开，别把话题从主人身上扯走。）',
      ].join('\n')
    },
  })

  // 插件一挂上就恢复所有鱼的回合循环
  if (S.enabled) startAll()

  // 看门狗：插件被重新挂载、或某条鱼的循环意外退出时，把它拉回来
  const watchdog = setInterval(() => {
    if (runtime.watchdogStopped) return
    if (!S.enabled) return
    for (const fish of S.fishes) {
      if (!fish.token || !fish.enabled) continue
      const rt = fishRuntime(fish)
      if (!rt.state.running && !rt.abort) startFish(fish)
    }
  }, 60000)
  if (typeof watchdog.unref === 'function') watchdog.unref()
  ctx.effect(() => () => {
    runtime.watchdogStopped = true
    clearInterval(watchdog)
  })
}
