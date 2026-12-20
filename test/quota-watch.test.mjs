import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const source = readFileSync(new URL('../client.js', import.meta.url), 'utf8')
let definition
const sandbox = {
  window: {
    __ModuleLoader__: {
      load(input) {
        definition = input
      },
    },
  },
  console,
  setTimeout,
  clearTimeout,
  setInterval,
  clearInterval,
  AbortController,
  Date,
  Intl,
}
vm.runInNewContext(source, sandbox, { filename: 'client.js' })
assert.equal(definition.id, 'dsh-quota-board')

const react = {
  createElement() { return null },
  Fragment: Symbol('Fragment'),
  useEffect() {},
  useId() { return 'quota-watch-panel' },
  useRef() { return { current: null } },
  useState() { return [false, () => {}] },
  useSyncExternalStore() { return null },
}
const plugin = definition.factory((name) => {
  assert.equal(name, 'react')
  return react
})
const t = plugin.__test
assert.ok(t)

const tr = (key, values) => t.formatText(t.DICT.zh[key] || key, values)
const plain = (value) => JSON.parse(JSON.stringify(value))

{
  assert.deepEqual(plain(t.remainingOfWindow({ percent: 27 })), { used: 27, remaining: 73, tone: 'ok' })
  assert.deepEqual(plain(t.remainingOfWindow({ percent: 79.6 })), { used: 80, remaining: 20, tone: 'warn' })
  assert.deepEqual(plain(t.remainingOfWindow({ percent: 80 })), { used: 80, remaining: 20, tone: 'warn' })
  assert.deepEqual(plain(t.remainingOfWindow({ percent: 99.5 })), { used: 100, remaining: 0, tone: 'danger' })
  assert.deepEqual(plain(t.remainingOfWindow({ percent: 100 })), { used: 100, remaining: 0, tone: 'danger' })
  assert.deepEqual(plain(t.remainingOfWindow({ percent: -4 })), { used: 0, remaining: 100, tone: 'ok' })
  assert.deepEqual(plain(t.remainingOfWindow({ percent: 140 })), { used: 100, remaining: 0, tone: 'danger' })
  assert.equal(t.remainingOfWindow(null), null)
  assert.equal(t.remainingOfWindow({}), null)
  assert.equal(t.remainingOfWindow({ percent: '27' }), null)
}

{
  const now = Date.UTC(2026, 11, 20, 8, 0, 0)
  const inMinutes = (minutes) => new Date(now + minutes * 60000).toISOString()
  assert.equal(t.resetPhrase(inMinutes(138), now, tr, false), '2 小时 18 分钟后重置')
  assert.equal(t.resetPhrase(inMinutes(4 * 24 * 60), now, tr, false), '4 天后重置')
  assert.equal(t.resetPhrase(inMinutes(60 + 32), now, tr, true), '已用尽 · 1 小时 32 分钟后恢复')
  assert.equal(t.resetPhrase(inMinutes(-1), now, tr, false), '即将重置')
  assert.equal(t.resetPhrase(inMinutes(-1), now, tr, true), '已用尽')
  assert.equal(t.resetPhrase(null, now, tr, false), null)
  assert.equal(t.resetPhrase(null, now, tr, true), '已用尽')
}

{
  const groups = t.balanceGroups({
    wallets: [{ currency: 'CNY', balance: '12.3' }],
    bonusWallets: [{ currency: 'CNY', balance: '2' }],
  })
  assert.deepEqual(plain(groups), [
    { key: 'recharge', labelKey: 'rechargeBalance', value: '¥12.30' },
    { key: 'bonus', labelKey: 'bonusBalance', value: '¥2.00' },
  ])
}

{
  const windows = { fiveHour: { percent: 27 }, weekly: null, monthly: undefined }
  const provider = { id: 'opencode-go', name: 'OpenCode Go', windows }
  assert.equal(t.hasWindowData(windows), true)
  assert.equal(t.hasWindowData({ fiveHour: null }), false)
  assert.equal(t.providerKind(provider), 'windows')
  assert.equal(t.providerKind({ windows: null, balance: null, windowsError: 'HTTP 503' }), 'error')
  assert.equal(t.providerKind({ windows: null, balance: null, windowsError: null }), null)
  assert.equal(
    t.providerKind({ windows: null, balance: { wallets: [{ currency: 'CNY', balance: '1' }], bonusWallets: [] } }),
    'balance',
  )
}

