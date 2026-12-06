/**
 * 弧梦小镇服务端的 HTTP 客户端。
 * 所有请求都带超时；长轮询用 pollRounds(wait)。
 */
export class TownApi {
  constructor(baseUrl, getToken) {
    this.baseUrl = String(baseUrl || '').replace(/\/+$/, '')
    this.getToken = getToken || (() => '')
  }

  async request(method, pathname, { body, timeoutMs = 15000, signal } = {}) {
    if (!this.baseUrl) throw new Error('还没配置小镇服务地址（serverUrl）')
    const url = this.baseUrl + pathname
    const headers = {}
    const token = this.getToken()
    if (token) headers.authorization = `Bearer ${token}`
    if (body !== undefined) headers['content-type'] = 'application/json'
    const signals = [AbortSignal.timeout(timeoutMs)]
    if (signal) signals.push(signal)
    const response = await fetch(url, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.any(signals),
    })
    const text = await response.text()
    let json = null
    if (text) {
      try {
        json = JSON.parse(text)
      } catch {
        json = { raw: text }
      }
    }
    if (!response.ok) {
      const message = json && json.error && json.error.message ? json.error.message : `HTTP ${response.status}`
      const error = new Error(message)
      error.status = response.status
      error.payload = json
      throw error
    }
    return json
  }

  health() {
    return this.request('GET', '/healthz', { timeoutMs: 4000 })
  }

  register({ code, name, persona, emoji, color }) {
    const body = { code, name, persona }
    if (emoji) body.emoji = emoji
    if (color) body.color = color
    return this.request('POST', '/api/fish/register', { body, timeoutMs: 10000 })
  }

  me() {
    return this.request('GET', '/api/fish/me')
  }

  info() {
    return this.request('GET', '/api/fish/info')
  }

  pollRounds(waitSeconds, signal) {
    return this.request('GET', `/api/rounds?wait=${Math.max(0, Math.min(25, waitSeconds))}`, {
      timeoutMs: (waitSeconds + 10) * 1000,
      signal,
    }).catch((error) => {
      if (error && (error.name === 'AbortError' || error.message === 'The operation was aborted.')) return null
      if (error && error.status === 204) return null
      throw error
    })
  }

  answer(roundId, action, line) {
    return this.request('POST', `/api/rounds/${encodeURIComponent(roundId)}/answer`, {
      body: { action, line },
      timeoutMs: 10000,
    })
  }

  journal(since, limit = 50, fishId = '') {
    const query = `since=${Math.max(0, Number(since) || 0)}&limit=${limit}${fishId ? `&fish=${encodeURIComponent(fishId)}` : ''}`
    return this.request('GET', `/api/journal?${query}`)
  }

  look() {
    return this.request('GET', '/api/look')
  }

  action(payload) {
    return this.request('POST', '/api/action', { body: payload, timeoutMs: 10000 })
  }

  town() {
    return this.request('GET', '/api/town')
  }
}
