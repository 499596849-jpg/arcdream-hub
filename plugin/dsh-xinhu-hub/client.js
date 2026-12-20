window.__ModuleLoader__.load({
  id: 'dsh-xinhu-hub-ui',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    const NS = 'dsh-xinhu-hub-ui'
    const HUB_BASE = 'http://127.0.0.1:4787/'
    const PANEL_ID = 'xinhu-hub-memory'
    const MODES = ['starmap', 'novel', 'papers', 'memory', 'bridge', 'files']

    const ZH = {
      label: '中枢模式：',
      'modes.starmap': '星图',
      'modes.novel': '小说',
      'modes.papers': '论文',
      'modes.memory': '记忆',
      'modes.bridge': '互通桥',
      'modes.files': '文件',
      'hint.starmap': '打开中枢星图',
      'hint.novel': '打开小说模式',
      'hint.papers': '打开论文库',
      'hint.memory': '打开记忆区',
      'hint.bridge': '打开互通桥',
      'hint.files': '打开文件搜索',
      'sidebar.label': '记忆',
      'sidebar.hint': 'XINHU 数字中枢 · 记忆',
      'panel.title': 'XINHU 数字中枢 · 记忆',
      'panel.subtitle': '本地优先的数字中枢：记忆、星图、小说、论文和互通桥都在本机。',
      'panel.local': '本地记忆',
      'panel.localHint': '可新建、可删除；只属于这台电脑。',
      'panel.shared': '共用记忆',
      'panel.sharedHint': '来自伪人插件 / 互通桥，只读；不会被这里误删。',
      'panel.open': '打开完整记忆区',
      'panel.starmap': '星图',
      'panel.novel': '小说',
      'panel.papers': '论文',
      'panel.bridge': '互通桥',
      'panel.note': 'DSH 里放的是入口，完整列表在本地中枢页打开；数据不会上传。',
      'action.brain': '打开 XINHU 记忆',
      'action.brainHint': '打开 XINHU 记忆区',
      'settings.label': '数字中枢',
      'settings.title': 'XINHU 数字中枢',
      'settings.subtitle': '本地优先：文件索引、工作区互通、记忆、星图、小说、论文和互通桥都在本机；安装后自动索引工作区。',
      'settings.open': '打开数字中枢',
      'settings.modes': '快捷入口',
      'settings.tip': 'Hub 状态 / 自动索引进度 / 更新：在对话里调 xinhu_hub_status 或 xinhu_hub_update；后台地址 http://127.0.0.1:4787。',
      'settings.douyin': '刷抖音入口由伪人插件 dsh-douyin-browser-local 1.5.2+ 提供，装好后会和「数字中枢」并排出现在设置里；没看到就先升级伪人插件并重启 DSH。',
      'settings.files': '文件搜索',
    }
    const EN = {
      label: 'Hub:',
      'modes.starmap': 'Star map',
      'modes.novel': 'Novel',
      'modes.papers': 'Papers',
      'modes.memory': 'Memory',
      'modes.bridge': 'Bridge',
      'modes.files': 'Files',
      'hint.starmap': 'Open the Hub star map',
      'hint.novel': 'Open novel mode',
      'hint.papers': 'Open the paper library',
      'hint.memory': 'Open the memory area',
      'hint.bridge': 'Open the bridge',
      'hint.files': 'Open file search',
      'sidebar.label': 'Memory',
      'sidebar.hint': 'XINHU Hub · Memory',
      'panel.title': 'XINHU Hub · Memory',
      'panel.subtitle': 'Local-first hub for memory, star map, novel, papers and bridge.',
      'panel.local': 'Local memory',
      'panel.localHint': 'Editable and removable; stays on this machine.',
      'panel.shared': 'Shared memory',
      'panel.sharedHint': 'Read-only from the persona plugin / bridge; never deleted here.',
      'panel.open': 'Open full memory area',
      'panel.starmap': 'Star map',
      'panel.novel': 'Novel',
      'panel.papers': 'Papers',
      'panel.bridge': 'Bridge',
      'panel.note': 'This is the DSH entry; the full list opens in the local Hub page. Nothing is uploaded.',
      'action.brain': 'Save to XINHU memory',
      'action.brainHint': 'Open the XINHU memory area',
      'settings.label': 'Digital Hub',
      'settings.title': 'XINHU Digital Hub',
      'settings.subtitle': 'Local-first file index, workspace bridge, memory, star map, novel, papers and bridge; workspaces are indexed automatically after install.',
      'settings.open': 'Open Digital Hub',
      'settings.modes': 'Shortcuts',
      'settings.tip': 'Hub status / auto-index progress / updates: call xinhu_hub_status or xinhu_hub_update in chat; local URL http://127.0.0.1:4787.',
      'settings.douyin': 'The Douyin settings entry comes from the persona plugin dsh-douyin-browser-local 1.5.2+; once installed it appears next to Digital Hub in Settings. If missing, upgrade that plugin and restart DSH.',
      'settings.files': 'File search',
    }

    function openHub(mode) {
      try {
        window.open(HUB_BASE + '#' + mode, '_blank', 'noopener,noreferrer')
      } catch (error) {
        // A blocked popup must not break the surrounding chat.
      }
    }

    function BrainIcon({ size = 20, active = false }) {
      return h('svg', {
        width: size,
        height: size,
        viewBox: '0 0 24 24',
        fill: 'none',
        'aria-hidden': true,
        style: { display: 'block', color: active ? 'var(--dsw-alias-brand-primary)' : 'var(--dsw-alias-label-secondary)' },
      },
        h('path', {
          d: 'M9.2 4.2C7 4.2 5.2 6 5.2 8.2c0 .8.2 1.5.6 2.1A4 4 0 0 0 4 13.8c0 2.2 1.8 4 4 4 .4 0 .8-.1 1.2-.2.5 1.4 1.8 2.4 3.3 2.4 1.2 0 2.3-.7 2.9-1.7.4.1.8.2 1.2.2 2.2 0 4-1.8 4-4 0-1.3-.6-2.4-1.5-3.1.2-.5.3-1 .3-1.5 0-2.2-1.8-4-4-4-.7 0-1.3.2-1.9.5-.6-1-1.7-1.6-2.9-1.6-.9 0-1.8.4-2.4 1.1Z',
          stroke: 'currentColor', strokeWidth: 1.5, strokeLinejoin: 'round',
        }),
        h('path', { d: 'M12 7v7M9 10h6M8.5 14c1.2-1.2 2.4-1.8 3.5-1.8s2.3.6 3.5 1.8', stroke: 'currentColor', strokeWidth: 1.2, strokeLinecap: 'round' })
      )
    }

    function HubModeBar() {
      const t = HubModeBar.translate
      const labelStyle = {
        color: 'var(--dsw-alias-label-secondary)',
        fontSize: 11,
        whiteSpace: 'nowrap',
        userSelect: 'none',
        marginRight: 2,
      }
      const barStyle = {
        display: 'flex',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: 6,
        padding: '5px 2px 1px',
        fontFamily: 'var(--dsw-font-family, "Microsoft YaHei", system-ui, sans-serif)',
      }
      const buttonStyle = {
        border: '1px solid var(--dsw-alias-border-l1)',
        borderRadius: 7,
        background: 'var(--dsw-alias-bg-layer-2)',
        color: 'var(--dsw-alias-label-primary)',
        fontSize: 11,
        lineHeight: 1.35,
        padding: '3px 8px',
        cursor: 'pointer',
      }
      return h('div', { style: barStyle, role: 'toolbar', 'aria-label': t('label') },
        h('span', { style: labelStyle }, t('label')),
        MODES.map(function (mode) {
          return h('button', {
            key: mode,
            type: 'button',
            style: buttonStyle,
            title: t('hint.' + mode),
            onClick: function () { openHub(mode) },
          }, t('modes.' + mode))
        })
      )
    }

    function MemoryPanel() {
      const t = MemoryPanel.translate
      const pageStyle = {
        minHeight: '100%',
        padding: '28px 28px 48px',
        color: 'var(--dsw-alias-label-primary)',
        fontFamily: 'var(--dsw-font-family, "Microsoft YaHei", system-ui, sans-serif)',
      }
      const wrapStyle = { maxWidth: 760, margin: '0 auto' }
      const cardStyle = {
        border: '1px solid var(--dsw-alias-border-l1)',
        borderRadius: 12,
        background: 'var(--dsw-alias-bg-layer-1)',
        padding: '16px 18px',
        marginTop: 14,
      }
      const titleStyle = { margin: 0, fontSize: 22, letterSpacing: '.02em' }
      const subStyle = { margin: '8px 0 0', color: 'var(--dsw-alias-label-secondary)', fontSize: 12, lineHeight: 1.7 }
      const gridStyle = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(220px,1fr))', gap: 10, marginTop: 12 }
      const miniStyle = { border: '1px solid var(--dsw-alias-border-l1)', borderRadius: 9, padding: '12px 13px', background: 'var(--dsw-alias-bg-layer-2)' }
      const buttonStyle = { marginTop: 10, border: '1px solid var(--dsw-alias-border-l2)', borderRadius: 7, background: 'var(--dsw-alias-bg-layer-2)', color: 'var(--dsw-alias-brand-primary)', padding: '6px 10px', fontSize: 12, cursor: 'pointer' }
      function card(title, hint, mode) {
        return h('div', { style: miniStyle },
          h('b', { style: { display: 'block', fontSize: 13, marginBottom: 4 } }, title),
          h('span', { style: { color: 'var(--dsw-alias-label-secondary)', fontSize: 11, lineHeight: 1.6 } }, hint),
          h('button', { type: 'button', style: buttonStyle, onClick: function () { openHub(mode) } }, t('panel.open'))
        )
      }
      return h('div', { style: pageStyle },
        h('div', { style: wrapStyle },
          h('h1', { style: titleStyle }, t('panel.title')),
          h('p', { style: subStyle }, t('panel.subtitle')),
          h('div', { style: cardStyle },
            h('div', { style: gridStyle },
              card(t('panel.local'), t('panel.localHint'), 'memory'),
              card(t('panel.shared'), t('panel.sharedHint'), 'memory')
            ),
            h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 14 } },
              ['starmap', 'novel', 'papers', 'bridge'].map(function (mode) {
                return h('button', { key: mode, type: 'button', style: buttonStyle, onClick: function () { openHub(mode) } }, t('panel.' + mode))
              })
            ),
            h('p', { style: { ...subStyle, marginTop: 14 } }, t('panel.note'))
          )
        )
      )
    }

    function SettingsPanel() {
      const t = SettingsPanel.translate
      const pageStyle = {
        minHeight: '100%',
        padding: '28px 28px 48px',
        color: 'var(--dsw-alias-label-primary)',
        fontFamily: 'var(--dsw-font-family, "Microsoft YaHei", system-ui, sans-serif)',
      }
      const wrapStyle = { maxWidth: 760, margin: '0 auto' }
      const cardStyle = {
        border: '1px solid var(--dsw-alias-border-l1)',
        borderRadius: 12,
        background: 'var(--dsw-alias-bg-layer-1)',
        padding: '18px 18px 16px',
        marginTop: 14,
      }
      const titleStyle = { margin: 0, fontSize: 22, letterSpacing: '.02em' }
      const subStyle = { margin: '8px 0 0', color: 'var(--dsw-alias-label-secondary)', fontSize: 12, lineHeight: 1.75 }
      const buttonStyle = { border: '1px solid var(--dsw-alias-border-l2)', borderRadius: 7, background: 'var(--dsw-alias-bg-layer-2)', color: 'var(--dsw-alias-brand-primary)', padding: '7px 11px', fontSize: 12, cursor: 'pointer' }
      const primaryStyle = { ...buttonStyle, background: 'var(--dsw-alias-brand-primary)', color: 'var(--dsw-alias-bg-base)', borderColor: 'transparent', fontWeight: 600 }
      const modes = ['starmap', 'novel', 'papers', 'memory', 'bridge', 'files']
      return h('div', { style: pageStyle },
        h('div', { style: wrapStyle },
          h('h1', { style: titleStyle }, t('settings.title')),
          h('p', { style: subStyle }, t('settings.subtitle')),
          h('div', { style: cardStyle },
            h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' } },
              h('button', { type: 'button', style: primaryStyle, onClick: function () { openHub('') } }, t('settings.open')),
              h('button', { type: 'button', style: buttonStyle, onClick: function () { openHub('memory') } }, t('panel.open'))
            ),
            h('div', { style: { marginTop: 14, fontSize: 12, color: 'var(--dsw-alias-label-secondary)' } }, t('settings.modes')),
            h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 8 } },
              modes.map(function (mode) {
                return h('button', { key: mode, type: 'button', style: buttonStyle, onClick: function () { openHub(mode) } }, t('modes.' + mode))
              })
            ),
            h('p', { style: { ...subStyle, marginTop: 16 } }, t('settings.tip')),
            h('p', { style: { ...subStyle, marginTop: 8 } }, t('settings.douyin'))
          )
        )
      )
    }

    function MemoryAction() {
      const t = MemoryAction.translate
      return h('button', {
        type: 'button',
        title: t('action.brainHint'),
        'aria-label': t('action.brain'),
        onClick: function () {
          try { MemoryAction.selectPanel(PANEL_ID) } catch (error) { openHub('memory') }
        },
        style: {
          display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
          width: 28, height: 28, padding: 0, border: '1px solid transparent', borderRadius: 7,
          background: 'transparent', color: 'var(--dsw-alias-label-secondary)', cursor: 'pointer',
        },
      }, h(BrainIcon, { size: 18 }))
    }

    return {
      inject: ['slots', 'locale', 'layout'],
      apply(ctx) {
        ctx.effect(function () { return ctx.locale.register(NS, 'zh', ZH) })
        ctx.effect(function () { return ctx.locale.register(NS, 'en', EN) })
        HubModeBar.translate = ctx.locale.bind(NS)
        MemoryPanel.translate = ctx.locale.bind(NS)
        MemoryAction.translate = ctx.locale.bind(NS)
        SettingsPanel.translate = ctx.locale.bind(NS)
        MemoryAction.selectPanel = function (id) { ctx.layout.selectPanel(id) }

        ctx.slots.inject('conversation.composer.dock', function () {
          return ctx.slots.register({
            name: 'conversation.composer.dock',
            id: 'xinhu-hub-modes',
            order: 43,
            label: function () { return HubModeBar.translate('label') },
          }, HubModeBar)
        })

        ctx.slots.inject('main', function () {
          return ctx.slots.register({ name: 'main', key: PANEL_ID }, MemoryPanel)
        })
        ctx.slots.inject('sidebar.panellist', function () {
          return ctx.slots.register({
            name: 'sidebar.panellist',
            id: PANEL_ID,
            order: 20,
            label: function () { return MemoryPanel.translate('sidebar.label') },
          }, BrainIcon)
        })
        ctx.slots.inject('conversation.chat.assistant-actions', function () {
          return ctx.slots.register({
            name: 'conversation.chat.assistant-actions',
            id: 'xinhu-memory-brain',
            order: 90,
            label: function () { return MemoryAction.translate('action.brain') },
          }, MemoryAction)
        })
        ctx.slots.inject('settings.section', function () {
          return ctx.slots.register({
            name: 'settings.section',
            id: 'xinhu-hub',
            order: 24,
            label: function () { return SettingsPanel.translate('settings.label') },
          }, SettingsPanel)
        })
      },
    }
  },
})
