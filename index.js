/**
 * Host half of the subscription usage board.
 *
 * Publishes one read-only JSON resource — `/quota-board/data.json`. Two kinds
 * of facts end up there, kept apart so the page never presents an estimate as
 * an official figure:
 *
 * - `windows`: provider-reported quota windows (used percent, reset time).
 *   Only providers with a real usage API contribute here.
 * - `local`: token counts rolled up from this machine's session logs.
 */

import { createHash, createHmac } from 'node:crypto'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { zstdDecompressSync } from 'node:zlib'

const ROUTE = '/quota-board/data.json'
const SIGNAL_ROUTE = '/quota-board/events'
const SIGNAL_EVENT = 'quota-changed'
const SIGNAL_KEEPALIVE_MS = 60 * 1000
const HIDDEN_PROVIDER_IDS = new Set(['volcengine'])
const SESSIONS_ROOT = join(homedir(), '.dsh', 'sessions')
const ZSTD_MAGIC = 0xfd2fb528
const FIVE_HOURS = 5 * 60 * 60 * 1000
const SEVEN_DAYS = 7 * 24 * 60 * 60 * 1000
const REMOTE_TTL = 60 * 1000
const FRESH_MIN_INTERVAL_MS = 1000
const REMOTE_TIMEOUT = 6000

/** Display facts for the providers this profile routes through. */
const PROVIDERS = {
  'deepseek-account': { name: 'DeepSeek 官方', auth: '账号登录' },
  'deepseek-official': { name: 'DeepSeek 官方', auth: 'API Key' },
  volcengine: { name: '火山引擎 Ark', auth: 'Agent 套餐' },
  'opencode-go': { name: 'OpenCode Go', auth: '订阅' },
}

const INTERNAL_PROVIDER = /^(session-title|spawn$|agent-)/

let credentialsService
let llmService
let accountService
let credentialRefOf = (name) => name

async function loadCredentialModule() {
  if (credentialsService) return
  try {
    const mod = await import('@deepseek-ai/dsh-credentials')
    if (typeof mod.credentialRef === 'function') credentialRefOf = mod.credentialRef
  } catch {
    /* the store is reachable through ctx even when the package is not importable */
  }
}

async function readCredential(name) {
  if (credentialsService) {
    try {
      const hit = await credentialsService.resolve(credentialRefOf(name))
      if (hit && hit.value) return hit.value
    } catch {
      /* fall through to the launch environment */
    }
  }
  return process.env[name] || null
}

/* ------------------------------------------------------------------ */
/* Session log reading                                                 */
/* ------------------------------------------------------------------ */

/**
 * Session logs are concatenated Zstandard frames, one per durable batch.
 * `node:zlib` stops after the first frame, so frame boundaries are located
 * first and each frame is inflated on its own.
 */
function scanFrames(buffer) {
  const frames = []
  let offset = 0
  while (offset < buffer.length) {
    const start = offset
    if (buffer.length - offset < 4) return { frames, tornStart: start }
    if (buffer.readUInt32LE(offset) !== ZSTD_MAGIC) {
      throw new Error(`invalid zstd frame magic at byte ${offset}`)
    }
    offset += 4
    if (offset === buffer.length) return { frames, tornStart: start }
    const descriptor = buffer.readUInt8(offset)
    offset += 1
    if ((descriptor & 0x18) !== 0) throw new Error(`reserved zstd header bit at byte ${offset - 1}`)
    const contentSizeFlag = descriptor >>> 6
    const singleSegment = (descriptor & 0x20) !== 0
    const checksum = (descriptor & 0x04) !== 0
    const dictionaryFlag = descriptor & 0x03
    const dictionaryBytes = dictionaryFlag === 3 ? 4 : dictionaryFlag
    const contentSizeBytes = contentSizeFlag === 0 ? (singleSegment ? 1 : 0) : 1 << contentSizeFlag
    const remainingHeader = (singleSegment ? 0 : 1) + dictionaryBytes + contentSizeBytes
    if (buffer.length - offset < remainingHeader) return { frames, tornStart: start }
    offset += remainingHeader
    for (;;) {
      if (buffer.length - offset < 3) return { frames, tornStart: start }
      const header = buffer.readUIntLE(offset, 3)
      offset += 3
      const lastBlock = (header & 1) !== 0
      const blockType = (header >>> 1) & 0x03
      const blockSize = header >>> 3
      if (blockType === 0x03) throw new Error(`reserved zstd block type at byte ${offset - 3}`)
      const payload = blockType === 0x01 ? 1 : blockSize
      if (buffer.length - offset < payload) return { frames, tornStart: start }
      offset += payload
      if (lastBlock) break
    }
    if (checksum) {
      if (buffer.length - offset < 4) return { frames, tornStart: start }
      offset += 4
    }
    frames.push({ start, end: offset })
  }
  return { frames }
}