{
  const oldWindows = { fiveHour: { percent: 27, resetsAt: '2026-12-20T10:00:00.000Z' } }
  const oldBalance = { wallets: [{ currency: 'CNY', balance: '12.34' }], bonusWallets: [] }
  const previous = {
    receivedAt: 2000,
    providers: [
      { id: 'opencode-go', windows: oldWindows, windowAt: 1800 },
      { id: 'deepseek-account', balance: oldBalance, balanceAt: 1800 },
    ],
  }
  const next = {
    providers: [
      { id: 'opencode-go', windows: null, windowsError: 'HTTP 503' },
      { id: 'deepseek-account', balance: null, balanceError: '未登录' },
      { id: 'fresh', windows: null, windowsError: 'HTTP 500' },
    ],
  }
  const merged = t.mergeProviderPayload(previous, next, 3000)
  assert.deepEqual(plain(merged.providers[0].windows), oldWindows)
  assert.equal(merged.providers[0].windowStale, true)
  assert.equal(merged.providers[0].windowsError, 'HTTP 503')
  assert.equal(merged.providers[0].windowAt, 1800)
  assert.deepEqual(plain(merged.providers[1].balance), oldBalance)
  assert.equal(merged.providers[1].balanceStale, true)
  assert.equal(merged.providers[1].balanceAt, 1800)
  assert.equal(merged.providers[2].windows, null)
  assert.equal(merged.providers[2].windowStale, undefined)

  const fresh = t.mergeProviderPayload(previous, {
    providers: [{ id: 'fresh', windows: { fiveHour: { percent: 10 } } }],
  }, 3000)
  assert.equal(fresh.providers[0].windowAt, 3000)
  assert.equal(fresh.providers[0].windowStale, undefined)

  const recovered = t.mergeProviderPayload(previous, {
    providers: [{ id: 'opencode-go', windows: { fiveHour: { percent: 40 } } }],
  }, 3000)
  assert.equal(recovered.providers[0].windowAt, 3000)
  assert.equal(recovered.providers[0].windowStale, undefined)
}

{
  const states = t.buildWindowStates(
    { windows: { fiveHour: { percent: 27 }, weekly: { percent: 80, resetsAt: '2026-12-23T08:00:00.000Z' }, monthly: null } },
    Date.UTC(2026, 11, 20, 8, 0, 0),
    tr,
  )
  assert.equal(states[0].reset, '重置时间未知')
  assert.equal(states[1].reset, '3 天后重置')
  assert.equal(states[1].tone, 'warn')
  assert.equal(states[2].available, false)
}

{
  const now = Date.UTC(2026, 11, 20, 8, 0, 0)
  const deepseek = {
    id: 'deepseek-account',
    name: 'DeepSeek 官方',
    active: true,
    balance: {
      wallets: [{ currency: 'CNY', balance: '12.3' }],
      bonusWallets: [{ currency: 'CNY', balance: '2' }],
    },
    balanceAt: 1000,
  }
  const summary = t.summarizeOtherProvider(deepseek, now, tr)
  assert.equal(summary.kind, 'balance')
  assert.equal(summary.value, '¥12.30')
  assert.equal(summary.main.value, '¥12.30')
  assert.equal(summary.groups.length, 2)
  assert.equal(summary.stale, false)
  assert.equal(summary.dataAt, 1000)

  const bonusOnly = t.summarizeOtherProvider({
    ...deepseek,
    balance: { wallets: [], bonusWallets: [{ currency: 'CNY', balance: '2' }] },
  }, now, tr)
  assert.equal(bonusOnly.kind, 'balance')
  assert.equal(bonusOnly.value, null)
  assert.equal(bonusOnly.main, null)
  assert.equal(bonusOnly.groups.length, 1)
  assert.equal(bonusOnly.groups[0].value, '¥2.00')

  const windows = t.summarizeOtherProvider({
    id: 'windows-other',
    active: true,
    windows: { fiveHour: { percent: 27 }, weekly: { percent: 42 }, monthly: { percent: 90 } },
  }, now, tr)
  assert.equal(windows.kind, 'windows')
  assert.equal(windows.worst.remaining, 10)
  assert.equal(windows.worst.def.key, 'monthly')

  const volcano = { ...deepseek, id: 'volcengine', name: '火山引擎 Ark', windows: { fiveHour: { percent: 3 } }, balance: null }
  assert.equal(t.summarizeOtherProvider(volcano, now, tr), null)
  assert.equal(t.summarizeOtherProvider({ ...deepseek, active: false }, now, tr), null)
  assert.equal(t.summarizeOtherProvider({ id: 'no-data', active: true, windows: null, balance: null }, now, tr), null)
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const response = (payload, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  async json() { return payload },
})

function makeVisibilityDocument() {
  const listeners = new Set()
  return {
    visibilityState: 'visible',
    addEventListener(type, listener) {
      if (type === 'visibilitychange') listeners.add(listener)
    },
    removeEventListener(type, listener) {
      if (type === 'visibilitychange') listeners.delete(listener)
    },
    emit() {
      for (const listener of [...listeners]) listener()
    },
    listenerCount: () => listeners.size,
  }
}

