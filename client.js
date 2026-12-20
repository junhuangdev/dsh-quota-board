window.__ModuleLoader__.load({
  id: 'dsh-quota-board',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { Fragment, useEffect, useId, useRef, useState, useSyncExternalStore } = React

    const NS = 'quota-board'
    const DATA_URL = '/quota-board/data.json'
    const SIGNAL_URL = '/quota-board/events'
    const SIGNAL_EVENT = 'quota-changed'
    const REFRESH_MS = 30 * 60 * 1000
    const STALE_REFRESH_MS = 5 * 60 * 1000
    const SIGNAL_COALESCE_MS = 1000
    const SIGNAL_RETRY_MS = 30 * 1000
    const FETCH_TIMEOUT_MS = 15 * 1000
    const LEGACY_PANEL_ID = 'view-4a857444-quota-board'
    const WINDOWS = [
      { key: 'fiveHour', shortKey: 'fiveHourShort', labelKey: 'fiveHourLabel' },
      { key: 'weekly', shortKey: 'weekShort', labelKey: 'weekLabel' },
      { key: 'monthly', shortKey: 'monthShort', labelKey: 'monthLabel' },
    ]
    const HIDDEN_PROVIDER_IDS = new Set(['volcengine'])

    const DICT = {
      zh: {
        _lang: 'zh',
        remaining: '还剩',
        quotaRemainingTitle: '额度还剩',
        quotaOverviewTitle: '额度总览',
        otherQuotas: '其他额度',
        tightest: '最紧',
        sourceCount: '{n} 家',
        accountBadge: '账号',
        planBadge: '套餐',
        balance: '余额',
        fiveHourShort: '5小时',
        weekShort: '周',
        monthShort: '月',
        fiveHourLabel: '5 小时额度',
        weekLabel: '周额度',
        monthLabel: '月额度',
        usedPct: '已用 {n}%',
        exhausted: '已用尽',
        resetsIn: '{time}后重置',
        resetsNow: '即将重置',
        exhaustedRecover: '已用尽 · {time}后恢复',
        durationDays: '{d} 天',
        durationDaysHours: '{d} 天 {h} 小时',
        durationHours: '{h} 小时',
        durationHoursMinutes: '{h} 小时 {m} 分钟',
        durationMinutes: '{m} 分钟',
        durationSoon: '不到 1 分钟',
        resetUnknown: '重置时间未知',
        currentModelPlan: '当前模型所用套餐',
        currentModelAccount: '当前模型所用账号',
        updatedAt: '更新于 {time}',
        refreshEvery: '每 30 分钟自动刷新 · 任务结束后更新',
        stale: '刷新失败，显示上次结果',
        staleAt: '刷新失败，显示 {time} 的结果',
        staleTag: '上次结果',
        staleTagShort: '上次',
        refreshFailed: '额度刷新失败',
        unavailable: '额度暂不可用',
        quotaDetails: '额度详情',
        expandHint: '点击查看明细',
        collapseHint: '点击收起明细',
        noValue: '—',
        noWindowData: '暂无数据',
        rechargeBalance: '充值余额',
        bonusBalance: '赠金余额',
      },
      en: {
        _lang: 'en',
        remaining: 'left',
        quotaRemainingTitle: 'Quota remaining',
        quotaOverviewTitle: 'Quota overview',
        otherQuotas: 'Other quotas',
        tightest: 'lowest',
        sourceCount: '{n} providers',
        accountBadge: 'Account',
        planBadge: 'Plan',
        balance: 'Balance',
        fiveHourShort: '5h',
        weekShort: 'Weekly',
        monthShort: 'Monthly',
        fiveHourLabel: '5-hour quota',
        weekLabel: 'Weekly quota',
        monthLabel: 'Monthly quota',
        usedPct: '{n}% used',
        exhausted: 'Depleted',
        resetsIn: 'resets in {time}',
        resetsNow: 'resetting soon',
        exhaustedRecover: 'Depleted · resets in {time}',
        durationDays: '{d}d',
        durationDaysHours: '{d}d {h}h',
        durationHours: '{h}h',
        durationHoursMinutes: '{h}h {m}m',
        durationMinutes: '{m}m',
        durationSoon: '<1m',
        resetUnknown: 'Reset time unknown',
        currentModelPlan: 'current model plan',
        currentModelAccount: 'current model account',
        updatedAt: 'Updated {time}',
        refreshEvery: 'refreshes every 30 min and after tasks',
        stale: 'Refresh failed — showing last result',
        staleAt: 'Refresh failed — showing result from {time}',
        staleTag: 'Last result',
        staleTagShort: 'Last',
        refreshFailed: 'Quota refresh failed',
        unavailable: 'Quota unavailable',
        quotaDetails: 'Quota details',
        expandHint: 'click for details',
        collapseHint: 'click to collapse',
        noValue: '—',
        noWindowData: 'No data',
        rechargeBalance: 'Recharge balance',
        bonusBalance: 'Bonus balance',
      },
    }

    function formatText(template, values) {
      if (typeof template !== 'string') return ''
      if (!values) return template
      return template.replace(/\{(\w+)\}/g, (match, key) => (
        Object.prototype.hasOwnProperty.call(values, key) ? String(values[key]) : match
      ))
    }

    function remainingOfWindow(entry) {
      if (!entry || typeof entry.percent !== 'number' || !Number.isFinite(entry.percent)) return null
      const used = Math.min(100, Math.max(0, Math.round(entry.percent)))
      const remaining = 100 - used
      return {
        used,
        remaining,
        tone: remaining <= 0 ? 'danger' : remaining <= 20 ? 'warn' : 'ok',
      }
    }

    function toneForRemaining(remaining) {
      if (typeof remaining !== 'number' || !Number.isFinite(remaining)) return 'ok'
      if (remaining <= 0) return 'danger'
      if (remaining <= 20) return 'warn'
      return 'ok'
    }

    function durationParts(resetsAt, now) {
      let at = Number.NaN
      if (typeof resetsAt === 'number') at = resetsAt
      else if (typeof resetsAt === 'string') at = Date.parse(resetsAt)
      if (!Number.isFinite(at)) return null
      const diff = at - now
      if (diff <= 0) return { overdue: true, days: 0, hours: 0, minutes: 0 }
      const totalMinutes = Math.max(1, Math.floor(diff / 60000))
      return {
        overdue: false,
        days: Math.floor(totalMinutes / 1440),
        hours: Math.floor((totalMinutes % 1440) / 60),
        minutes: totalMinutes % 60,
      }
    }

    function durationWords(parts, tr) {
      if (parts.days > 0) {
        return parts.hours > 0
          ? tr('durationDaysHours', { d: parts.days, h: parts.hours })
          : tr('durationDays', { d: parts.days })
      }
      if (parts.hours > 0) {
        return parts.minutes > 0
          ? tr('durationHoursMinutes', { h: parts.hours, m: parts.minutes })
          : tr('durationHours', { h: parts.hours })
      }
      if (parts.minutes > 0) return tr('durationMinutes', { m: parts.minutes })
      return tr('durationSoon')
    }

    function resetPhrase(resetsAt, now, tr, exhausted) {
      const parts = durationParts(resetsAt, now)
      if (!parts) return exhausted ? tr('exhausted') : null
      if (parts.overdue) return exhausted ? tr('exhausted') : tr('resetsNow')
      const words = durationWords(parts, tr)
      return formatText(tr(exhausted ? 'exhaustedRecover' : 'resetsIn'), { time: words })
    }

    function hasWindowData(windows) {
      return Boolean(windows) && WINDOWS.some((def) => remainingOfWindow(windows[def.key]) !== null)
    }

    function money(wallet) {
      if (!wallet) return ''
      const symbol = wallet.currency === 'USD' ? '$' : wallet.currency === 'CNY' ? '¥' : `${wallet.currency || ''} `
      const value = Number(wallet.balance)
      return `${symbol}${Number.isFinite(value) ? value.toFixed(2) : wallet.balance}`
    }

    function balanceGroups(balance) {
      if (!balance) return []
      const normal = Array.isArray(balance.wallets)
        ? balance.wallets.filter((wallet) => wallet && wallet.balance !== null && wallet.balance !== undefined)
        : []
      const bonus = Array.isArray(balance.bonusWallets)
        ? balance.bonusWallets.filter((wallet) => wallet && wallet.balance !== null && wallet.balance !== undefined)
        : []
      const groups = []
      if (normal.length > 0) groups.push({ key: 'recharge', labelKey: 'rechargeBalance', value: normal.map(money).join(' · ') })
      if (bonus.length > 0) groups.push({ key: 'bonus', labelKey: 'bonusBalance', value: bonus.map(money).join(' · ') })
      return groups
    }

    function providerKind(provider) {
      if (!provider) return null
      if (hasWindowData(provider.windows)) return 'windows'
      if (balanceGroups(provider.balance).length > 0) return 'balance'
      if (typeof provider.windowsError === 'string' && provider.windowsError.length > 0) return 'error'
      if (typeof provider.balanceError === 'string' && provider.balanceError.length > 0) return 'error'
      return null
    }

    function mergeProviderPayload(previous, next, at) {
      if (!next || !Array.isArray(next.providers)) return previous || next
      const stamp = typeof at === 'number' && Number.isFinite(at) ? at : null
      const oldProviders = new Map(
        ((previous && Array.isArray(previous.providers) && previous.providers) || []).map((provider) => [provider.id, provider]),
      )
      return {
        ...next,
        providers: next.providers.map((provider) => {
          const old = oldProviders.get(provider.id)
          const merged = { ...provider }
          if (hasWindowData(provider.windows)) {
            if (stamp !== null) merged.windowAt = stamp
          } else if (old && provider.windowsError && hasWindowData(old.windows)) {
            merged.windows = old.windows
            merged.windowStale = true
            merged.windowAt = old.windowAt ?? old.windowStaleAt ?? (previous && previous.receivedAt) ?? null
          }
          if (balanceGroups(provider.balance).length > 0) {
            if (stamp !== null) merged.balanceAt = stamp
          } else if (old && provider.balanceError && balanceGroups(old.balance).length > 0) {
            merged.balance = old.balance
            merged.balanceStale = true
            merged.balanceAt = old.balanceAt ?? old.balanceStaleAt ?? (previous && previous.receivedAt) ?? null
          }
          return merged
        }),
      }
    }

    function createQuotaFeed(options) {
      const opts = options || {}
      const fetchImpl = opts.fetchImpl || ((url, init) => fetch(url, init))
      const getNow = opts.now || (() => Date.now())
      const intervalMs = opts.intervalMs || REFRESH_MS
      const staleAfterMs = opts.staleAfterMs || STALE_REFRESH_MS
      const signalCoalesceMs = opts.signalCoalesceMs ?? SIGNAL_COALESCE_MS
      const signalRetryMs = opts.signalRetryMs ?? SIGNAL_RETRY_MS
      const fetchTimeoutMs = opts.fetchTimeoutMs ?? FETCH_TIMEOUT_MS
      const doc = opts.document || (typeof document !== 'undefined' ? document : null)
      const EventSourceImpl = opts.EventSource !== undefined
        ? opts.EventSource
        : (typeof document !== 'undefined' && typeof EventSource !== 'undefined' ? EventSource : null)
      const listeners = new Set()
      let snapshot = { status: 'idle', data: null, error: null, receivedAt: 0 }
      let timer = null
      let visibleListener = null
      let inFlight = null
      let inFlightController = null
      let inFlightTimeout = null
      let queuedFresh = null
      let started = false
      let signalSource = null
      let signalTimer = null
      let signalRetryTimer = null
      let signalSince = null
      let signalNeedsCatchup = false

      function publish(patch) {
        snapshot = { ...snapshot, ...patch }
        for (const listener of [...listeners]) listener()
      }

      function refresh(options) {
        const fresh = Boolean(options && options.fresh)
        const since = fresh && Number.isFinite(options && options.since) ? options.since : null
        if (inFlight) {
          if (fresh) {
            if (queuedFresh === null) queuedFresh = { since }
            else if (since === null) queuedFresh.since = null
            else if (queuedFresh.since !== null) queuedFresh.since = Math.max(queuedFresh.since, since)
          }
          return inFlight
        }
        const controller = typeof AbortController !== 'undefined' ? new AbortController() : null
        let timedOut = false
        const timeoutId = controller && fetchTimeoutMs > 0
          ? setTimeout(() => {
            timedOut = true
            try { controller.abort() } catch (_error) {}
          }, fetchTimeoutMs)
          : null
        const current = (async () => {
          try {
            const suffix = since === null ? '?fresh=1' : `?fresh=1&since=${encodeURIComponent(Math.floor(since))}`
            const url = fresh ? `${DATA_URL}${suffix}` : DATA_URL
            const response = await fetchImpl(url, {
              cache: 'no-store',
              signal: controller ? controller.signal : undefined,
            })
            if (controller && controller.signal.aborted) return snapshot
            if (!response.ok) throw new Error(`HTTP ${response.status}`)
            const payload = await response.json()
            if (controller && controller.signal.aborted) return snapshot
            if (!payload || typeof payload !== 'object' || !Array.isArray(payload.providers)) {
              throw new Error('Invalid quota response')
            }
            const receivedAt = getNow()
            publish({
              status: 'ok',
              data: mergeProviderPayload(snapshot.data, payload, receivedAt),
              error: null,
              receivedAt,
            })
          } catch (error) {
            if (controller && controller.signal.aborted && !timedOut) return snapshot
            publish({
              status: snapshot.data ? 'stale' : 'error',
              error: timedOut ? 'Request timed out' : (error && error.message) || String(error),
            })
          }
          return snapshot
        })()
        inFlight = current
        inFlightController = controller
        inFlightTimeout = timeoutId
        const finish = () => {
          if (timeoutId !== null) clearTimeout(timeoutId)
          if (inFlightTimeout === timeoutId) inFlightTimeout = null
          if (inFlight !== current) return
          inFlight = null
          inFlightController = null
          if (queuedFresh !== null) {
            const nextSince = queuedFresh.since
            queuedFresh = null
            if (started && isVisible()) {
              void refresh(nextSince === null ? { fresh: true } : { fresh: true, since: nextSince })
            }
          }
        }
        void current.then(finish, finish)
        return current
      }

      function isVisible() {
        return !doc || doc.visibilityState === 'visible'
      }

      function dataNeedsRefresh() {
        return shouldRefreshOnDemand(snapshot.receivedAt, getNow(), staleAfterMs)
      }

      function armTimer() {
        if (timer === null) timer = setInterval(() => { void refresh() }, intervalMs)
      }

      function disarmTimer() {
        if (timer !== null) clearInterval(timer)
        timer = null
      }

      function abortInFlight() {
        if (!inFlight) return
        if (inFlightTimeout !== null) clearTimeout(inFlightTimeout)
        inFlightTimeout = null
        const controller = inFlightController
        inFlight = null
        inFlightController = null
        if (controller) {
          try { controller.abort() } catch (_error) {}
        }
      }

      function disconnectSignal() {
        if (signalTimer !== null) clearTimeout(signalTimer)
        signalTimer = null
        signalSince = null
        signalNeedsCatchup = false
        if (signalRetryTimer !== null) clearTimeout(signalRetryTimer)
        signalRetryTimer = null
        if (signalSource) {
          const source = signalSource
          signalSource = null
          try {
            if (typeof source.close === 'function') source.close()
          } catch (_error) {}
        }
      }

      function scheduleSignalRetry() {
        if (signalRetryTimer !== null || !started || !isVisible() || !EventSourceImpl) return
        signalRetryTimer = setTimeout(() => {
          signalRetryTimer = null
          connectSignal()
        }, signalRetryMs)
      }

      function connectSignal() {
        if (!EventSourceImpl || !started || !isVisible() || signalSource) return
        let source
        try {
          source = new EventSourceImpl(SIGNAL_URL)
        } catch (_error) {
          signalNeedsCatchup = true
          scheduleSignalRetry()
          return
        }
        signalSource = source
        source.onopen = () => {
          if (signalSource !== source || !signalNeedsCatchup) return
          signalNeedsCatchup = false
          if (started && isVisible()) void refresh({ fresh: true })
        }
        if (typeof source.addEventListener === 'function') {
          source.addEventListener(SIGNAL_EVENT, (message) => {
            if (!started || !isVisible()) return
            let at = null
            try {
              const payload = JSON.parse(message && message.data)
              if (Number.isFinite(payload && payload.at)) at = payload.at
            } catch (_error) {}
            if (at !== null) signalSince = signalSince === null ? at : Math.max(signalSince, at)
            if (signalTimer !== null) return
            signalTimer = setTimeout(() => {
              signalTimer = null
              const since = signalSince
              signalSince = null
              if (started && isVisible()) {
                void refresh(since === null ? { fresh: true } : { fresh: true, since })
              }
            }, signalCoalesceMs)
          })
        }
        source.onerror = () => {
          if (signalSource !== source) return
          signalSource = null
          signalNeedsCatchup = true
          try {
            if (typeof source.close === 'function') source.close()
          } catch (_error) {}
          scheduleSignalRetry()
        }
      }

      function resumeVisible() {
        armTimer()
        const needsData = dataNeedsRefresh()
        const catchup = needsData && signalNeedsCatchup
        if (catchup) signalNeedsCatchup = false
        connectSignal()
        if (needsData) void refresh(catchup ? { fresh: true } : undefined)
      }

      function start() {
        if (started) return
        started = true
        if (doc) {
          visibleListener = () => {
            if (!started) return
            if (isVisible()) {
              resumeVisible()
            } else {
              disarmTimer()
              queuedFresh = null
              disconnectSignal()
              abortInFlight()
            }
          }
          doc.addEventListener('visibilitychange', visibleListener)
        }
        if (isVisible()) resumeVisible()
      }

      function stop() {
        if (!started) return
        started = false
        disarmTimer()
        disconnectSignal()
        queuedFresh = null
        signalNeedsCatchup = false
        abortInFlight()
        if (doc && visibleListener) doc.removeEventListener('visibilitychange', visibleListener)
        visibleListener = null
      }

      function subscribe(listener) {
        listeners.add(listener)
        if (listeners.size === 1) start()
        return () => {
          listeners.delete(listener)
          if (listeners.size === 0) stop()
        }
      }

      function dispose() {
        stop()
        listeners.clear()
      }

      return {
        getSnapshot: () => snapshot,
        subscribe,
        refresh,
        dispose,
      }
    }

    function formatClock(timestamp, lang) {
      if (!timestamp) return '—'
      try {
        return new Intl.DateTimeFormat(lang === 'en' ? 'en-US' : 'zh-CN', {
          hour: '2-digit',
          minute: '2-digit',
          hour12: false,
        }).format(new Date(timestamp))
      } catch (_error) {
        return '—'
      }
    }

    function shouldRefreshOnDemand(receivedAt, now, staleAfterMs = STALE_REFRESH_MS) {
      return !receivedAt || now - receivedAt >= staleAfterMs
    }

    const CSS = `
.dsh-quota-watch {
  --quota-normal-tone: color-mix(in srgb, var(--dsw-alias-state-business-primary) 75%, var(--dsw-alias-label-primary));
  --quota-warn-tone: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 55%, var(--dsw-alias-label-primary));
  --quota-danger-tone: color-mix(in srgb, var(--dsw-alias-state-error-primary) 60%, var(--dsw-alias-label-primary));
  --quota-tone: var(--quota-normal-tone);
  position: relative;
  width: calc(100% - var(--dsh-composer-side-clearance) - var(--dsh-composer-side-clearance));
  max-width: var(--dsh-composer-card-max-width);
  margin: 0 auto;
  display: flex;
  justify-content: flex-end;
  container-type: inline-size;
  container-name: dsh-quota-watch;
  box-sizing: border-box;
  font: inherit;
  line-height: 1.4;
}
.dsh-quota-watch[data-tone="warn"] { --quota-tone: var(--quota-warn-tone); }
.dsh-quota-watch[data-tone="danger"] { --quota-tone: var(--quota-danger-tone); }
.dsh-quota-watch *,
.dsh-quota-watch *::before,
.dsh-quota-watch *::after { box-sizing: border-box; }
.dsh-quota-watch-strip {
  display: inline-flex;
  align-items: center;
  max-width: 100%;
  height: 32px;
  min-height: 32px;
  padding: 0 8px 0 9px;
  border: 1px solid var(--dsw-alias-border-l3);
  border-radius: 11px;
  background: var(--dsw-alias-bg-layer-1);
  background: color-mix(in srgb, var(--dsw-alias-state-business-primary) 4%, var(--dsw-alias-bg-layer-1));
  color: var(--dsw-alias-label-primary);
  box-shadow: var(--dsw-shadow-lv1);
  font: inherit;
  font-size: 12px;
  line-height: 1;
  white-space: nowrap;
  cursor: pointer;
  appearance: none;
  transition: background-color .14s ease, border-color .14s ease, box-shadow .14s ease;
}
.dsh-quota-watch-strip:hover {
  border-color: var(--dsw-alias-border-l2);
  background: var(--dsw-alias-bg-layer-2);
  background: color-mix(in srgb, var(--dsw-alias-state-business-primary) 8%, var(--dsw-alias-bg-layer-1));
}
.dsh-quota-watch-strip:focus-visible {
  outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));
  outline-offset: 2px;
}
.dsh-quota-watch-gauge {
  --quota-remain: 0;
  width: 15px;
  height: 15px;
  flex: none;
  margin-right: 7px;
  border-radius: 50%;
  background: conic-gradient(var(--quota-tone) calc(var(--quota-remain) * 1%), var(--dsw-alias-border-l3) 0);
  -webkit-mask: radial-gradient(farthest-side, transparent calc(100% - 4px), #000 calc(100% - 4px));
  mask: radial-gradient(farthest-side, transparent calc(100% - 4px), #000 calc(100% - 4px));
}
.dsh-quota-watch-coin,
.dsh-quota-watch-alert {
  width: 15px;
  height: 15px;
  flex: none;
  margin-right: 7px;
  display: grid;
  place-items: center;
  border: 1px solid var(--quota-tone);
  border-radius: 50%;
  color: var(--quota-tone);
  font-size: 9px;
  font-weight: 700;
  line-height: 1;
}
.dsh-quota-watch-alert { font-size: 10px; font-weight: 750; }
.dsh-quota-watch-provider {
  min-width: 0;
  max-width: 150px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--dsw-alias-label-primary);
  font-size: 12px;
  font-weight: 650;
}
.dsh-quota-watch-word {
  margin-left: 7px;
  color: var(--dsw-alias-label-secondary);
  font-size: 11px;
  font-weight: 500;
  white-space: nowrap;
}
.dsh-quota-watch-divider {
  width: 1px;
  height: 13px;
  flex: none;
  margin: 0 9px 0 10px;
  background: var(--dsw-alias-border-l3);
}
.dsh-quota-watch-primary-full { display: inline-flex; align-items: baseline; white-space: nowrap; }
.dsh-quota-watch-primary-compact { display: none; align-items: baseline; white-space: nowrap; }
.dsh-quota-watch-metrics { display: inline-flex; align-items: baseline; min-width: 0; white-space: nowrap; }
.dsh-quota-watch-item { display: inline-flex; align-items: baseline; margin-right: 12px; white-space: nowrap; }
.dsh-quota-watch-metrics .dsh-quota-watch-item:last-child { margin-right: 0; }
.dsh-quota-watch-label { color: var(--dsw-alias-label-secondary); font-size: 11.5px; margin-right: 4px; }
.dsh-quota-watch-value { color: var(--dsw-alias-label-primary); font-size: 12px; font-weight: 650; font-variant-numeric: tabular-nums; letter-spacing: .005em; }
.dsh-quota-watch-value b { font-weight: inherit; }
.dsh-quota-watch-unit { font-size: 10.5px; font-weight: 600; margin-left: 1px; }
.dsh-quota-watch-item.is-warn .dsh-quota-watch-label,
.dsh-quota-watch-item.is-warn .dsh-quota-watch-value { color: var(--quota-tone); }
.dsh-quota-watch-item.is-danger .dsh-quota-watch-label,
.dsh-quota-watch-item.is-danger .dsh-quota-watch-value { color: var(--quota-tone); }
.dsh-quota-watch-item.is-empty .dsh-quota-watch-value { color: var(--dsw-alias-label-secondary); }
.dsh-quota-watch-note { display: none; margin-left: 5px; font-size: 10.5px; font-weight: 600; color: var(--quota-tone); }
.dsh-quota-watch-item.is-danger .dsh-quota-watch-note { display: inline; }
.dsh-quota-watch-other-stack { display: inline-flex; flex: 0 1 auto; align-items: baseline; min-width: 0; overflow: hidden; white-space: nowrap; }
.dsh-quota-watch-other { display: inline-flex; align-items: baseline; white-space: nowrap; }
.dsh-quota-watch-other-name { color: var(--dsw-alias-label-primary); font-size: 11.5px; font-weight: 620; letter-spacing: .005em; white-space: nowrap; }
.dsh-quota-watch-other-word { margin-left: 6px; white-space: nowrap; }
.dsh-quota-watch-other-value { margin-left: 3px; color: var(--dsw-alias-label-primary); font-size: 12px; font-weight: 680; font-variant-numeric: tabular-nums; letter-spacing: .005em; white-space: nowrap; }
.dsh-quota-watch-other-metric { display: inline-flex; align-items: baseline; margin-left: 3px; white-space: nowrap; }
.dsh-quota-watch-other.is-warn .dsh-quota-watch-label,
.dsh-quota-watch-other.is-warn .dsh-quota-watch-value { color: var(--quota-warn-tone); }
.dsh-quota-watch-other.is-danger .dsh-quota-watch-label,
.dsh-quota-watch-other.is-danger .dsh-quota-watch-value { color: var(--quota-danger-tone); }
.dsh-quota-watch-other-sep { margin: 0 6px; color: var(--dsw-alias-label-secondary); }
.dsh-quota-watch-stale-tag {
  display: inline-flex;
  align-items: center;
  height: 18px;
  flex: none;
  margin-left: 8px;
  padding: 0 6px;
  border-radius: 5px;
  background: color-mix(in srgb, var(--quota-warn-tone) 14%, transparent);
  color: var(--dsw-alias-label-primary);
  font-size: 10px;
  font-weight: 600;
  line-height: 1;
  white-space: nowrap;
}
.dsh-quota-watch-stale-short { display: none; }
.dsh-quota-watch-chevron {
  width: 14px;
  height: 14px;
  flex: none;
  margin-left: 1px;
  color: var(--dsw-alias-label-secondary);
  transition: transform .16s ease;
}
.dsh-quota-watch[data-open="true"] .dsh-quota-watch-chevron { transform: rotate(180deg); }
.dsh-quota-watch[data-mode="error"] .dsh-quota-watch-word { color: var(--quota-tone); font-weight: 550; }
.dsh-quota-watch-panel {
  position: absolute;
  right: 0;
  bottom: calc(100% + 8px);
  z-index: 30;
  width: 388px;
  max-width: min(388px, calc(100vw - 24px));
  overflow: hidden;
  border: 1px solid var(--dsw-alias-border-l3);
  border-radius: var(--dsw-radius-xl, 16px);
  background: var(--dsw-alias-bg-overlay);
  color: var(--dsw-alias-label-primary);
  box-shadow: var(--dsw-shadow-lv3);
  animation: dsh-quota-watch-in .14s ease-out;
}
.dsh-quota-watch-panel-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; padding: 15px 17px 12px 18px; }
.dsh-quota-watch-panel-heading { min-width: 0; }
.dsh-quota-watch-panel-count { flex: none; padding-top: 2px; color: var(--dsw-alias-label-secondary); font-size: 10.5px; line-height: 1.4; white-space: nowrap; }
.dsh-quota-watch-panel-title { margin: 0; color: var(--dsw-alias-label-primary); font-size: 15px; font-weight: 650; line-height: 1.3; letter-spacing: -.01em; }
.dsh-quota-watch-panel-sub { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; margin-top: 5px; color: var(--dsw-alias-label-secondary); font-size: 10.5px; line-height: 1.4; }
.dsh-quota-watch-provider-pill {
  display: inline-flex;
  align-items: center;
  height: 19px;
  padding: 0 7px;
  border-radius: 6px;
  background: var(--dsw-alias-bg-layer-2);
  color: var(--dsw-alias-label-secondary);
  font-size: 10.5px;
  font-weight: 550;
  white-space: nowrap;
}
.dsh-quota-watch-panel-body { padding: 0 18px 4px; }
.dsh-quota-watch-row { --quota-tone: var(--quota-normal-tone); padding: 10px 0 12px; }
.dsh-quota-watch-row + .dsh-quota-watch-row { border-top: 1px solid var(--dsw-alias-border-l1); }
.dsh-quota-watch-row.is-warn { --quota-tone: var(--quota-warn-tone); }
.dsh-quota-watch-row.is-danger { --quota-tone: var(--quota-danger-tone); }
.dsh-quota-watch-row-head { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; margin-bottom: 6px; }
.dsh-quota-watch-row-label { color: var(--dsw-alias-label-primary); font-size: 12.5px; font-weight: 600; }
.dsh-quota-watch-row-value { color: var(--quota-tone); font-size: 19px; font-weight: 680; line-height: 1; font-variant-numeric: tabular-nums; letter-spacing: -.02em; white-space: nowrap; }
.dsh-quota-watch-row-value b { font-weight: inherit; }
.dsh-quota-watch-row-unit { font-size: 12px; font-weight: 600; margin-left: 1px; }
.dsh-quota-watch-row.is-empty .dsh-quota-watch-row-value { color: var(--dsw-alias-label-secondary); font-size: 15px; }
.dsh-quota-watch-track { height: 6px; overflow: hidden; border-radius: 999px; background: var(--dsw-alias-border-l2); }
.dsh-quota-watch-fill { display: block; height: 100%; border-radius: inherit; background: var(--quota-tone); transition: width .22s ease; }
.dsh-quota-watch-row-foot { display: flex; justify-content: space-between; gap: 12px; margin-top: 6px; color: var(--dsw-alias-label-secondary); font-size: 10.5px; font-variant-numeric: tabular-nums; }
.dsh-quota-watch-panel-balance { display: flex; flex-direction: column; gap: 10px; padding: 3px 18px 15px; }
.dsh-quota-watch-balance-row { display: flex; align-items: baseline; justify-content: space-between; gap: 16px; color: var(--dsw-alias-label-secondary); font-size: 12.5px; }
.dsh-quota-watch-balance-value { color: var(--dsw-alias-label-primary); font-weight: 650; font-variant-numeric: tabular-nums; text-align: right; overflow-wrap: anywhere; }
.dsh-quota-watch-panel-error { padding: 2px 18px 16px; color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 1.65; overflow-wrap: anywhere; }
.dsh-quota-watch-panel-others { padding: 0 18px 14px; }
.dsh-quota-watch-others-title { padding: 10px 0 8px; border-top: 1px solid var(--dsw-alias-border-l1); color: var(--dsw-alias-label-secondary); font-size: 10.5px; font-weight: 600; letter-spacing: .02em; }
.dsh-quota-watch-other-card { padding: 10px 12px 11px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 12px; background: var(--dsw-alias-bg-layer-1); }
.dsh-quota-watch-other-card + .dsh-quota-watch-other-card { margin-top: 8px; }
.dsh-quota-watch-other-card-head { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; margin-bottom: 8px; }
.dsh-quota-watch-other-card-name { color: var(--dsw-alias-label-primary); font-size: 12.5px; font-weight: 650; }
.dsh-quota-watch-other-card-head .dsh-quota-watch-stale-tag { margin-left: 0; }
.dsh-quota-watch-other-wallets { display: flex; flex-wrap: wrap; align-items: flex-start; gap: 8px 30px; }
.dsh-quota-watch-other-wallet { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.dsh-quota-watch-other-wallet-label { color: var(--dsw-alias-label-secondary); font-size: 10.5px; }
.dsh-quota-watch-other-wallet-value { color: var(--dsw-alias-label-primary); font-size: 19px; font-weight: 680; line-height: 1.15; letter-spacing: -.02em; font-variant-numeric: tabular-nums; }
.dsh-quota-watch-other-wallet.is-bonus .dsh-quota-watch-other-wallet-value { color: var(--dsw-alias-label-secondary); font-size: 15px; line-height: 1.45; font-weight: 620; }
.dsh-quota-watch-other-windows .dsh-quota-watch-row { padding: 8px 0; }
.dsh-quota-watch-other-windows .dsh-quota-watch-row:first-child { padding-top: 2px; }
.dsh-quota-watch-other-windows .dsh-quota-watch-row:last-child { padding-bottom: 2px; }
.dsh-quota-watch-panel-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  min-height: 34px;
  padding: 7px 18px;
  border-top: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-bg-layer-2);
  color: var(--dsw-alias-label-secondary);
  font-size: 10.5px;
  line-height: 1.4;
}
.dsh-quota-watch-source { display: flex; align-items: center; gap: 6px; min-width: 0; }
.dsh-quota-watch-dot { width: 5px; height: 5px; flex: none; border-radius: 50%; background: var(--dsw-alias-state-success-primary); }
.dsh-quota-watch-panel-foot.is-stale .dsh-quota-watch-dot { background: var(--quota-warn-tone); }
.dsh-quota-watch-panel-foot.is-stale .dsh-quota-watch-source { color: var(--quota-warn-tone); font-weight: 550; }
.dsh-quota-watch-foot-note { flex: none; }
@keyframes dsh-quota-watch-in {
  from { opacity: 0; transform: translateY(4px) scale(.985); }
  to { opacity: 1; transform: none; }
}
@container dsh-quota-watch (max-width: 648px) {
  .dsh-quota-watch-primary-full { display: none; }
  .dsh-quota-watch-primary-compact { display: inline-flex; }
  .dsh-quota-watch-provider { max-width: 96px; }
  .dsh-quota-watch-item { margin-right: 8px; }
  .dsh-quota-watch-word { margin-left: 5px; font-size: 10.5px; }
  .dsh-quota-watch-divider { margin: 0 6px; }
  .dsh-quota-watch-primary-compact .dsh-quota-watch-metrics { margin-left: 2px; }
  .dsh-quota-watch-primary-compact .dsh-quota-watch-note { display: none; }
  .dsh-quota-watch-stale-long { display: none; }
  .dsh-quota-watch-stale-short { display: inline; }
  .dsh-quota-watch[data-stale="true"] .dsh-quota-watch-primary-compact .dsh-quota-watch-word,
  .dsh-quota-watch[data-stale="true"] .dsh-quota-watch-other-word { display: none; }
  .dsh-quota-watch[data-stale="true"][data-mode="balance"] .dsh-quota-watch-word { display: none; }
  .dsh-quota-watch[data-stale="true"] .dsh-quota-watch-primary-compact .dsh-quota-watch-metrics { margin-left: 4px; }
  .dsh-quota-watch[data-stale="true"] .dsh-quota-watch-other-value { margin-left: 4px; }
}
@container dsh-quota-watch (max-width: 390px) {
  .dsh-quota-watch-gauge { display: none; }
  .dsh-quota-watch-strip { padding: 0 5px 0 6px; }
  .dsh-quota-watch-divider { margin: 0 3px; }
  .dsh-quota-watch-chevron { margin-left: 0; }
  .dsh-quota-watch-provider { max-width: none; font-size: 11.5px; }
  .dsh-quota-watch-other-name { font-size: 11px; }
  .dsh-quota-watch-other-word { margin-left: 4px; }
  .dsh-quota-watch-other-value { font-size: 11.5px; }
  .dsh-quota-watch[data-mode="balance"] .dsh-quota-watch-other-word { display: none; }
}
@container dsh-quota-watch (max-width: 400px) {
  .dsh-quota-watch-coin,
  .dsh-quota-watch-alert { display: none; }
}
@container dsh-quota-watch (max-width: 342px) {
  .dsh-quota-watch-primary-compact .dsh-quota-watch-word { display: none; }
  .dsh-quota-watch-primary-compact .dsh-quota-watch-metrics { margin-left: 4px; }
  .dsh-quota-watch[data-mode="balance"] .dsh-quota-watch-other-word,
  .dsh-quota-watch[data-mode="balance"] .dsh-quota-watch-strip > .dsh-quota-watch-word { display: none; }
  .dsh-quota-watch-provider { max-width: 82px; font-size: 11px; }
  .dsh-quota-watch-other-name { font-size: 10.5px; }
  .dsh-quota-watch-other-word { margin-left: 3px; font-size: 10px; }
  .dsh-quota-watch-other-value { font-size: 11px; }
  .dsh-quota-watch-label { font-size: 11px; }
  .dsh-quota-watch-value { font-size: 11.5px; }
}
@container dsh-quota-watch (max-width: 330px) {
  .dsh-quota-watch-strip { padding: 0 2px; }
  .dsh-quota-watch-divider { margin: 0 2px; }
  .dsh-quota-watch-provider { font-size: 10.5px; }
  .dsh-quota-watch-other-name { font-size: 10px; }
  .dsh-quota-watch-other-word { margin-left: 2px; }
  .dsh-quota-watch-other-value { font-size: 10.5px; }
}
@container dsh-quota-watch (max-width: 330px) {
  .dsh-quota-watch[data-stale="true"] .dsh-quota-watch-stale-tag { margin-left: 0; padding: 0 2px; height: 16px; font-size: 9px; }
}
@media (prefers-reduced-motion: reduce) {
  .dsh-quota-watch-strip,
  .dsh-quota-watch-fill,
  .dsh-quota-watch-chevron { transition: none; }
  .dsh-quota-watch-panel { animation: none; }
}
`

    function buildWindowStates(provider, now, tr) {
      return WINDOWS.map((def) => {
        const entry = provider && provider.windows ? provider.windows[def.key] : null
        const value = remainingOfWindow(entry)
        if (!value) {
          return { def, available: false, used: null, remaining: null, tone: 'empty', reset: tr('noWindowData'), note: '' }
        }
        const exhausted = value.remaining === 0
        return {
          def,
          available: true,
          used: value.used,
          remaining: value.remaining,
          tone: value.tone,
          reset: resetPhrase(entry && entry.resetsAt, now, tr, exhausted) || tr('resetUnknown'),
          note: exhausted ? tr('exhausted') : '',
        }
      })
    }

    function summarizeOtherProvider(provider, now, tr) {
      if (!provider || provider.active === false || HIDDEN_PROVIDER_IDS.has(provider.id)) return null
      const kind = providerKind(provider)
      if (kind === 'windows') {
        const windowStates = buildWindowStates(provider, now, tr)
        let worst = null
        for (const state of windowStates) {
          if (state.available && (!worst || state.remaining < worst.remaining)) worst = state
        }
        if (!worst) return null
        return {
          id: provider.id,
          provider,
          kind,
          name: provider.name || provider.id,
          windowStates,
          worst,
          stale: Boolean(provider.windowStale),
          dataAt: provider.windowAt ?? null,
        }
      }
      if (kind === 'balance') {
        const groups = balanceGroups(provider.balance)
        if (groups.length === 0) return null
        const main = groups.find((group) => group.key === 'recharge') || null
        return {
          id: provider.id,
          provider,
          kind,
          name: provider.name || provider.id,
          groups,
          main,
          value: main ? main.value : null,
          stale: Boolean(provider.balanceStale),
          dataAt: provider.balanceAt ?? null,
        }
      }
      return null
    }

    function Chevron() {
      return h(
        'svg',
        {
          className: 'dsh-quota-watch-chevron',
          viewBox: '0 0 24 24',
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 1.9,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
          'aria-hidden': 'true',
        },
        h('path', { d: 'm6 14.5 6-6 6 6' }),
      )
    }

    function StaleTag({ tr }) {
      return h(
        'span',
        { className: 'dsh-quota-watch-stale-tag' },
        h('span', { className: 'dsh-quota-watch-stale-long' }, tr('staleTag')),
        h('span', { className: 'dsh-quota-watch-stale-short' }, tr('staleTagShort')),
      )
    }

    function WindowStripItem({ state, tr, showNote = false }) {
      if (!state.available) {
        return h(
          'span',
          { className: 'dsh-quota-watch-item is-empty' },
          h('span', { className: 'dsh-quota-watch-label' }, tr(state.def.shortKey)),
          h('span', { className: 'dsh-quota-watch-value' }, tr('noValue')),
        )
      }
      const cls = `dsh-quota-watch-item${state.tone === 'ok' ? '' : ` is-${state.tone}`}`
      return h(
        'span',
        { className: cls },
        h('span', { className: 'dsh-quota-watch-label' }, tr(state.def.shortKey)),
        h(
          'span',
          { className: 'dsh-quota-watch-value' },
          String(state.remaining),
          h('span', { className: 'dsh-quota-watch-unit' }, '%'),
        ),
        state.tone === 'danger' && showNote ? h('span', { className: 'dsh-quota-watch-note' }, state.note) : null,
      )
    }

    function WindowPanelRow({ state, tr }) {
      const cls = `dsh-quota-watch-row${state.available ? (state.tone === 'ok' ? '' : ` is-${state.tone}`) : ' is-empty'}`
      return h(
        'div',
        { className: cls },
        h(
          'div',
          { className: 'dsh-quota-watch-row-head' },
          h('span', { className: 'dsh-quota-watch-row-label' }, tr(state.def.labelKey)),
          state.available
            ? h(
                'span',
                { className: 'dsh-quota-watch-row-value' },
                String(state.remaining),
                h('span', { className: 'dsh-quota-watch-row-unit' }, '%'),
              )
            : h('span', { className: 'dsh-quota-watch-row-value' }, tr('noValue')),
        ),
        h(
          'div',
          { className: 'dsh-quota-watch-track' },
          h('i', {
            className: 'dsh-quota-watch-fill',
            style: { width: state.available ? `${state.remaining}%` : '0%' },
          }),
        ),
        h(
          'div',
          { className: 'dsh-quota-watch-row-foot' },
          h('span', null, state.available ? (state.reset || '') : tr('noWindowData')),
          h('span', null, state.available ? tr('usedPct', { n: state.used }) : ''),
        ),
      )
    }

    function OtherStripSummary({ item, tr }) {
      if (item.kind === 'balance') {
        return h(
          'span',
          { className: 'dsh-quota-watch-other is-balance' },
          h('span', { className: 'dsh-quota-watch-other-name' }, item.name),
          h('span', { className: 'dsh-quota-watch-word dsh-quota-watch-other-word' }, tr('balance')),
          h('span', { className: 'dsh-quota-watch-other-value' }, item.value),
        )
      }
      const worst = item.worst
      return h(
        'span',
        {
          className: `dsh-quota-watch-other${worst.tone === 'ok' ? '' : ` is-${worst.tone}`}`,
          title: item.stale ? tr('stale') : undefined,
        },
        h('span', { className: 'dsh-quota-watch-other-name' }, item.name),
        h('span', { className: 'dsh-quota-watch-word dsh-quota-watch-other-word' }, tr('tightest')),
        h(
          'span',
          { className: 'dsh-quota-watch-other-metric' },
          h('span', { className: 'dsh-quota-watch-label' }, tr(worst.def.shortKey)),
          h(
            'span',
            { className: 'dsh-quota-watch-value' },
            String(worst.remaining),
            h('span', { className: 'dsh-quota-watch-unit' }, '%'),
          ),
        ),
      )
    }

    function OtherPanelCard({ item, tr }) {
      const badge = item.kind === 'balance' ? tr('accountBadge') : tr('planBadge')
      const head = h(
        'div',
        { className: 'dsh-quota-watch-other-card-head' },
        h('span', { className: 'dsh-quota-watch-other-card-name' }, item.name),
        h('span', { className: 'dsh-quota-watch-provider-pill' }, badge),
        item.stale ? h(StaleTag, { tr }) : null,
      )
      if (item.kind === 'balance') {
        return h(
          'div',
          { className: 'dsh-quota-watch-other-card' },
          head,
          h(
            'div',
            { className: 'dsh-quota-watch-other-wallets' },
            item.groups.map((group) => h(
              'div',
              { key: group.key, className: `dsh-quota-watch-other-wallet${group.key === 'bonus' ? ' is-bonus' : ''}` },
              h('span', { className: 'dsh-quota-watch-other-wallet-label' }, tr(group.labelKey)),
              h('span', { className: 'dsh-quota-watch-other-wallet-value' }, group.value),
            )),
          ),
        )
      }
      return h(
        'div',
        { className: 'dsh-quota-watch-other-card' },
        head,
        h(
          'div',
          { className: 'dsh-quota-watch-other-windows' },
          item.windowStates.map((state) => h(WindowPanelRow, { key: state.def.key, state, tr })),
        ),
      )
    }

    function QuotaDock(props) {
      const dict = (props.locale && props.locale.dict) || DICT.zh
      const tr = (key, values) => formatText(dict[key] || DICT.zh[key] || key, values)
      const feed = props.quotaFeed
      const modelStore = props.modelStore
      const feedState = useSyncExternalStore(feed.subscribe, feed.getSnapshot, feed.getSnapshot)
      const modelState = useSyncExternalStore(modelStore.subscribe, modelStore.getSnapshot, modelStore.getSnapshot)
      const [open, setOpen] = useState(Boolean(props.initialOpen))
      const rootRef = useRef(null)
      const panelId = useId()
      const providerId = modelState.current ? modelState.current.provider : null
      const providers = feedState.data && Array.isArray(feedState.data.providers) ? feedState.data.providers : []
      const visibleProviders = providers.filter((candidate) => candidate && !HIDDEN_PROVIDER_IDS.has(candidate.id))
      const provider = providerId ? visibleProviders.find((item) => item.id === providerId) || null : null
      const kind = providerKind(provider)

      useEffect(() => {
        if (props.ensureModels) props.ensureModels()
      }, [])

      useEffect(() => {
        setOpen(false)
      }, [providerId])

      useEffect(() => {
        if (!kind) setOpen(false)
      }, [kind])

      useEffect(() => {
        if (!open) return
        if (shouldRefreshOnDemand(feedState.receivedAt, Date.now())) void feed.refresh()
      }, [open, feed, feedState.receivedAt])

      useEffect(() => {
        if (!open) return undefined
        const onPointerDown = (event) => {
          if (rootRef.current && !rootRef.current.contains(event.target)) setOpen(false)
        }
        const onKeyDown = (event) => {
          if (event.key === 'Escape') setOpen(false)
        }
        document.addEventListener('pointerdown', onPointerDown, true)
        document.addEventListener('keydown', onKeyDown)
        return () => {
          document.removeEventListener('pointerdown', onPointerDown, true)
          document.removeEventListener('keydown', onKeyDown)
        }
      }, [open])

      if (!provider || !kind) return null

      const now = Date.now()
      const windowStates = kind === 'windows' ? buildWindowStates(provider, now, tr) : []
      const availableWindows = windowStates.filter((state) => state.available)
      const worst = availableWindows.length > 0 ? Math.min(...availableWindows.map((state) => state.remaining)) : 100
      const compactWindow = kind === 'windows'
        ? availableWindows.find((state) => state.remaining === worst) || availableWindows[0] || null
        : null
      const rootTone = kind === 'windows' ? toneForRemaining(worst) : kind === 'error' ? 'warn' : 'ok'
      const groups = kind === 'balance' ? balanceGroups(provider.balance) : []
      const primaryGroup = kind === 'balance'
        ? groups.find((group) => group.key === 'recharge') || groups.find((group) => group.key === 'bonus') || null
        : null
      const primaryBalance = primaryGroup ? primaryGroup.value : ''
      const primaryBalanceLabelKey = primaryGroup && primaryGroup.key === 'bonus' ? 'bonusBalance' : 'balance'
      const others = visibleProviders
        .filter((candidate) => candidate && candidate.id !== provider.id)
        .map((candidate) => summarizeOtherProvider(candidate, now, tr))
        .filter(Boolean)
      const stripOthers = others.filter((item) => item.kind !== 'balance' || item.value)
      const totalProviders = others.length + 1
      const currentStale = Boolean(feedState.error) || Boolean(provider.windowStale) || Boolean(provider.balanceStale)
      const stale = currentStale || others.some((item) => item.stale)
      const lang = dict._lang === 'en' ? 'en' : 'zh'
      const sep = lang === 'en' ? ', ' : '，'
      const clauseSep = lang === 'en' ? '; ' : '；'
      const dataAt = kind === 'windows' ? provider.windowAt : kind === 'balance' ? provider.balanceAt : null
      const dataClock = formatClock(dataAt || feedState.receivedAt, lang)
      const staleTimes = []
      if (currentStale) staleTimes.push(dataAt)
      for (const item of others) {
        if (item.stale) staleTimes.push(item.dataAt)
      }
      const knownStaleTimes = staleTimes.filter((value) => typeof value === 'number' && Number.isFinite(value))
      const staleClock = formatClock(
        knownStaleTimes.length > 0 ? Math.min(...knownStaleTimes) : feedState.receivedAt,
        lang,
      )

      let ariaText = provider.name || provider.id
      if (kind === 'windows') {
        ariaText += ` ${tr('remaining')} ${windowStates
          .map((state) => state.available
            ? `${tr(state.def.shortKey)} ${state.remaining}%${state.remaining === 0 ? ` ${tr('exhausted')}` : ''}`
            : `${tr(state.def.shortKey)} ${tr('noWindowData')}`)
          .join(sep)}`
      } else if (kind === 'balance') {
        ariaText += ` ${tr(primaryBalanceLabelKey)} ${primaryBalance}`
      } else {
        ariaText += ` ${tr('unavailable')}`
      }
      for (const item of stripOthers) {
        ariaText += item.kind === 'balance'
          ? `${clauseSep}${item.name} ${tr('balance')} ${item.value}`
          : `${clauseSep}${item.name} ${tr('tightest')} ${tr(item.worst.def.shortKey)} ${item.worst.remaining}%`
      }
      if (stale) ariaText += ` · ${tr('stale')}`
      ariaText += ` · ${tr(open ? 'collapseHint' : 'expandHint')}`

      const onToggle = () => setOpen((value) => !value)

      const primaryNodes = kind === 'windows'
        ? [
            h(
              'span',
              { key: 'full', className: 'dsh-quota-watch-primary-full' },
              h('span', { className: 'dsh-quota-watch-word' }, tr('remaining')),
              h('span', { className: 'dsh-quota-watch-divider' }),
              h(
                'span',
                { className: 'dsh-quota-watch-metrics' },
                windowStates.map((state) => h(WindowStripItem, {
                  key: state.def.key,
                  state,
                  tr,
                  showNote: state === compactWindow,
                })),
              ),
            ),
            h(
              'span',
              { key: 'compact', className: 'dsh-quota-watch-primary-compact' },
              h('span', { className: 'dsh-quota-watch-word' }, tr('tightest')),
              compactWindow
                ? h(
                    'span',
                    { className: 'dsh-quota-watch-metrics' },
                    h(WindowStripItem, { state: compactWindow, tr }),
                  )
                : null,
            ),
          ]
        : kind === 'balance'
          ? [
              h('span', { key: 'word', className: 'dsh-quota-watch-word' }, tr(primaryBalanceLabelKey)),
              h('span', { key: 'divider', className: 'dsh-quota-watch-divider' }),
              h(
                'span',
                { key: 'metrics', className: 'dsh-quota-watch-metrics' },
                h('span', { className: 'dsh-quota-watch-value' }, primaryBalance),
              ),
            ]
          : [h('span', { key: 'word', className: 'dsh-quota-watch-word' }, tr('unavailable'))]
      const otherNodes = stripOthers.length > 0
        ? [
            h('span', { key: 'other-divider', className: 'dsh-quota-watch-divider' }),
            h(
              'span',
              { key: 'others', className: 'dsh-quota-watch-other-stack' },
              stripOthers.map((item, index) => h(
                Fragment,
                { key: item.id },
                index > 0 ? h('span', { className: 'dsh-quota-watch-other-sep', 'aria-hidden': 'true' }, '·') : null,
                h(OtherStripSummary, { item, tr }),
              )),
            ),
          ]
        : []
      const strip = h(
        'button',
        {
          type: 'button',
          className: 'dsh-quota-watch-strip',
          'aria-expanded': open,
          'aria-controls': panelId,
          'aria-label': ariaText,
          title: stale ? tr('stale') : undefined,
          onClick: onToggle,
        },
        kind === 'windows'
          ? h('span', {
              className: 'dsh-quota-watch-gauge',
              style: { '--quota-remain': worst },
              'aria-hidden': 'true',
            })
          : kind === 'balance'
            ? h('span', { className: 'dsh-quota-watch-coin', 'aria-hidden': 'true' }, primaryBalance.slice(0, 1) || '¥')
            : h('span', { className: 'dsh-quota-watch-alert', 'aria-hidden': 'true' }, '!'),
        h('span', { className: 'dsh-quota-watch-provider' }, provider.name || provider.id),
        ...primaryNodes,
        ...otherNodes,
        stale && (kind !== 'error' || others.length > 0)
          ? h(StaleTag, { key: 'stale-tag', tr })
          : null,
        h(Chevron),
      )

      let panel = null
      if (open) {
        const title = totalProviders > 1
          ? tr('quotaOverviewTitle')
          : kind === 'windows' ? tr('quotaRemainingTitle') : kind === 'balance' ? tr(primaryBalanceLabelKey) : tr('unavailable')
        const subtitle = kind === 'windows' ? tr('currentModelPlan') : kind === 'balance' ? tr('currentModelAccount') : null
        panel = h(
          'div',
          { id: panelId, className: 'dsh-quota-watch-panel', role: 'region', 'aria-label': tr('quotaDetails') },
          h(
            'div',
            { className: 'dsh-quota-watch-panel-head' },
            h(
              'div',
              { className: 'dsh-quota-watch-panel-heading' },
              h('div', { className: 'dsh-quota-watch-panel-title' }, title),
              h(
                'div',
                { className: 'dsh-quota-watch-panel-sub' },
                h('span', { className: 'dsh-quota-watch-provider-pill' }, provider.name || provider.id),
                subtitle ? h('span', null, subtitle) : null,
              ),
            ),
            totalProviders > 1
              ? h('span', { className: 'dsh-quota-watch-panel-count' }, tr('sourceCount', { n: totalProviders }))
              : null,
          ),
          kind === 'windows'
            ? h(
                'div',
                { className: 'dsh-quota-watch-panel-body' },
                windowStates.map((state) => h(WindowPanelRow, { key: state.def.key, state, tr })),
              )
            : kind === 'balance'
              ? h(
                  'div',
                  { className: 'dsh-quota-watch-panel-balance' },
                  groups.map((group) => h(
                    'div',
                    { key: group.key, className: 'dsh-quota-watch-balance-row' },
                    h('span', null, tr(group.labelKey)),
                    h('span', { className: 'dsh-quota-watch-balance-value' }, group.value),
                  )),
                )
              : h('div', { className: 'dsh-quota-watch-panel-error' }, provider.windowsError || provider.balanceError || tr('refreshFailed')),
          others.length > 0
            ? h(
                'div',
                { className: 'dsh-quota-watch-panel-others' },
                h('div', { className: 'dsh-quota-watch-others-title' }, tr('otherQuotas')),
                others.map((item) => h(OtherPanelCard, { key: item.id, item, tr })),
              )
            : null,
          h(
            'div',
            { className: `dsh-quota-watch-panel-foot${stale || kind === 'error' ? ' is-stale' : ''}` },
            h(
              'span',
              { className: 'dsh-quota-watch-source' },
              h('span', { className: 'dsh-quota-watch-dot', 'aria-hidden': 'true' }),
              stale
                ? staleClock !== '—'
                  ? tr('staleAt', { time: staleClock })
                  : tr('stale')
                : kind === 'error'
                  ? tr('refreshFailed')
                  : tr('updatedAt', { time: dataClock }),
            ),
            h('span', { className: 'dsh-quota-watch-foot-note' }, tr('refreshEvery')),
          ),
        )
      }

      return h(
        Fragment,
        null,
        h('style', { key: 'quota-watch-css' }, CSS),
        h(
          'div',
          {
            key: 'quota-watch',
            className: 'dsh-quota-watch',
            'data-tone': rootTone,
            'data-mode': kind,
            'data-open': String(open),
            'data-stale': String(stale),
            ref: rootRef,
          },
          strip,
          panel,
        ),
      )
    }

    const testApi = {
      DICT,
      refreshIntervalMs: REFRESH_MS,
      staleAfterMs: STALE_REFRESH_MS,
      requestTimeoutMs: FETCH_TIMEOUT_MS,
      shouldRefreshOnDemand,
      signalEvent: SIGNAL_EVENT,
      formatText,
      QuotaDock,
      buildWindowStates,
      remainingOfWindow,
      toneForRemaining,
      durationParts,
      durationWords,
      resetPhrase,
      hasWindowData,
      balanceGroups,
      providerKind,
      summarizeOtherProvider,
      mergeProviderPayload,
      createQuotaFeed,
    }

    return {
      inject: ['slots', 'locale', 'layout', 'modelDirectories'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, { zh: DICT.zh, en: DICT.en }), 'quota board: dictionaries')
        const feed = createQuotaFeed()
        const keepFeed = feed.subscribe(() => {})
        ctx.effect(() => () => {
          keepFeed()
          feed.dispose()
        }, 'quota board: feed')
        ctx.slots.inject('conversation.input.dock', () => ctx.slots.register(
          {
            name: 'conversation.input.dock',
            id: 'quota-watch',
            order: 30,
            locale: NS,
            inject: (sessionId) => {
              const directory = ctx.modelDirectories.directoryFor(sessionId)
              return {
                quotaFeed: feed,
                modelStore: directory.store,
                ensureModels: () => {
                  if (directory.store.getSnapshot().status === 'idle') {
                    void directory.load().catch(() => {})
                  }
                },
              }
            },
          },
          QuotaDock,
        ))
        ctx.effect(() => () => {
          try {
            if (ctx.layout.panelInfo.getSnapshot().activePanelId === LEGACY_PANEL_ID) ctx.layout.selectPanel(null)
          } catch (_error) {}
        }, 'quota board: leave legacy panel')
      },
      __test: testApi,
    }
  },
})