function readSessionText(file) {
  const buffer = readFileSync(file)
  if (!file.endsWith('.zstd')) return buffer.toString('utf8')
  const { frames } = scanFrames(buffer)
  const parts = []
  for (const frame of frames) {
    parts.push(zstdDecompressSync(buffer.subarray(frame.start, frame.end)).toString('utf8'))
  }
  return parts.join('')
}

function emptyProvider(first, last) {
  return {
    calls: 0, input: 0, output: 0, cache: 0, total: 0,
    models: new Map(), first, last, events: [],
  }
}

function seedActiveProviders(merged, activeProviders) {
  for (const provider of activeProviders) {
    if (!INTERNAL_PROVIDER.test(provider.id) && !merged.has(provider.id)) {
      merged.set(provider.id, emptyProvider(null, null))
    }
  }
}

/** One file's contribution, keyed by provider id. Events keep their time. */
function aggregateFile(file) {
  const text = readSessionText(file)
  const out = new Map()
  for (const line of text.split('\n')) {
    if (!line.includes('"usage"')) continue
    let event
    try {
      event = JSON.parse(line)
    } catch {
      continue
    }
    const data = event && event.data
    if (!data) continue
    const usage = data.usage
    const source = data.message && data.message.source
    if (!usage || !source || !source.provider) continue
    if (INTERNAL_PROVIDER.test(source.provider)) continue
    const at = typeof event.time === 'number' ? event.time : 0
    let entry = out.get(source.provider)
    if (!entry) {
      entry = emptyProvider(at, at)
      out.set(source.provider, entry)
    }
    const tokens = usage.totalTokens || (usage.inputTokens || 0) + (usage.outputTokens || 0)
    entry.calls += 1
    entry.input += usage.inputTokens || 0
    entry.output += usage.outputTokens || 0
    entry.cache += usage.cacheReadTokens || 0
    entry.total += tokens
    entry.events.push({ t: at, n: tokens })
    const model = source.model || 'unknown'
    entry.models.set(model, (entry.models.get(model) || 0) + 1)
    if (at && at < entry.first) entry.first = at
    if (at && at > entry.last) entry.last = at
  }
  return out
}

function listSessionFiles() {
  const files = []
  const walk = (dir, depth) => {
    if (depth > 3) return
    let entries
    try {
      entries = readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      const path = join(dir, entry.name)
      if (entry.isDirectory()) walk(path, depth + 1)
      else if (entry.name.endsWith('.jsonl.zstd') || entry.name.endsWith('.jsonl')) files.push(path)
    }
  }
  walk(SESSIONS_ROOT, 0)
  return files
}

const fileCache = new Map()

function contributionOf(file) {
  let stat
  try {
    stat = statSync(file)
  } catch {
    fileCache.delete(file)
    return null
  }
  const cached = fileCache.get(file)
  if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) return cached
  let value
  try {
    value = { mtimeMs: stat.mtimeMs, size: stat.size, providers: aggregateFile(file) }
  } catch {
    value = { mtimeMs: stat.mtimeMs, size: stat.size, providers: new Map() }
  }
  fileCache.set(file, value)
  return value
}