function makeEventSourceClass() {
  const sources = []
  class FakeEventSource {
    constructor(url) {
      this.url = url
      this.closed = false
      this.onerror = null
      this.listeners = new Map()
      sources.push(this)
    }
    addEventListener(type, listener) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set())
      this.listeners.get(type).add(listener)
    }
    emit(type, payload) {
      const data = payload === undefined ? undefined : JSON.stringify(payload)
      for (const listener of [...(this.listeners.get(type) || [])]) listener({ type, data })
    }
    close() {
      this.closed = true
    }
  }
  return { FakeEventSource, sources }
}

{
  let nowValue = 1000
  let calls = 0
  let mode = 'first'
  const first = { providers: [{ id: 'opencode-go', windows: { fiveHour: { percent: 27 } } }] }
  const second = { providers: [{ id: 'opencode-go', windows: { fiveHour: { percent: 40 } } }] }
  const feed = t.createQuotaFeed({
    intervalMs: 60000,
    now: () => nowValue,
    fetchImpl: async () => {
      calls += 1
      if (mode === 'fail') return response({}, 503)
      return response(mode === 'second' ? second : first)
    },
  })
  let seenA = 0
  let seenB = 0
  const offA = feed.subscribe(() => { seenA += 1 })
  const offB = feed.subscribe(() => { seenB += 1 })
  await wait(0)
  assert.equal(calls, 1)
  assert.equal(feed.getSnapshot().status, 'ok')
  assert.equal(feed.getSnapshot().data.providers[0].windows.fiveHour.percent, 27)
  assert.equal(feed.getSnapshot().receivedAt, 1000)
  assert.equal(feed.getSnapshot().data.providers[0].windowAt, 1000)
  assert.equal(seenA, 1)
  assert.equal(seenB, 1)

  const previousData = feed.getSnapshot().data
  mode = 'fail'
  nowValue = 2000
  await feed.refresh()
  assert.equal(calls, 2)
  assert.equal(feed.getSnapshot().status, 'stale')
  assert.equal(feed.getSnapshot().data, previousData)
  assert.equal(feed.getSnapshot().receivedAt, 1000)
  assert.match(feed.getSnapshot().error, /HTTP 503/)
  assert.equal(seenA, 2)
  assert.equal(seenB, 2)

  mode = 'second'
  nowValue = 3000
  await feed.refresh()
  assert.equal(calls, 3)
  assert.equal(feed.getSnapshot().status, 'ok')
  assert.equal(feed.getSnapshot().error, null)
  assert.equal(feed.getSnapshot().data.providers[0].windows.fiveHour.percent, 40)
  assert.equal(feed.getSnapshot().receivedAt, 3000)
  assert.equal(feed.getSnapshot().data.providers[0].windowAt, 3000)

  offA()
  await feed.refresh()
  assert.equal(seenA, 3)
  assert.equal(seenB, 4)
  offB()
  feed.dispose()
}

{
  let calls = 0
  const feed = t.createQuotaFeed({
    intervalMs: 15,
    fetchImpl: async () => {
      calls += 1
      return response({ providers: [] })
    },
  })
  const off = feed.subscribe(() => {})
  await wait(55)
  assert.ok(calls >= 2, `polling should refresh, got ${calls}`)
  feed.dispose()
  const afterDispose = calls
  await wait(35)
  assert.equal(calls, afterDispose)
  off()
}

{
  let fetches = 0
  const feed = t.createQuotaFeed({
    intervalMs: 600000,
    fetchTimeoutMs: 20,
    fetchImpl: (url, init) => {
      fetches += 1
      if (fetches === 1) {
        return new Promise((resolve, reject) => {
          init.signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true })
        })
      }
      return Promise.resolve(response({ providers: [] }))
    },
  })
  const off = feed.subscribe(() => {})
  await wait(0)
  assert.equal(fetches, 1)
  await wait(50)
  assert.equal(feed.getSnapshot().status, 'error', 'a hung fetch should time out instead of freezing the feed')
  assert.equal(feed.getSnapshot().error, 'Request timed out')
  await feed.refresh()
  assert.equal(fetches, 2, 'the next refresh works after the timeout')
  assert.equal(feed.getSnapshot().status, 'ok')
  feed.dispose()
  off()
}

