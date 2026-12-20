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
const SESSIONS_ROOT = join(homedir(), '.dsh', 'sessions')
const ZSTD_MAGIC = 0xfd2fb528
const FIVE_HOURS = 5 * 60 * 60 * 1000
const SEVEN_DAYS = 7 * 24 * 60 * 60 * 1000
const REMOTE_TTL = 60 * 1000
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

const remoteCache = new Map()

async function providerWindows(id, now) {
  const fetcher = id === 'opencode-go' ? fetchOpenCodeUsage : id === 'volcengine' ? fetchVolcUsage : null
  if (!fetcher) return { error: null, windows: null }
  const cached = remoteCache.get(id)
  if (cached && now - cached.at < REMOTE_TTL) return cached.value
  let value
  try {
    value = await fetcher()
  } catch (error) {
    value = { error: String((error && error.message) || error), windows: null }
  }
  remoteCache.set(id, { at: now, value })
  return value
}

/**
 * DeepSeek 官方账号余额。The account service already holds the signed-in
 * grant, so this needs no API key and no extra sign-in.
 */
const balanceCache = new Map()

async function deepseekBalance(now) {
  const cached = balanceCache.get('deepseek-account')
  if (cached && now - cached.at < REMOTE_TTL) return cached.value
  let value
  try {
    if (!accountService) throw new Error('账号服务不可用')
    const result = await accountService.getBalance({ locale: 'zh-CN' })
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
  balanceCache.set('deepseek-account', { at: now, value })
  return value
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

/* ------------------------------------------------------------------ */
/* Wiring                                                              */
/* ------------------------------------------------------------------ */

async function respond() {
  let body
  try {
    body = JSON.stringify(await summary())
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
      'access-control-allow-origin': '*',
    },
  })
}

export const __test = { seedActiveProviders }

export function apply(ctx) {
  // Credentials must be injected before they can be read; the data route is
  // registered on the same scoped context so it disappears with the plugin.
  ctx.inject(['webServer', 'credentials', 'llm', 'deepseekAccount'], (scoped) => {
    credentialsService = scoped.credentials
    llmService = scoped.llm
    accountService = scoped.deepseekAccount
    void loadCredentialModule()
    scoped.effect(
      () => scoped.webServer.register({ kind: 'exact', path: ROUTE, resource: () => respond() }),
      'quota board: data route',
    )
  })
}