/* ------------------------------------------------------------------ */
/* Provider-reported quota windows                                     */
/* ------------------------------------------------------------------ */

function startOfMonth(now) {
  const date = new Date(now)
  return new Date(date.getFullYear(), date.getMonth(), 1).getTime()
}

function localWindows(events, now) {
  const fiveStart = now - FIVE_HOURS
  const weekStart = now - SEVEN_DAYS
  const monthStart = startOfMonth(now)
  let five = 0
  let week = 0
  let month = 0
  for (const event of events) {
    if (!event.t) continue
    if (event.t >= fiveStart) five += event.n
    if (event.t >= weekStart) week += event.n
    if (event.t >= monthStart) month += event.n
  }
  return { fiveHour: five, weekly: week, monthly: month }
}

function normalizePercent(value) {
  const number = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(number)) return null
  return Math.max(0, Math.min(100, number))
}

/** OpenCode Go exposes GET /zen/go/v1/usage with rolling / weekly / monthly. */
async function fetchOpenCodeUsage() {
  const key = await readCredential('OPENCODE_GO_API_KEY')
  if (!key) return { error: '未配置 OPENCODE_GO_API_KEY', windows: null }
  const response = await fetch('https://opencode.ai/zen/go/v1/usage', {
    headers: { authorization: `Bearer ${key}`, accept: 'application/json' },
    signal: AbortSignal.timeout(REMOTE_TIMEOUT),
  })
  if (!response.ok) return { error: `HTTP ${response.status}`, windows: null }
  const payload = await response.json()
  const usage = (payload && payload.usage) || payload || {}
  const pick = (name) => usage[name] || (Array.isArray(usage.windows) ? usage.windows.find((w) => w && w.window === name) : null)
  const map = (raw) => {
    if (!raw) return null
    return {
      percent: normalizePercent(raw.percent),
      status: typeof raw.status === 'string' ? raw.status : null,
      resetsAt: raw.resetsAt || raw.resets_at || null,
    }
  }
  const windows = {
    fiveHour: map(pick('rolling')),
    weekly: map(pick('weekly')),
    monthly: map(pick('monthly')),
  }
  if (!windows.fiveHour && !windows.weekly && !windows.monthly) {
    return { error: '返回结构无法识别', windows: null }
  }
  return { error: null, windows }
}

/* Volcengine control-plane V4 HMAC-SHA256 signature. */
function sha256Hex(text) {
  return createHash('sha256').update(text).digest('hex')
}

function hmacSha256(key, text) {
  return createHmac('sha256', key).update(text).digest()
}