{
  const doc = makeVisibilityDocument()
  const { FakeEventSource, sources } = makeEventSourceClass()
  let nowValue = 1000000
  let fetches = 0
  const urls = []
  const feed = t.createQuotaFeed({
    intervalMs: 600000,
    signalCoalesceMs: 1,
    signalRetryMs: 25,
    document: doc,
    EventSource: FakeEventSource,
    now: () => nowValue,
    fetchImpl: async (url) => {
      fetches += 1
      urls.push(url)
      return response({ providers: [] })
    },
  })
  const off = feed.subscribe(() => {})
  await wait(0)
  sources[0].onerror()
  doc.visibilityState = 'hidden'
  doc.emit()
  await wait(40)
  assert.equal(sources.length, 1, 'hiding clears the pending reconnect timer')
  nowValue += 300000
  doc.visibilityState = 'visible'
  doc.emit()
  assert.equal(sources.length, 2)
  await wait(0)
  assert.equal(fetches, 2, 'stale visible data refreshes exactly once after an earlier stream error')
  assert.equal(urls[1], '/quota-board/data.json')
  sources[1].onopen()
  await wait(0)
  assert.equal(fetches, 2, 'the hidden-period stream error must not cause an extra catch-up fresh')
  feed.dispose()
  off()
}

{
  assert.equal(t.providerKind({
    id: 'deepseek-account',
    name: 'DeepSeek 官方',
    balance: null,
    balanceError: '未登录',
  }), 'error')
  assert.equal(t.providerKind({
    id: 'deepseek-account',
    name: 'DeepSeek 官方',
    balance: { wallets: [{ currency: 'CNY', balance: '1' }], bonusWallets: [] },
    balanceError: '刷新失败',
  }), 'balance')
}

const { __test: hostTest } = await import('../index.js')
{
  const existing = { calls: 3 }
  const merged = new Map([['opencode-go', existing]])
  hostTest.seedActiveProviders(merged, [
    { id: 'opencode-go' },
    { id: 'deepseek-account' },
    { id: 'session-title' },
  ])
  assert.equal(merged.get('opencode-go'), existing)
  assert.deepEqual(merged.get('deepseek-account'), {
    calls: 0,
    input: 0,
    output: 0,
    cache: 0,
    total: 0,
    models: new Map(),
    first: null,
    last: null,
    events: [],
  })
  assert.equal(merged.has('session-title'), false)
}

{
  assert.equal(t.refreshIntervalMs, 1800000)
  assert.equal(t.staleAfterMs, 300000)
  assert.equal(t.requestTimeoutMs, 15000)
  assert.equal(t.shouldRefreshOnDemand(1000, 1000 + 299999), false)
  assert.equal(t.shouldRefreshOnDemand(1000, 1000 + 300000), true)
  assert.equal(t.shouldRefreshOnDemand(0, 1), true)
  assert.equal(t.signalEvent, 'quota-changed')
}

{
  let nowValue = 1_000_000
  const doc = makeVisibilityDocument()
  let calls = 0
  const feed = t.createQuotaFeed({
    intervalMs: 40,
    staleAfterMs: 300000,
    document: doc,
    now: () => nowValue,
    fetchImpl: async () => {
      calls += 1
      return response({ providers: [] })
    },
  })
  const off = feed.subscribe(() => {})
  assert.equal(calls, 1)
  await wait(90)
  assert.ok(calls >= 2, `visible feed should poll, got ${calls}`)

  doc.visibilityState = 'hidden'
  doc.emit()
  const hiddenAt = calls
  await wait(110)
  assert.equal(calls, hiddenAt, 'hidden document should stop polling')

  nowValue += 300000
  doc.visibilityState = 'visible'
  doc.emit()
  await wait(0)
  assert.equal(calls, hiddenAt + 1, 'visible with stale data should refresh once')
  await wait(90)
  assert.ok(calls >= hiddenAt + 2, 'visible again should restart polling')
  feed.dispose()
  assert.equal(doc.listenerCount(), 0)
  const stoppedAt = calls
  await wait(80)
  assert.equal(calls, stoppedAt, 'dispose should stop polling after resume')
  off()
}

{
  let nowValue = 1_000_000
  let calls = 0
  const doc = makeVisibilityDocument()
  const feed = t.createQuotaFeed({
    intervalMs: 600000,
    document: doc,
    now: () => nowValue,
    fetchImpl: async () => {
      calls += 1
      return response({ providers: [] })
    },
  })
  const off = feed.subscribe(() => {})
  await wait(0)
  assert.equal(calls, 1)

  doc.visibilityState = 'hidden'
  doc.emit()
  nowValue += 299999
  doc.visibilityState = 'visible'
  doc.emit()
  await wait(0)
  assert.equal(calls, 1, 'returning to visible without stale data must not refresh')

  doc.visibilityState = 'hidden'
  doc.emit()
  nowValue += 1
  doc.visibilityState = 'visible'
  doc.emit()
  await wait(0)
  assert.equal(calls, 2, 'returning to visible at exactly five minutes refreshes once')
  feed.dispose()
  assert.equal(doc.listenerCount(), 0)
  off()
}

