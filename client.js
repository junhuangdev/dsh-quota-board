window.__ModuleLoader__.load({
  id: 'dsh-quota-board',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { Fragment, useEffect, useId, useRef, useState, useSyncExternalStore } = React

    const NS = 'quota-board'
    const DATA_URL = '/quota-board/data.json'
    const REFRESH_MS = 30000
    const LEGACY_PANEL_ID = 'view-4a857444-quota-board'
    const WINDOWS = [
      { key: 'fiveHour', shortKey: 'fiveHourShort', labelKey: 'fiveHourLabel' },
      { key: 'weekly', shortKey: 'weekShort', labelKey: 'weekLabel' },
      { key: 'monthly', shortKey: 'monthShort', labelKey: 'monthLabel' },
    ]

    const DICT = {
      zh: {
        _lang: 'zh',
        remaining: '还剩',
        quotaRemainingTitle: '额度还剩',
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
        every30s: '每 30 秒自动刷新',
        stale: '刷新失败，显示上次结果',
        staleAt: '刷新失败，显示 {time} 的结果',
        staleTag: '上次结果',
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
        every30s: 'refreshes every 30s',
        stale: 'Refresh failed — showing last result',
        staleAt: 'Refresh failed — showing result from {time}',
        staleTag: 'Last result',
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
      const doc = opts.document || (typeof document !== 'undefined' ? document : null)
      const listeners = new Set()
      let snapshot = { status: 'idle', data: null, error: null, receivedAt: 0 }
      let timer = null
      let visibleListener = null
      let inFlight = null

      function publish(patch) {
        snapshot = { ...snapshot, ...patch }
        for (const listener of [...listeners]) listener()
      }

      function refresh() {
        if (inFlight) return inFlight
        inFlight = (async () => {
          try {
            const response = await fetchImpl(DATA_URL, { cache: 'no-store' })
            if (!response.ok) throw new Error(`HTTP ${response.status}`)
            const payload = await response.json()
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
            publish({
              status: snapshot.data ? 'stale' : 'error',
              error: (error && error.message) || String(error),
            })
          } finally {
            inFlight = null
          }
          return snapshot
        })()
        return inFlight
      }

      function start() {
        if (timer !== null) return
        timer = setInterval(() => { void refresh() }, intervalMs)
        if (doc) {
          visibleListener = () => {
            if (doc.visibilityState === 'visible') void refresh()
          }
          doc.addEventListener('visibilitychange', visibleListener)
        }
        void refresh()
      }

      function stop() {
        if (timer !== null) clearInterval(timer)
        timer = null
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
  min-height: 32px;
  padding: 6px 8px 6px 9px;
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
.dsh-quota-watch-metrics { display: inline-flex; flex-wrap: wrap; align-items: baseline; min-width: 0; row-gap: 3px; }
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
.dsh-quota-watch-panel-head { padding: 15px 17px 12px 18px; }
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
@media (max-width: 600px) {
  .dsh-quota-watch-provider { max-width: 96px; }
  .dsh-quota-watch-item { margin-right: 8px; }
  .dsh-quota-watch-word { margin-left: 5px; font-size: 10.5px; }
  .dsh-quota-watch-divider { margin: 0 6px; }
}
@media (max-width: 480px) {
  .dsh-quota-watch-strip {
    height: auto;
    min-height: 32px;
    flex-wrap: wrap;
    padding: 6px 8px;
    row-gap: 2px;
  }
  .dsh-quota-watch-divider { display: none; }
  .dsh-quota-watch-chevron { order: 4; margin-left: auto; }
  .dsh-quota-watch-metrics {
    order: 5;
    flex: 1 0 100%;
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    padding-left: 22px;
    margin-top: 1px;
    row-gap: 3px;
  }
  .dsh-quota-watch-stale-tag { order: 3; margin-left: 5px; }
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

    function WindowStripItem({ state, tr }) {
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
        state.tone === 'danger' ? h('span', { className: 'dsh-quota-watch-note' }, state.note) : null,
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

    function QuotaDock(props) {
      const dict = (props.locale && props.locale.dict) || DICT.zh
      const tr = (key, values) => formatText(dict[key] || DICT.zh[key] || key, values)
      const feed = props.quotaFeed
      const modelStore = props.modelStore
      const feedState = useSyncExternalStore(feed.subscribe, feed.getSnapshot, feed.getSnapshot)
      const modelState = useSyncExternalStore(modelStore.subscribe, modelStore.getSnapshot, modelStore.getSnapshot)
      const [open, setOpen] = useState(false)
      const rootRef = useRef(null)
      const panelId = useId()
      const providerId = modelState.current ? modelState.current.provider : null
      const providers = feedState.data && Array.isArray(feedState.data.providers) ? feedState.data.providers : []
      const provider = providerId ? providers.find((item) => item.id === providerId) || null : null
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
      const rootTone = kind === 'windows' ? toneForRemaining(worst) : kind === 'error' ? 'warn' : 'ok'
      const groups = kind === 'balance' ? balanceGroups(provider.balance) : []
      const primaryBalance = groups.length > 0 ? groups[0].value : ''
      const stale = Boolean(feedState.error) || Boolean(provider.windowStale) || Boolean(provider.balanceStale)
      const lang = dict._lang === 'en' ? 'en' : 'zh'
      const sep = lang === 'en' ? ', ' : '，'
      const dataAt = kind === 'windows' ? provider.windowAt : kind === 'balance' ? provider.balanceAt : null
      const dataClock = formatClock(dataAt || feedState.receivedAt, lang)

      let ariaText = provider.name || provider.id
      if (kind === 'windows') {
        ariaText += ` ${tr('remaining')} ${windowStates
          .map((state) => state.available
            ? `${tr(state.def.shortKey)} ${state.remaining}%`
            : `${tr(state.def.shortKey)} ${tr('noWindowData')}`)
          .join(sep)}`
      } else if (kind === 'balance') {
        ariaText += ` ${tr('balance')} ${primaryBalance}`
      } else {
        ariaText += ` ${tr('unavailable')}`
      }
      if (stale) ariaText += ` · ${tr('stale')}`
      ariaText += ` · ${tr(open ? 'collapseHint' : 'expandHint')}`

      const onToggle = () => setOpen((value) => !value)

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
        h('span', { className: 'dsh-quota-watch-word' }, kind === 'windows' ? tr('remaining') : kind === 'balance' ? tr('balance') : tr('unavailable')),
        kind === 'balance' ? h('span', { className: 'dsh-quota-watch-divider' }) : null,
        kind === 'balance'
          ? h(
              'span',
              { className: 'dsh-quota-watch-metrics' },
              h('span', { className: 'dsh-quota-watch-value' }, primaryBalance),
            )
          : null,
        kind === 'windows'
          ? [
              h('span', { key: 'divider', className: 'dsh-quota-watch-divider' }),
              h(
                'span',
                { key: 'metrics', className: 'dsh-quota-watch-metrics' },
                windowStates.map((state) => h(WindowStripItem, { key: state.def.key, state, tr })),
              ),
            ]
          : null,
        stale && kind !== 'error'
          ? h('span', { className: 'dsh-quota-watch-stale-tag' }, tr('staleTag'))
          : null,
        h(Chevron),
      )

      let panel = null
      if (open) {
        const title = kind === 'windows' ? tr('quotaRemainingTitle') : kind === 'balance' ? tr('balance') : tr('unavailable')
        const subtitle = kind === 'windows' ? tr('currentModelPlan') : kind === 'balance' ? tr('currentModelAccount') : null
        panel = h(
          'div',
          { id: panelId, className: 'dsh-quota-watch-panel', role: 'region', 'aria-label': tr('quotaDetails') },
          h(
            'div',
            { className: 'dsh-quota-watch-panel-head' },
            h('div', { className: 'dsh-quota-watch-panel-title' }, title),
            h(
              'div',
              { className: 'dsh-quota-watch-panel-sub' },
              h('span', { className: 'dsh-quota-watch-provider-pill' }, provider.name || provider.id),
              subtitle ? h('span', null, subtitle) : null,
            ),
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
              : h('div', { className: 'dsh-quota-watch-panel-error' }, provider.windowsError || tr('refreshFailed')),
          h(
            'div',
            { className: `dsh-quota-watch-panel-foot${stale || kind === 'error' ? ' is-stale' : ''}` },
            h(
              'span',
              { className: 'dsh-quota-watch-source' },
              h('span', { className: 'dsh-quota-watch-dot', 'aria-hidden': 'true' }),
              stale
                ? dataClock !== '—'
                  ? tr('staleAt', { time: dataClock })
                  : tr('stale')
                : kind === 'error'
                  ? tr('refreshFailed')
                  : tr('updatedAt', { time: dataClock }),
            ),
            h('span', { className: 'dsh-quota-watch-foot-note' }, tr('every30s')),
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
      mergeProviderPayload,
      createQuotaFeed,
    }

    return {
      inject: ['slots', 'locale', 'layout', 'modelDirectories'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, { zh: DICT.zh, en: DICT.en }), 'quota board: dictionaries')
        const feed = createQuotaFeed()
        ctx.effect(() => () => feed.dispose(), 'quota board: feed')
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