function volcHeaders({ accessKey, secretKey, host, body }) {
  const xDate = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')
  const payloadHash = sha256Hex(body)
  const signedHeaders = 'content-type;host;x-content-sha256;x-date'
  const canonicalHeaders = `content-type:application/json\nhost:${host}\nx-content-sha256:${payloadHash}\nx-date:${xDate}\n`
  const canonicalRequest = ['POST', '/', 'Action=GetAFPUsage&Version=2024-01-01', canonicalHeaders, signedHeaders, payloadHash].join('\n')
  const date = xDate.slice(0, 8)
  const region = 'cn-beijing'
  const service = 'ark'
  const scope = `${date}/${region}/${service}/request`
  const stringToSign = ['HMAC-SHA256', xDate, scope, sha256Hex(canonicalRequest)].join('\n')
  const signKey = hmacSha256(hmacSha256(hmacSha256(hmacSha256(secretKey, date), region), service), 'request')
  const signature = createHmac('sha256', signKey).update(stringToSign).digest('hex')
  return {
    'content-type': 'application/json',
    'x-date': xDate,
    'x-content-sha256': payloadHash,
    authorization: `HMAC-SHA256 Credential=${accessKey}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
  }
}

/**
 * 火山方舟 Agent Plan 的 AFP 额度（5 小时 / 近一周 / 近一月）。
 * 这是控制面 OpenAPI，只接受 IAM Access Key 签名；推理用的 ARK key 不行。
 */
async function fetchVolcUsage() {
  const accessKey = (await readCredential('VOLC_ACCESSKEY')) || (await readCredential('VOLC_ACCESS_KEY')) || (await readCredential('VOLC_ACCESS_KEY_ID'))
  const secretKey = (await readCredential('VOLC_SECRETKEY')) || (await readCredential('VOLC_SECRET_KEY')) || (await readCredential('VOLC_SECRET_ACCESS_KEY'))
  if (!accessKey || !secretKey) {
    return { error: '未配置火山 Access Key（AK/SK），请在凭据中保存 VOLC_ACCESSKEY / VOLC_SECRETKEY', windows: null }
  }
  const host = 'ark.cn-beijing.volcengineapi.com'
  const body = '{}'
  const headers = volcHeaders({ accessKey, secretKey, host, body })
  const response = await fetch(`https://${host}/?Action=GetAFPUsage&Version=2024-01-01`, {
    method: 'POST',
    headers,
    body,
    signal: AbortSignal.timeout(REMOTE_TIMEOUT),
  })
  const text = await response.text()
  if (!response.ok) return { error: `HTTP ${response.status} ${text.slice(0, 120)}`, windows: null }
  let payload
  try {
    payload = JSON.parse(text)
  } catch {
    return { error: '返回不是 JSON', windows: null }
  }
  const result = (payload && payload.Result) || payload
  const window = (raw) => {
    if (!raw) return null
    const quota = Number(raw.Quota)
    const used = Number(raw.Used)
    if (!Number.isFinite(quota) || quota <= 0) return null
    return {
      percent: normalizePercent((used / quota) * 100),
      status: null,
      resetsAt: typeof raw.ResetTime === 'number' ? raw.ResetTime : null,
      used,
      quota,
      unit: 'AFP',
    }
  }
  const windows = {
    fiveHour: window(result.AFPFiveHour),
    weekly: window(result.AFPWeekly),
    monthly: window(result.AFPMonthly),
  }
  if (!windows.fiveHour && !windows.weekly && !windows.monthly) {
    return { error: '返回里没有 AFP 窗口数据', windows: null }
  }
  return { error: null, windows }
}

function createDeferred() {
  let resolve
  let reject
  const promise = new Promise((onResolve, onReject) => {
    resolve = onResolve
    reject = onReject
  })
  return { promise, resolve, reject }
}

function withTimeout(promise, ms, message) {
  let timer
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), ms)
  })
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer))
}

function startRemoteLoad(state, cache, inFlight, key, startedAt, load) {
  const running = { startedAt, promise: null }
  running.promise = (async () => {
    const value = await load()
    cache.set(key, { at: startedAt, value })
    return value
  })()
  state.running = running
  const settle = () => {
    if (state.running !== running) return
    state.running = null
    const queued = state.queued
    if (queued) {
      const startQueued = () => {
        state.queued = null
        const next = startRemoteLoad(state, cache, inFlight, key, Date.now(), load)
        next.then(queued.deferred.resolve, queued.deferred.reject)
      }
      const delay = Math.max(0, running.startedAt + FRESH_MIN_INTERVAL_MS - Date.now())
      if (delay > 0) setTimeout(startQueued, delay)
      else startQueued()
    } else {
      inFlight.delete(key)
    }
  }
  running.promise.then(settle, settle)
  return running.promise
}

/**
 * One remote read per provider at a time, plus at most one queued fresh read.
 * `since` is the source event's timestamp: a result whose load started at or
 * after it already covers the event, so late callers from other pages join it.
 * A fresh read arriving while an older load is still running queues exactly one
 * follow-up instead of reusing the pre-event answer.
 */