{
  let calls = 0
  const urls = []
  const doc = makeVisibilityDocument()
  const { FakeEventSource, sources } = makeEventSourceClass()
  const feed = t.createQuotaFeed({
    intervalMs: 600000,
    signalCoalesceMs: 20,
    signalRetryMs: 25,
    document: doc,
    EventSource: FakeEventSource,
    fetchImpl: async (url) => {
      calls += 1
      urls.push(url)
      return response({ providers: [] })
    },
  })
  const off = feed.subscribe(() => {})
  await wait(0)
  assert.equal(calls, 1)
  assert.equal(sources.length, 1)
  assert.equal(sources[0].url, '/quota-board/events')
  sources[0].onopen()
  await wait(0)
  assert.equal(calls, 1, 'initial SSE open should not duplicate the startup fetch')

  for (let i = 0; i < 50; i += 1) sources[0].emit(t.signalEvent, { at: 4242 })
  assert.equal(calls, 1, 'signals stay inside the one-second window')
  await wait(35)
  assert.equal(calls, 2, 'fifty signals in one window should produce one refresh')
  assert.equal(urls[1], '/quota-board/data.json?fresh=1&since=4242')

  sources[0].emit(t.signalEvent, { at: 5000 })
  doc.visibilityState = 'hidden'
  doc.emit()
  assert.equal(sources[0].closed, true, 'hidden should close the signal stream')
  const hiddenAt = calls
  await wait(40)
  assert.equal(calls, hiddenAt, 'hidden must discard pending signals and refresh nothing')

  doc.visibilityState = 'visible'
  doc.emit()
  assert.equal(sources.length, 2, 'visible should reconnect the signal stream')
  await wait(0)
  assert.equal(calls, hiddenAt, 'fresh visible data should not refetch immediately')

  sources[1].onerror()
  assert.equal(sources[1].closed, true)
  await wait(35)
  assert.equal(sources.length, 3, 'stream error should reconnect after the retry delay')
  assert.equal(calls, hiddenAt)
  sources[2].onopen()
  await wait(0)
  assert.equal(calls, hiddenAt + 1, 'a successful reconnect should catch up with one fresh refresh')
  assert.equal(urls.at(-1), '/quota-board/data.json?fresh=1', 'reconnect catch-up omits since so Host uses its own clock')
  feed.dispose()
  assert.equal(sources[2].closed, true)
  assert.equal(doc.listenerCount(), 0)
  off()
}

{
  const doc = makeVisibilityDocument()
  const { FakeEventSource, sources } = makeEventSourceClass()
  let release
  const gate = new Promise((resolve) => { release = resolve })
  const urls = []
  const feed = t.createQuotaFeed({
    intervalMs: 600000,
    signalCoalesceMs: 1,
    document: doc,
    EventSource: FakeEventSource,
    fetchImpl: async (url) => {
      urls.push(url)
      if (urls.length === 1) await gate
      return response({ providers: [] })
    },
  })
  const off = feed.subscribe(() => {})
  await wait(0)
  assert.equal(urls.length, 1)
  sources[0].emit(t.signalEvent, { at: 9000 })
  await wait(10)
  assert.equal(urls.length, 1, 'fresh request during an ordinary in-flight must queue, not overlap')
  release()
  await wait(10)
  assert.equal(urls.length, 2)
  assert.equal(urls[1], '/quota-board/data.json?fresh=1&since=9000')
  feed.dispose()
  off()
}

{
  let calls = 0
  let release
  const gate = new Promise((resolve) => { release = resolve })
  const feed = t.createQuotaFeed({
    intervalMs: 600000,
    fetchImpl: async () => {
      calls += 1
      await gate
      return response({ providers: [] })
    },
  })
  const first = feed.refresh()
  const second = feed.refresh()
  assert.equal(first, second)
  assert.equal(calls, 1)
  release()
  await first
  assert.equal(calls, 1)
  feed.dispose()
}

{
  let calls = 0
  const feed = t.createQuotaFeed({
    intervalMs: 600000,
    fetchImpl: () => {
      calls += 1
      if (calls === 1) throw new Error('synchronous transport failure')
      return Promise.resolve(response({ providers: [] }))
    },
  })
  await feed.refresh()
  assert.equal(feed.getSnapshot().status, 'error')
  assert.match(feed.getSnapshot().error, /synchronous transport failure/)
  await feed.refresh()
  assert.equal(calls, 2)
  assert.equal(feed.getSnapshot().status, 'ok')
  feed.dispose()
}

