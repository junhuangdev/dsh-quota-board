window.__ModuleLoader__.load({
  id: 'dsh-quota-board',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { Fragment, useCallback, useEffect, useRef, useState } = React

    const NS = 'quota-board'
    const PANEL_ID = 'view-4a857444-quota-board'
    const DATA_URL = '/quota-board/data.json'
    const REFRESH_MS = 30000

    const WINDOW_COLUMNS = [
      { key: 'fiveHour', labelKey: 'colFiveHour', local: 'fiveHour' },
      { key: 'weekly', labelKey: 'colWeekly', local: 'weekly' },
      { key: 'monthly', labelKey: 'colMonthly', local: 'monthly' },
    ]

    const DICT = {
      zh: {
        entry: 'API 额度',
        title: '订阅与 API 额度',
        subtitle: '看剩下多少：5 小时、每周、每月三个窗口的已用百分比，以及累计 token。点一行展开细节。',
        colService: '服务',
        colFiveHour: '5 小时',
        colWeekly: '每周',
        colMonthly: '每月',
        colTotal: '累计 tokens',
        refresh: '刷新',
        loading: '正在读取…',
        failed: '读取失败',
        retry: '重试',
        empty: '本机还没有可统计的模型调用。',
        totalRow: '合计',
        updated: '更新于',
        files: '个会话文件',
        footnote: '百分比来自各家自己的用量接口；没有接口的服务只显示本机 token 统计，不等于套餐额度。',
        used: '已用',
        balance: '余额',
        bonus: '赠金',
        left: '余',
        noQuota: '无额度接口',
        localOnly: '本机',
        resetAt: '重置',
        detailAuth: '接入方式',
        detailCalls: '调用次数',
        detailTokens: '输入 / 输出 / 缓存',
        detailFirst: '首次使用',
        detailLast: '最近使用',
        detailModels: '模型分布',
        detailSource: '数据来源',
        detailSourceApi: '官方用量接口',
        detailSourceLocal: '本机会话日志',
        dash: '—',
        unknown: '未登记',
      },
      en: {
        entry: 'API usage',
        title: 'Subscriptions & API quota',
        subtitle: 'What is left: used percent for the 5-hour, weekly and monthly windows, plus cumulative tokens. Click a row for detail.',
        colService: 'Service',
        colFiveHour: '5 hours',
        colWeekly: 'Weekly',
        colMonthly: 'Monthly',
        colTotal: 'Total tokens',
        refresh: 'Refresh',
        loading: 'Loading…',
        failed: 'Could not load',
        retry: 'Retry',
        empty: 'No model calls recorded on this machine yet.',
        totalRow: 'Total',
        updated: 'Updated',
        files: 'session files',
        footnote: 'Percentages come from each provider’s own usage API. Services without one show local token counts only — not a plan quota.',
        used: 'used',
        balance: 'Balance',
        bonus: 'Bonus',
        left: 'left',
        noQuota: 'no quota API',
        localOnly: 'local',
        resetAt: 'resets',
        detailAuth: 'Auth',
        detailCalls: 'Calls',
        detailTokens: 'Input / output / cache',
        detailFirst: 'First used',
        detailLast: 'Last used',
        detailModels: 'Models',
        detailSource: 'Source',
        detailSourceApi: 'Provider usage API',
        detailSourceLocal: 'Local session logs',
        dash: '—',
        unknown: 'Unlisted',
      },
    }

    const CSS = `
.quota-board-page {
  box-sizing: border-box;
  height: 100%;
  overflow-y: auto;
  padding: calc(28px + var(--dsh-frame-top-clearance, 0px)) clamp(20px, 4vw, 48px) 48px;
  color: var(--dsw-alias-label-primary);
}
.quota-board-inner {
  width: 100%;
  max-width: 1180px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: 20px;
}
.quota-board-head {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
}
.quota-board-heading { min-width: 0; }
.quota-board-title {
  margin: 0;
  font-size: 20px;
  font-weight: 500;
  line-height: 28px;
  letter-spacing: 0;
}
.quota-board-subtitle {
  margin: 6px 0 0;
  max-width: 66ch;
  font-size: 13px;
  line-height: 20px;
  color: var(--dsw-alias-label-secondary);
}
.quota-board-toolbar {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-left: auto;
}
.quota-board-stamp {
  font-size: 12px;
  line-height: 16px;
  color: var(--dsw-alias-label-secondary);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.quota-board-btn {
  box-sizing: border-box;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  margin: 0;
  font: inherit;
  line-height: 1;
  cursor: pointer;
  border: 1px solid var(--dsw-alias-border-l3);
  border-radius: var(--dsw-radius-sm);
  background: transparent;
  color: var(--dsw-alias-label-primary);
  height: 28px;
  padding: 0 10px;
  font-size: 12px;
}
.quota-board-btn:disabled { opacity: .5; cursor: not-allowed; }
.quota-board-btn:focus-visible {
  outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));
  outline-offset: 2px;
}
.quota-board-table-wrap {
  overflow-x: auto;
  border: .5px solid var(--dsw-alias-border-l3);
  border-radius: var(--dsw-radius-lg);
  background: var(--dsw-alias-bg-layer-1);
}
.quota-board-table {
  width: 100%;
  min-width: 860px;
  table-layout: fixed;
  border-collapse: separate;
  border-spacing: 0;
  font-size: 13px;
}
.quota-board-table thead th {
  padding: 10px 12px;
  border-bottom: .5px solid var(--dsw-alias-border-l3);
  color: var(--dsw-alias-label-secondary);
  font-size: 12px;
  font-weight: 500;
  line-height: 16px;
  text-align: left;
  white-space: nowrap;
}
.quota-board-table tbody td {
  padding: 12px;
  border-bottom: .5px solid var(--dsw-alias-border-l3);
  line-height: 20px;
  vertical-align: middle;
  overflow-wrap: anywhere;
}
.quota-board-table tbody tr:last-child td { border-bottom: 0; }
.quota-board-table .num {
  text-align: right;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.quota-board-row { cursor: pointer; }
.quota-board-row:hover td { background: var(--dsw-alias-bg-layer-2); }
.quota-board-row:focus-visible td {
  outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));
  outline-offset: -2px;
}
.quota-board-service { display: flex; flex-direction: column; gap: 1px; }
.quota-board-service-name { font-weight: 500; }
.quota-board-service-meta {
  font-size: 11px;
  line-height: 16px;
  color: var(--dsw-alias-label-secondary);
}
.quota-board-window { display: flex; flex-direction: column; gap: 3px; }
.quota-board-window-line {
  display: flex;
  align-items: baseline;
  gap: 6px;
  font-variant-numeric: tabular-nums;
}
.quota-board-window-used { font-weight: 500; }
.quota-board-window-sub {
  font-size: 11px;
  line-height: 14px;
  color: var(--dsw-alias-label-secondary);
  font-variant-numeric: tabular-nums;
}
.quota-board-bar {
  position: relative;
  height: 4px;
  width: 100%;
  max-width: 96px;
  border-radius: 2px;
  background: var(--dsw-alias-bg-layer-3, var(--dsw-alias-border-l2));
  overflow: hidden;
}
.quota-board-bar-fill {
  position: absolute;
  inset: 0 auto 0 0;
  border-radius: 2px;
  background: var(--dsw-alias-state-business-primary, currentColor);
}
.quota-board-bar-fill.is-hot {
  background: var(--dsw-alias-state-warning-primary, currentColor);
}
.quota-board-detail td {
  background: var(--dsw-alias-bg-layer-2);
  padding: 12px 16px 16px;
  font-size: 12px;
  line-height: 20px;
  color: var(--dsw-alias-label-secondary);
}
.quota-board-detail-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(190px, 1fr));
  gap: 6px 24px;
}
.quota-board-detail-item { display: flex; gap: 8px; }
.quota-board-detail-key { color: var(--dsw-alias-label-secondary); min-width: 5.5em; }
.quota-board-detail-val {
  color: var(--dsw-alias-label-primary);
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
}
.quota-board-table tfoot td {
  padding: 12px;
  border-top: .5px solid var(--dsw-alias-border-l3);
  background: var(--dsw-alias-bg-layer-2);
  font-weight: 500;
  line-height: 20px;
}
.quota-board-table tfoot .num {
  text-align: right;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.quota-board-note {
  margin: 0;
  font-size: 12px;
  line-height: 18px;
  color: var(--dsw-alias-label-secondary);
}
.quota-board-state {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 10px;
  padding: 28px 12px;
  color: var(--dsw-alias-label-secondary);
}
.quota-board-error {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 12px;
  overflow-wrap: anywhere;
}
`

    function exact(value) {
      if (typeof value !== 'number' || !Number.isFinite(value)) return '—'
      return value.toLocaleString('en-US')
    }

    function compact(value) {
      if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return '0'
      if (value >= 1e9) return `${(value / 1e9).toFixed(1)}B`
      if (value >= 1e6) return `${(value / 1e6).toFixed(1)}M`
      if (value >= 1e3) return `${(value / 1e3).toFixed(1)}K`
      return String(value)
    }

    function money(wallet) {
      const symbol = wallet.currency === 'USD' ? '$' : wallet.currency === 'CNY' ? '¥' : `${wallet.currency} `
      const value = Number(wallet.balance)
      return `${symbol}${Number.isFinite(value) ? value.toFixed(2) : wallet.balance}`
    }

    function clock(value) {
      if (!value) return '—'
      const date = new Date(value)
      if (Number.isNaN(date.getTime())) return '—'
      const pad = (n) => String(n).padStart(2, '0')
      return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
    }

    function WindowCell({ window, localTokens, tr }) {
      if (window && typeof window.percent === 'number') {
        const percent = Math.round(window.percent)
        const left = Math.max(0, 100 - percent)
        const hot = percent >= 80
        return h(
          'div',
          { className: 'quota-board-window' },
          h(
            'div',
            { className: 'quota-board-window-line' },
            h('span', { className: 'quota-board-window-used' }, `${tr('used')} ${percent}%`),
            h('span', { className: 'quota-board-window-sub' }, `${tr('left')} ${left}%`),
          ),
          h(
            'div',
            { className: 'quota-board-bar' },
            h('div', {
              className: `quota-board-bar-fill${hot ? ' is-hot' : ''}`,
              style: { width: `${Math.max(percent, percent > 0 ? 2 : 0)}%` },
            }),
          ),
          window.resetsAt ? h('span', { className: 'quota-board-window-sub' }, `${tr('resetAt')} ${clock(window.resetsAt)}`) : null,
        )
      }
      return h(
        'div',
        { className: 'quota-board-window' },
        h('span', { className: 'quota-board-window-sub' }, tr('noQuota')),
        h('span', { className: 'quota-board-window-sub' }, `${tr('localOnly')} ${compact(localTokens)} tokens`),
      )
    }

    function QuotaPage(props) {
      const dict = (props && props.locale && props.locale.dict) || DICT.zh
      const tr = (key) => dict[key] || DICT.zh[key] || key
      const [state, setState] = useState({ status: 'loading' })
      const [openId, setOpenId] = useState(null)
      const alive = useRef(true)

      const load = useCallback(async () => {
        try {
          const response = await fetch(DATA_URL, { cache: 'no-store' })
          if (!response.ok) throw new Error(`HTTP ${response.status}`)
          const payload = await response.json()
          if (!alive.current) return
          setState({ status: 'ok', data: payload })
        } catch (error) {
          if (!alive.current) return
          setState((current) => ({
            status: 'error',
            error: (error && error.message) || String(error),
            data: current && current.data,
          }))
        }
      }, [])

      useEffect(() => {
        alive.current = true
        load()
        const timer = setInterval(load, REFRESH_MS)
        const onVisible = () => {
          if (document.visibilityState === 'visible') load()
        }
        document.addEventListener('visibilitychange', onVisible)
        return () => {
          alive.current = false
          clearInterval(timer)
          document.removeEventListener('visibilitychange', onVisible)
        }
      }, [load])

      const data = state.data
      const providers = ((data && data.providers) || []).filter((provider) => provider.active !== false)
      const totals = (data && data.totals) || { calls: 0, total: 0, input: 0, output: 0, cache: 0 }

      const rows = []
      for (const provider of providers) {
        const expanded = openId === provider.id
        const windows = provider.windows || {}
        const local = provider.local || {}
        rows.push(
          h(
            'tr',
            {
              key: provider.id,
              className: 'quota-board-row',
              tabIndex: 0,
              'aria-expanded': expanded,
              onClick: () => setOpenId(expanded ? null : provider.id),
              onKeyDown: (event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault()
                  setOpenId(expanded ? null : provider.id)
                }
              },
            },
            h(
              'td',
              null,
              h(
                'div',
                { className: 'quota-board-service' },
                h('span', { className: 'quota-board-service-name' }, provider.name),
                provider.balance && provider.balance.wallets && provider.balance.wallets.length
                  ? h(
                      'span',
                      { className: 'quota-board-service-meta' },
                      `${tr('balance')} ${provider.balance.wallets.map(money).join(' · ')}`,
                    )
                  : null,
                h(
                  'span',
                  { className: 'quota-board-service-meta' },
                  provider.auth || tr('unknown'),
                ),
              ),
            ),
            ...WINDOW_COLUMNS.map((column) =>
              h(
                'td',
                { key: column.key },
                h(WindowCell, {
                  window: windows[column.key],
                  localTokens: local[column.local] || 0,
                  tr,
                }),
              ),
            ),
            h('td', { className: 'num' }, exact(provider.total)),
          ),
        )
        if (!expanded) continue
        rows.push(
          h(
            'tr',
            { key: `${provider.id}-detail`, className: 'quota-board-detail' },
            h(
              'td',
              { colSpan: 5 },
              h(
                'div',
                { className: 'quota-board-detail-grid' },
                h(
                  'div',
                  { className: 'quota-board-detail-item' },
                  h('span', { className: 'quota-board-detail-key' }, tr('detailCalls')),
                  h('span', { className: 'quota-board-detail-val' }, exact(provider.calls)),
                ),
                h(
                  'div',
                  { className: 'quota-board-detail-item' },
                  h('span', { className: 'quota-board-detail-key' }, tr('detailTokens')),
                  h(
                    'span',
                    { className: 'quota-board-detail-val' },
                    `${compact(provider.input)} / ${compact(provider.output)} / ${compact(provider.cache)}`,
                  ),
                ),
                h(
                  'div',
                  { className: 'quota-board-detail-item' },
                  h('span', { className: 'quota-board-detail-key' }, tr('detailFirst')),
                  h('span', { className: 'quota-board-detail-val' }, clock(provider.firstUsed)),
                ),
                h(
                  'div',
                  { className: 'quota-board-detail-item' },
                  h('span', { className: 'quota-board-detail-key' }, tr('detailLast')),
                  h('span', { className: 'quota-board-detail-val' }, clock(provider.lastUsed)),
                ),
                h(
                  'div',
                  { className: 'quota-board-detail-item' },
                  h('span', { className: 'quota-board-detail-key' }, tr('detailModels')),
                  h(
                    'span',
                    { className: 'quota-board-detail-val' },
                    (provider.models || []).map((m) => `${m.model} × ${exact(m.calls)}`).join('，') || '—',
                  ),
                ),
                provider.balance
                  ? h(
                      'div',
                      { className: 'quota-board-detail-item' },
                      h('span', { className: 'quota-board-detail-key' }, tr('balance')),
                      h(
                        'span',
                        { className: 'quota-board-detail-val' },
                        [
                          ...provider.balance.wallets.map(money),
                          provider.balance.bonusWallets && provider.balance.bonusWallets.length
                            ? `${tr('bonus')} ${provider.balance.bonusWallets.map(money).join(' · ')}`
                            : null,
                        ]
                          .filter(Boolean)
                          .join(' · ') || '—',
                      ),
                    )
                  : null,
                h(
                  'div',
                  { className: 'quota-board-detail-item' },
                  h('span', { className: 'quota-board-detail-key' }, tr('detailSource')),
                  h(
                    'span',
                    { className: 'quota-board-detail-val' },
                    provider.windows ? tr('detailSourceApi') : tr('detailSourceLocal'),
                  ),
                ),
                provider.windowsError
                  ? h(
                      'div',
                      { className: 'quota-board-detail-item' },
                      h('span', { className: 'quota-board-detail-key' }, 'API'),
                      h('span', { className: 'quota-board-error' }, provider.windowsError),
                    )
                  : null,
              ),
            ),
          ),
        )
      }

      const body = []
      if (state.status === 'loading' && !data) {
        body.push(
          h(
            'tr',
            { key: 'state' },
            h('td', { colSpan: 5 }, h('div', { className: 'quota-board-state' }, tr('loading'))),
          ),
        )
      } else if (state.status === 'error' && !data) {
        body.push(
          h(
            'tr',
            { key: 'state' },
            h(
              'td',
              { colSpan: 5 },
              h(
                'div',
                { className: 'quota-board-state' },
                h('span', null, tr('failed')),
                h('code', { className: 'quota-board-error' }, state.error),
                h('button', { type: 'button', className: 'quota-board-btn', onClick: load }, tr('retry')),
              ),
            ),
          ),
        )
      } else if (providers.length === 0) {
        body.push(
          h(
            'tr',
            { key: 'state' },
            h('td', { colSpan: 5 }, h('div', { className: 'quota-board-state' }, tr('empty'))),
          ),
        )
      } else {
        body.push(...rows)
      }

      const stamp = data && data.generatedAt ? `${tr('updated')} ${clock(data.generatedAt)}` : ''

      return h(
        Fragment,
        null,
        h('style', { key: 'quota-board-css' }, CSS),
        h(
          'div',
          { className: 'quota-board-page' },
          h(
            'div',
            { className: 'quota-board-inner' },
            h(
              'header',
              { className: 'quota-board-head' },
              h(
                'div',
                { className: 'quota-board-heading' },
                h('h1', { className: 'quota-board-title' }, tr('title')),
                h('p', { className: 'quota-board-subtitle' }, tr('subtitle')),
              ),
              h(
                'div',
                { className: 'quota-board-toolbar' },
                stamp ? h('span', { className: 'quota-board-stamp' }, stamp) : null,
                h(
                  'button',
                  { type: 'button', className: 'quota-board-btn', onClick: load },
                  tr('refresh'),
                ),
              ),
            ),
            h(
              'div',
              { className: 'quota-board-table-wrap' },
              h(
                'table',
                { className: 'quota-board-table', 'aria-label': tr('title') },
                h(
                  'colgroup',
                  null,
                  h('col', { style: { width: '28%' } }),
                  h('col', { style: { width: '18%' } }),
                  h('col', { style: { width: '18%' } }),
                  h('col', { style: { width: '20%' } }),
                  h('col', { style: { width: '16%' } }),
                ),
                h(
                  'thead',
                  null,
                  h(
                    'tr',
                    null,
                    h('th', { scope: 'col' }, tr('colService')),
                    ...WINDOW_COLUMNS.map((column) => h('th', { key: column.key, scope: 'col' }, tr(column.labelKey))),
                    h('th', { scope: 'col', className: 'num' }, tr('colTotal')),
                  ),
                ),
                h('tbody', null, body),
                providers.length > 0
                  ? h(
                      'tfoot',
                      null,
                      h(
                        'tr',
                        null,
                        h('td', null, tr('totalRow')),
                        h('td', null, ''),
                        h('td', null, ''),
                        h('td', null, ''),
                        h('td', { className: 'num' }, exact(totals.total)),
                      ),
                    )
                  : null,
              ),
            ),
            h(
              'div',
              { className: 'quota-board-foot' },
              h('p', { className: 'quota-board-note' }, tr('footnote')),
              data ? h('p', { className: 'quota-board-note' }, `${data.source || ''} · ${data.scanned ? data.scanned.files : 0} ${tr('files')}`) : null,
            ),
          ),
        ),
      )
    }

    function QuotaIcon({ size }) {
      const s = size || 16
      return h(
        'svg',
        {
          width: s,
          height: s,
          viewBox: '0 0 16 16',
          'aria-hidden': 'true',
          focusable: 'false',
          style: { display: 'block', color: 'currentColor' },
        },
        h('rect', { x: 1.6, y: 2.6, width: 12.8, height: 10.8, rx: 2.2, fill: 'none', stroke: 'currentColor', strokeWidth: 1.1, opacity: 0.9 }),
        h('line', { x1: 1.6, y1: 5.8, x2: 14.4, y2: 5.8, stroke: 'currentColor', strokeWidth: 1, opacity: 0.7 }),
        h('line', { x1: 4.4, y1: 8.8, x2: 7.2, y2: 8.8, stroke: 'currentColor', strokeWidth: 1.1 }),
        h('line', { x1: 4.4, y1: 11, x2: 9.6, y2: 11, stroke: 'currentColor', strokeWidth: 1.1, opacity: 0.6 }),
      )
    }

    return {
      inject: ['slots', 'locale', 'layout'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, { zh: DICT.zh, en: DICT.en }), 'quota board: dictionaries')
        const t = ctx.locale.bind(NS)

        ctx.slots.inject('main', () =>
          ctx.slots.register(
            {
              name: 'main',
              key: PANEL_ID,
              locale: NS,
            },
            QuotaPage,
          ),
        )

        ctx.slots.inject('sidebar.panellist', () =>
          ctx.slots.register(
            {
              name: 'sidebar.panellist',
              id: PANEL_ID,
              order: 24,
              label: () => t('entry'),
              locale: NS,
            },
            QuotaIcon,
          ),
        )

        ctx.effect(
          () => () => {
            try {
              if (ctx.layout.panelInfo.getSnapshot().activePanelId === PANEL_ID) ctx.layout.selectPanel(null)
            } catch (_error) {}
          },
          'quota board: panel cleanup',
        )
      },
    }
  },
})