async function cachedRemote(cache, inFlight, key, now, fresh, load, since = now) {
  let state = inFlight.get(key)
  if (!state) {
    const cached = cache.get(key)
    if (!fresh) {
      if (cached && now - cached.at < REMOTE_TTL) return cached.value
    } else if (cached && cached.at >= since) {
      return cached.value
    } else if (cached && now - cached.at < FRESH_MIN_INTERVAL_MS) {
      await new Promise((resolve) => setTimeout(resolve, FRESH_MIN_INTERVAL_MS - (now - cached.at)))
      return cachedRemote(cache, inFlight, key, Date.now(), fresh, load, since)
    }
    state = { running: null, queued: null }
    inFlight.set(key, state)
    return startRemoteLoad(state, cache, inFlight, key, now, load)
  }
  if (state.queued) return state.queued.promise
  if (!fresh) return state.running.promise
  if (state.running.startedAt >= since) return state.running.promise
  const deferred = createDeferred()
  state.queued = { deferred, promise: deferred.promise }
  return state.queued.promise
}

const remoteCache = new Map()
const remoteInFlight = new Map()

async function providerWindows(id, now, fresh = false, since = now) {
  const fetcher = id === 'opencode-go' ? fetchOpenCodeUsage : id === 'volcengine' ? fetchVolcUsage : null
  if (!fetcher) return { error: null, windows: null }
  return cachedRemote(remoteCache, remoteInFlight, id, now, fresh, async () => {
    try {
      return await fetcher()
    } catch (error) {
      return { error: String((error && error.message) || error), windows: null }
    }
  }, since)
}

/**
 * DeepSeek 官方账号余额。The account service already holds the signed-in
 * grant, so this needs no API key and no extra sign-in.
 */
const balanceCache = new Map()
const balanceInFlight = new Map()

async function deepseekBalance(now, fresh = false, since = now) {
  return cachedRemote(balanceCache, balanceInFlight, 'deepseek-account', now, fresh, async () => {
    let value
    try {
      if (!accountService) throw new Error('账号服务不可用')
      const result = await withTimeout(accountService.getBalance({ locale: 'zh-CN' }), REMOTE_TIMEOUT, '余额查询超时')
      if (!result) value = { error: '未登录', balance: null }
      else if (result.status !== 'ready') value = { error: '余额查询失败', balance: null }
      else value = {
        error: null,
        balance: {
          wallets: result.value.map((wallet) => ({ currency: wallet.currency, balance: wallet.balance })),
          bonusWallets: result.bonusWallets.map((wallet) => ({ currency: wallet.currency, balance: wallet.balance })),
        },
      }
    } catch (error) {
      value = { error: String((error && error.message) || error), balance: null }
    }
    return value
  }, since)
}

/* ------------------------------------------------------------------ */
/* Summary                                                             */
/* ------------------------------------------------------------------ */