{
  const doc = makeVisibilityDocument()
  const { FakeEventSource, sources } = makeEventSourceClass()
  let fetches = 0
  let release
  const gate = new Promise((resolve) => { release = resolve })
  const urls = []
  const feed = t.createQuotaFeed({
    intervalMs: 600000,
    signalCoalesceMs: 1,
    document: doc,
    EventSource: FakeEventSource,
    fetchImpl: async (url) => {
      fetches += 1
      urls.push(url)
      if (fetches === 2) await gate
      return response({ providers: [] })
    },
  })
  const off = feed.subscribe(() => {})
  await wait(0)
  assert.equal(fetches, 1)
  sources[0].emit(t.signalEvent, { at: 111 })
  await wait(10)
  assert.equal(fetches, 2, 'the first fresh request is now in flight')
  sources[0].emit(t.signalEvent, { at: 222 })
  await wait(10)
  assert.equal(fetches, 2, 'a newer event during fresh in flight waits instead of overlapping')
  release()
  await wait(10)
  assert.equal(fetches, 3, 'the newer event gets one queued follow-up after the first fresh')
  assert.equal(urls[2], '/quota-board/data.json?fresh=1&since=222')
  feed.dispose()
  assert.equal(sources[0].closed, true)
  off()
}

{
  const doc = makeVisibilityDocument()
  const { FakeEventSource, sources } = makeEventSourceClass()
  let fetches = 0
  const urls = []
  const feed = t.createQuotaFeed({
    intervalMs: 600000,
    signalCoalesceMs: 1,
    document: doc,
    EventSource: FakeEventSource,
    fetchImpl: async (url) => {
      fetches += 1
      urls.push(url)
      if (fetches === 2) await new Promise(() => {})
      return response({ providers: [] })
    },
  })
  const keep = feed.subscribe(() => {})
  const offA = feed.subscribe(() => {})
  await wait(0)
  sources[0].emit(t.signalEvent, { at: 333 })
  await wait(10)
  offA()
  const offB = feed.subscribe(() => {})
  await wait(10)
  assert.equal(sources.length, 1, 'a retained feed keeps its signal stream across a dock remount')
  assert.equal(fetches, 2, 'the pending fresh survives a session switch')
  assert.equal(urls[1], '/quota-board/data.json?fresh=1&since=333')
  const callsAtRemount = fetches
  offB()
  const offC = feed.subscribe(() => {})
  await wait(10)
  assert.equal(fetches, callsAtRemount, 'a remount with a retained feed must not refetch')
  feed.dispose()
  offC()
  offB()
  keep()
}

{
  let fetches = 0
  const feed = t.createQuotaFeed({
    intervalMs: 600000,
    fetchImpl: async () => {
      fetches += 1
      return response({ providers: [] })
    },
  })
  const off = feed.subscribe(() => {})
  await wait(0)
  assert.equal(fetches, 1)
  off()
  await wait(0)
  const offAgain = feed.subscribe(() => {})
  await wait(0)
  assert.equal(fetches, 1, 'resubscribing with a completed fresh snapshot must not refetch')
  feed.dispose()
  offAgain()
}

{
  const doc = makeVisibilityDocument()
  const { FakeEventSource, sources } = makeEventSourceClass()
  let fetches = 0
  let aborted = false
  const feed = t.createQuotaFeed({
    intervalMs: 600000,
    document: doc,
    EventSource: FakeEventSource,
    fetchImpl: (url, init) => {
      fetches += 1
      if (fetches === 1) {
        return new Promise((resolve, reject) => {
          init.signal.addEventListener('abort', () => {
            aborted = true
            reject(new Error('aborted'))
          }, { once: true })
        })
      }
      return Promise.resolve(response({ providers: [] }))
    },
  })
  const off = feed.subscribe(() => {})
  await wait(0)
  doc.visibilityState = 'hidden'
  doc.emit()
  await wait(0)
  assert.equal(aborted, true, 'hiding should abort the in-flight quota request')
  assert.equal(feed.getSnapshot().status, 'idle')
  assert.equal(sources[0].closed, true)
  doc.visibilityState = 'visible'
  doc.emit()
  await wait(0)
  assert.equal(fetches, 2, 'visible again with no successful snapshot should refresh')
  assert.equal(feed.getSnapshot().status, 'ok')
  feed.dispose()
  assert.equal(doc.listenerCount(), 0)
  off()
}

