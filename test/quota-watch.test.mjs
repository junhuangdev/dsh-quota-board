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
  const { __test: hostTest } = await import('../index.js')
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
  assert.equal(t.refreshIntervalMs, 300000)
  assert.equal(t.shouldRefreshOnOpen(1000, 1000 + 299999), false)
  assert.equal(t.shouldRefreshOnOpen(1000, 1000 + 300000), true)
  assert.equal(t.shouldRefreshOnOpen(0, 1), true)

  const listeners = new Set()
  const doc = {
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
  }
  let calls = 0
  const feed = t.createQuotaFeed({
    intervalMs: 40,
    document: doc,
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

  doc.visibilityState = 'visible'
  doc.emit()
  await wait(0)
  assert.equal(calls, hiddenAt + 1, 'visible again should refresh immediately')
  await wait(90)
  assert.ok(calls >= hiddenAt + 2, 'visible again should restart polling')
  feed.dispose()
  assert.equal(listeners.size, 0)
  const stoppedAt = calls
  await wait(80)
  assert.equal(calls, stoppedAt, 'dispose should stop polling after resume')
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

console.log('quota-watch tests: PASS')