async function summary() {
  const now = Date.now()
  const files = listSessionFiles()
  const merged = new Map()
  let unreadable = 0
  for (const file of files) {
    const contribution = contributionOf(file)
    if (!contribution) {
      unreadable += 1
      continue
    }
    for (const [provider, entry] of contribution.providers) {
      let target = merged.get(provider)
      if (!target) {
        target = emptyProvider(entry.first, entry.last)
        merged.set(provider, target)
      }
      target.calls += entry.calls
      target.input += entry.input
      target.output += entry.output
      target.cache += entry.cache
      target.total += entry.total
      target.events.push(...entry.events)
      if (!target.first || entry.first < target.first) target.first = entry.first
      if (entry.last > target.last) target.last = entry.last
      for (const [model, calls] of entry.models) {
        target.models.set(model, (target.models.get(model) || 0) + calls)
      }
    }
  }

  // Routes still registered in the LLM service. A provider that was disabled
  // in the profile no longer appears there, so the page can show its history
  // as inactive instead of pretending it is usable.
  let activeIds = null
  if (llmService) {
    try {
      const activeProviders = llmService.listProviders()
      activeIds = new Set(activeProviders.map((provider) => provider.id))
      seedActiveProviders(merged, activeProviders)
    } catch {
      activeIds = null
    }
  }

  const providers = []
  const totals = { calls: 0, input: 0, output: 0, cache: 0, total: 0 }
  for (const [id, entry] of merged) {
    if (INTERNAL_PROVIDER.test(id)) continue
    const known = PROVIDERS[id]
    const remote = await providerWindows(id, now)
    const active = activeIds ? activeIds.has(id) : true
    const balance = id === 'deepseek-account' ? await deepseekBalance(now) : null
    providers.push({
      id,
      active,
      name: known ? known.name : id,
      auth: known ? known.auth : '',
      known: Boolean(known),
      calls: entry.calls,
      input: entry.input,
      output: entry.output,
      cache: entry.cache,
      total: entry.total,
      firstUsed: entry.first || null,
      lastUsed: entry.last || null,
      local: localWindows(entry.events, now),
      windows: remote.windows,
      windowsError: remote.error,
      balance: balance ? balance.balance : null,
      balanceError: balance ? balance.error : null,
      models: [...entry.models]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 6)
        .map(([model, calls]) => ({ model, calls })),
    })
    if (!active) continue
    totals.calls += entry.calls
    totals.input += entry.input
    totals.output += entry.output
    totals.cache += entry.cache
    totals.total += entry.total
  }
  providers.sort((a, b) => (a.active === b.active ? b.total - a.total : a.active ? -1 : 1))

  return {
    generatedAt: now,
    source: SESSIONS_ROOT,
    scanned: { files: files.length, unreadable },
    providers,
    totals,
  }
}

function selectQuotaProviders(providers) {
  const out = []
  const seen = new Set()
  for (const provider of Array.isArray(providers) ? providers : []) {
    const id = provider && provider.id
    if (typeof id !== 'string' || seen.has(id)) continue
    if (provider.active === false) continue
    if (INTERNAL_PROVIDER.test(id) || HIDDEN_PROVIDER_IDS.has(id)) continue
    seen.add(id)
    out.push(provider)
  }
  return out
}

function activeQuotaProviders(listProviders) {
  const list = listProviders || (llmService && llmService.listProviders.bind(llmService))
  if (!list) throw new Error('LLM service unavailable')
  return selectQuotaProviders(list())
}

/**
 * Quota-only response for the one-pane UI. It deliberately skips session-log
 * history, model totals, hidden providers and inactive/internals.
 */
async function quotaSummary(now = Date.now(), fresh = false, loaders = {}, since = now) {
  const sources = Array.isArray(loaders.sources) ? selectQuotaProviders(loaders.sources) : activeQuotaProviders()
  const windowsFor = loaders.windowsFor || providerWindows
  const balanceFor = loaders.balanceFor || deepseekBalance
  const providers = await Promise.all(sources.map(async (provider) => {
    const id = provider.id
    let usage = { error: null, windows: null }
    let balance = null
    if (id === 'deepseek-account') balance = await balanceFor(now, fresh, since)
    else usage = await windowsFor(id, now, fresh, since)
    const known = PROVIDERS[id]
    return {
      id,
      active: true,
      name: known ? known.name : provider.name || id,
      auth: known ? known.auth : '',
      windows: usage.windows,
      windowsError: usage.error,
      balance: balance ? balance.balance : null,
      balanceError: balance ? balance.error : null,
    }
  }))
  return { generatedAt: now, providers }
}