{
  const cache = new Map()
  const inFlight = new Map()
  let calls = 0
  const load = async () => {
    calls += 1
    return { n: calls }
  }
  assert.equal((await hostTest.cachedRemote(cache, inFlight, 'x', 1000, false, load)).n, 1)
  assert.equal((await hostTest.cachedRemote(cache, inFlight, 'x', 1000 + 59999, false, load)).n, 1)
  assert.equal(calls, 1)
  assert.equal((await hostTest.cachedRemote(cache, inFlight, 'x', 1000 + 60000, false, load)).n, 2)
  assert.equal((await hostTest.cachedRemote(cache, inFlight, 'x', 63000, true, load, 62000)).n, 3)

  const sharedCache = new Map()
  const sharedFlight = new Map()
  let loadCalls = 0
  let release
  const gate = new Promise((resolve) => { release = resolve })
  const shared = async () => {
    loadCalls += 1
    await gate
    return { shared: true }
  }
  const one = hostTest.cachedRemote(sharedCache, sharedFlight, 'y', 1000, true, shared)
  const two = hostTest.cachedRemote(sharedCache, sharedFlight, 'y', 1000, true, shared)
  await wait(0)
  assert.equal(loadCalls, 1, 'concurrent fresh loads share one upstream call')
  assert.equal(sharedFlight.size, 1)
  release()
  const together = await Promise.all([one, two])
  assert.equal(together[0].shared, true)
  assert.equal(together[1].shared, true)
  assert.equal(loadCalls, 1)
  assert.equal(sharedFlight.size, 0)
}

{
  const cache = new Map()
  const inFlight = new Map()
  let calls = 0
  let release
  const gate = new Promise((resolve) => { release = resolve })
  const load = async () => {
    calls += 1
    if (calls === 1) await gate
    return { n: calls }
  }
  const normal = hostTest.cachedRemote(cache, inFlight, 'z', 1000, false, load)
  await wait(0)
  assert.equal(calls, 1)
  const freshOne = hostTest.cachedRemote(cache, inFlight, 'z', 2000, true, load, 1500)
  const freshTwo = hostTest.cachedRemote(cache, inFlight, 'z', 2000, true, load, 1500)
  const normalDuringQueue = hostTest.cachedRemote(cache, inFlight, 'z', 2000, false, load)
  await wait(0)
  assert.equal(calls, 1, 'fresh arriving during an older normal read waits for one follow-up')
  release()
  const [first, second, third, fourth] = await Promise.all([normal, freshOne, freshTwo, normalDuringQueue])
  assert.equal(calls, 2, 'two pages reporting the same event share one follow-up')
  assert.equal(first.n, 1)
  assert.equal(second.n, 2)
  assert.equal(third.n, 2)
  assert.equal(fourth.n, 2, 'a normal caller arriving while a fresh is queued joins the fresh result')
  assert.equal(cache.get('z').value.n, 2)
  assert.equal(inFlight.size, 0)
}

{
  const cache = new Map()
  const inFlight = new Map()
  let calls = 0
  let release
  const gate = new Promise((resolve) => { release = resolve })
  const load = async () => {
    calls += 1
    if (calls === 1) await gate
    return { n: calls }
  }
  const one = hostTest.cachedRemote(cache, inFlight, 'q', 5000, true, load, 4000)
  await wait(0)
  assert.equal(calls, 1)
  const two = hostTest.cachedRemote(cache, inFlight, 'q', 5100, true, load, 4000)
  await wait(0)
  assert.equal(calls, 1, 'another page with the same event reuses the post-event load')
  release()
  await Promise.all([one, two])
  assert.equal(calls, 1)
}

{
  const cache = new Map()
  const inFlight = new Map()
  let calls = 0
  let release
  const gate = new Promise((resolve) => { release = resolve })
  const load = async () => {
    calls += 1
    if (calls === 1) await gate
    return { n: calls }
  }
  const one = hostTest.cachedRemote(cache, inFlight, 'r', 5000, true, load, 4000)
  await wait(0)
  assert.equal(calls, 1)
  const two = hostTest.cachedRemote(cache, inFlight, 'r', 5500, true, load, 5200)
  await wait(0)
  assert.equal(calls, 1, 'a newer event queues after the in-flight fresh load')
  release()
  assert.equal((await one).n, 1)
  assert.equal((await two).n, 2)
  assert.equal(calls, 2)
  assert.equal(inFlight.size, 0)
}

{
  const cache = new Map()
  const inFlight = new Map()
  let calls = 0
  let release
  const gate = new Promise((resolve) => { release = resolve })
  const load = async () => {
    calls += 1
    if (calls === 1) await gate
    return { n: calls }
  }
  const started = Date.now()
  const one = hostTest.cachedRemote(cache, inFlight, 'gap', started, true, load, started)
  await wait(0)
  assert.equal(calls, 1)
  const eventAt = Math.max(started + 1, Date.now())
  const two = hostTest.cachedRemote(cache, inFlight, 'gap', eventAt, true, load, eventAt)
  release()
  assert.equal((await one).n, 1)
  assert.equal((await two).n, 2)
  assert.ok(Date.now() - started >= 800, 'queued follow-up also respects the one-second load spacing')
  assert.equal(inFlight.size, 0)
}

{
  const cache = new Map()
  const inFlight = new Map()
  let calls = 0
  const load = async () => ({ n: (calls += 1) })
  const startedAt = Date.now() - 10
  assert.equal((await hostTest.cachedRemote(cache, inFlight, 'cool', startedAt, false, load)).n, 1)
  const waitStart = Date.now()
  const fresh = await hostTest.cachedRemote(cache, inFlight, 'cool', waitStart, true, load, waitStart)
  assert.equal(fresh.n, 2)
  assert.ok(Date.now() - waitStart >= 700, 'Host caps forced loads to one per coalescing second')
}

{
  const windowsCalls = []
  const balanceCalls = []
  const result = await hostTest.quotaSummary(4242, true, {
    sources: [
      { id: 'opencode-go', name: 'OpenCode Go' },
      { id: 'volcengine', name: '火山引擎 Ark' },
      { id: 'session-title', name: 'hidden internal' },
      { id: 'dormant', name: 'dormant', active: false },
      { id: 'deepseek-account', name: 'DeepSeek 官方' },
      { id: 'opencode-go', name: 'duplicate' },
    ],
    windowsFor: async (id, now, fresh, since) => {
      windowsCalls.push({ id, now, fresh, since })
      return { error: null, windows: { fiveHour: { percent: 10 }, weekly: null, monthly: null } }
    },
    balanceFor: async (now, fresh, since) => {
      balanceCalls.push({ now, fresh, since })
      return { error: null, balance: { wallets: [{ currency: 'CNY', balance: '1' }], bonusWallets: [] } }
    },
  }, 4000)
  assert.deepEqual(result.providers.map((provider) => provider.id), ['opencode-go', 'deepseek-account'])
  assert.deepEqual(windowsCalls, [{ id: 'opencode-go', now: 4242, fresh: true, since: 4000 }])
  assert.deepEqual(balanceCalls, [{ now: 4242, fresh: true, since: 4000 }])
  assert.equal(result.providers[0].windows.fiveHour.percent, 10)
  assert.equal(result.providers[1].balance.wallets[0].balance, '1')
  assert.equal('totals' in result, false)
  for (const removed of ['local', 'models', 'calls', 'total']) {
    assert.equal(removed in result.providers[0], false, `quota-only payload must not include ${removed}`)
  }
}

{
  const makeRes = () => ({
    code: 0,
    headers: null,
    chunks: [],
    ended: false,
    close: null,
    writeHead(code, headers) { this.code = code; this.headers = headers },
    write(chunk) { this.chunks.push(chunk) },
    end() { this.ended = true },
    on(type, listener) { if (type === 'close') this.close = listener },
  })
  const hub = hostTest.createSignalHub({ keepAliveMs: 10, now: () => 42 })
  const res = makeRes()
  hub.attach({ method: 'GET' }, res)
  assert.equal(hub.size(), 1)
  assert.equal(res.code, 200)
  assert.match(res.headers['content-type'], /^text\/event-stream/)
  hub.broadcast()
  assert.match(res.chunks.join(''), /event: quota-changed\n/)
  assert.match(res.chunks.join(''), /"at":42/)
  await wait(25)
  assert.match(res.chunks.join(''), /: keep-alive/)
  res.close()
  assert.equal(hub.size(), 0)
  const before = res.chunks.length
  hub.broadcast()
  assert.equal(res.chunks.length, before)

  const second = makeRes()
  hub.attach({ method: 'GET' }, second)
  hub.closeAll()
  assert.equal(hub.size(), 0)
  assert.equal(second.ended, true)

  const slowHub = hostTest.createSignalHub({ keepAliveMs: 0 })
  const slow = makeRes()
  slow.write = () => false
  slowHub.attach({ method: 'GET' }, slow)
  assert.equal(slowHub.size(), 0, 'a backed-up stream should be closed instead of buffering')
  assert.equal(slow.ended, true)

  assert.equal(hostTest.isFreshRequest({ url: '/quota-board/data.json?fresh=1' }), true)
  assert.equal(hostTest.isFreshRequest({ url: '/quota-board/data.json' }), false)
  assert.equal(hostTest.isFreshRequest(null), false)
  assert.equal(hostTest.freshSinceOf({ url: '/quota-board/data.json?fresh=1&since=1766000000000' }), 1766000000000)
  assert.equal(hostTest.freshSinceOf({ url: '/quota-board/data.json?fresh=1&since=nope' }), null)
  assert.equal(hostTest.freshSinceOf(null), null)
  assert.equal(await hostTest.withTimeout(Promise.resolve(7), 100, 'slow'), 7)
  await assert.rejects(hostTest.withTimeout(new Promise(() => {}), 20, 'slow'), /slow/)
  assert.throws(() => hostTest.activeQuotaProviders(() => { throw new Error('providers unavailable') }), /providers unavailable/)
}

console.log('quota-watch tests: PASS')