function createSignalHub(options = {}) {
  const keepAliveMs = options.keepAliveMs ?? SIGNAL_KEEPALIVE_MS
  const now = options.now || (() => Date.now())
  const clients = new Set()

  function remove(client) {
    if (client.closed) return
    client.closed = true
    if (client.keepAlive !== null) clearInterval(client.keepAlive)
    client.keepAlive = null
    clients.delete(client)
  }

  function write(client, chunk) {
    if (client.closed) return
    try {
      if (client.res.write(chunk) === false) throw new Error('signal stream backpressure')
    } catch {
      remove(client)
      try { client.res.end() } catch (_error) {}
    }
  }

  function broadcast() {
    if (clients.size === 0) return
    const chunk = `event: ${SIGNAL_EVENT}\ndata: ${JSON.stringify({ at: now() })}\n\n`
    for (const client of [...clients]) write(client, chunk)
  }

  function attach(req, res) {
    if (req && req.method && req.method !== 'GET') {
      res.writeHead(405, { allow: 'GET' })
      res.end()
      return () => {}
    }
    res.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-transform, no-store',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
    })
    const client = { res, closed: false, keepAlive: null }
    const close = () => remove(client)
    if (keepAliveMs > 0) {
      client.keepAlive = setInterval(() => { write(client, ': keep-alive\n\n') }, keepAliveMs)
      if (typeof client.keepAlive.unref === 'function') client.keepAlive.unref()
    }
    res.on('close', close)
    res.on('error', close)
    clients.add(client)
    write(client, ': connected\n\n')
    return close
  }

  function closeAll() {
    for (const client of [...clients]) {
      const res = client.res
      remove(client)
      try { res.end() } catch (_error) {}
    }
  }

  return { attach, broadcast, closeAll, size: () => clients.size }
}

function isFreshRequest(request) {
  try {
    return new URL(request ? request.url : ROUTE, 'http://quota-board.local').searchParams.get('fresh') === '1'
  } catch (_error) {
    return false
  }
}

function freshSinceOf(request) {
  try {
    const value = Number(new URL(request ? request.url : ROUTE, 'http://quota-board.local').searchParams.get('since'))
    return Number.isFinite(value) && value > 0 ? value : null
  } catch (_error) {
    return null
  }
}

/* ------------------------------------------------------------------ */
/* Wiring                                                              */
/* ------------------------------------------------------------------ */

async function respond(request) {
  let body
  try {
    const now = Date.now()
    const fresh = isFreshRequest(request)
    const since = fresh ? Math.min(freshSinceOf(request) ?? now, now) : now
    body = JSON.stringify(await quotaSummary(now, fresh, {}, since))
  } catch (error) {
    return new Response(JSON.stringify({ error: String((error && error.message) || error) }), {
      status: 500,
      headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
    })
  }
  return new Response(body, {
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  })
}

export const __test = {
  seedActiveProviders,
  cachedRemote,
  selectQuotaProviders,
  quotaSummary,
  createSignalHub,
  isFreshRequest,
  freshSinceOf,
  withTimeout,
  activeQuotaProviders,
  signalEvent: SIGNAL_EVENT,
}

export function apply(ctx) {
  // Credentials must be injected before they can be read; the data route is
  // registered on the same scoped context so it disappears with the plugin.
  ctx.inject(['webServer', 'credentials', 'llm', 'deepseekAccount'], (scoped) => {
    credentialsService = scoped.credentials
    llmService = scoped.llm
    accountService = scoped.deepseekAccount
    void loadCredentialModule()
    const signalHub = createSignalHub()
    scoped.effect(() => {
      const removeData = scoped.webServer.register({ kind: 'exact', path: ROUTE, resource: (request) => respond(request) })
      const removeSignals = scoped.webServer.register({
        kind: 'exact',
        path: SIGNAL_ROUTE,
        handler: (req, res) => { signalHub.attach(req, res) },
      })
      return () => {
        removeSignals()
        removeData()
        signalHub.closeAll()
      }
    }, 'quota board: HTTP routes')
    scoped.effect(
      () => scoped.on('session/event', (_session, event) => {
        if (event && event.type === 'turn/end') signalHub.broadcast()
      }),
      'quota board: turn-end signals',
    )
  })
}
