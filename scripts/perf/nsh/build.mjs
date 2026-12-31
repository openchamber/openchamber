import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { repo } from './isolation.mjs'

const stores = {
  'lib/settings/registry.ts': 'SETTINGS_REGISTRY',
  'sync/session-children-window.ts': 'getIndexedParentId',
  'stores/useGlobalSessionsStore.ts': 'useGlobalSessionsStore',
  'stores/useProjectsStore.ts': 'useProjectsStore',
  'stores/useUIStore.ts': 'useUIStore',
  'stores/useSessionFoldersStore.ts': 'useSessionFoldersStore',
  'sync/session-ui-store.ts': 'useSessionUIStore',
}

export async function build(root) {
  const browser = join(repo, 'packages/ui/browser')
  const require = createRequire(join(browser, '../package.json'))
  const vite = await import(pathToFileURL(require.resolve('vite')))
  const outDir = join(root, 'web-dist')
  const seen = new Set()
  await vite.build({
    root: browser, configFile: join(browser, 'vite.config.ts'), logLevel: 'silent', cacheDir: join(root, 'vite'),
    build: { outDir, sourcemap: 'hidden' },
    plugins: [{
      name: 'nsh-local-inspection', enforce: 'pre',
      load(id) {
        const anchor = id.split('/packages/ui/src/')[1]
        if (!Object.hasOwn(stores, anchor) && ![
          'contexts/ThemeSystemContext.tsx', 'components/chat/column/ChatViewport.tsx',
          'components/session/SessionSidebar.tsx', 'components/chat/column/LeadResults.tsx',
          'sync/sync-event-dispatch.ts', 'components/chat/work-status/useSubagentCostRollup.ts',
          'components/chat/workflows/OperatorChildWorkflowApprovals.tsx',
          'sync/event-pipeline.ts', 'sync/session-materialization-recovery.ts',
        ].includes(anchor)) return
        const code = readFileSync(id, 'utf8')
        if (anchor === 'components/chat/workflows/OperatorChildWorkflowApprovals.tsx') {
          const marker = 'collectOperatorChildren = (rootId: string, sessions: readonly Session[]): Session[] => {'
          if (!code.includes(marker)) throw new Error('approval marker')
          return code.replace(marker, `${marker}
            globalThis.__nshApprovals = (globalThis.__nshApprovals ?? 0) + 1`)
        }
        if (anchor === 'contexts/ThemeSystemContext.tsx') {
          const marker = 'return (\n    <ThemeSystemContext.Provider'
          if (!code.includes(marker)) throw new Error('theme marker')
          return `import { useLayoutEffect as useBenchTheme } from 'react';\n` + code.replace(marker,
            `useBenchTheme(() => {
              globalThis.__nshTheme = { themeId: currentTheme.metadata.id, useSystemTheme: preferences.themeMode === 'system' }
            }); ${marker}`)
        }
        const commit = {
          'components/chat/column/ChatViewport.tsx': ['chat', 'const timelineRootRef = React.useRef'],
          'components/session/SessionSidebar.tsx': ['sidebar', 'const sessionSearchInputRef = React.useRef'],
          'components/chat/column/LeadResults.tsx': ['lead', 'const { data, busy, failed, reload, run } = props.overview;'],
        }[anchor]
        if (commit) {
          const [name, marker] = commit
          if (code.split(marker).length !== 2) throw new Error('commit marker')
          return `import { useLayoutEffect as useBenchCommit } from 'react';\n` + code.replace(marker,
            `useBenchCommit(() => { globalThis.__nsh_${name} = (globalThis.__nsh_${name} ?? 0) + 1 }); ${marker}`)
        }
        if (anchor === 'sync/sync-event-dispatch.ts') {
          const marker = 'const materializationResult = typeof reducerResult === "boolean" ? undefined : reducerResult.materialization'
          if (!code.includes(marker)) throw new Error('dispatch marker')
          return code.replace(marker, `${marker}
            if (newlyClonedFields.includes("part")) {
              globalThis.__nshPartCopies = (globalThis.__nshPartCopies ?? 0) + 1
              if (!reducerChanged) globalThis.__nshDiscardedCopies = (globalThis.__nshDiscardedCopies ?? 0) + 1
              if (materializationResult?.reason === "orphan-delta" || materializationResult?.reason === "missing-delta-part")
                globalThis.__nshRecoveryCopies = (globalThis.__nshRecoveryCopies ?? 0) + 1
            }`)
        }
        if (anchor === 'components/chat/work-status/useSubagentCostRollup.ts') {
          const marker = 'const next = Array.from(childStores.children'
          const calculate = '() => computeRollup(tree, sessionId)'
          if (!code.includes(marker) || !code.includes(calculate)) throw new Error('rollup marker')
          return code.replace(marker, `globalThis.__nshSliceReads = (globalThis.__nshSliceReads ?? 0) + 1; ${marker}`)
            .replace(calculate, '() => { globalThis.__nshRollups = (globalThis.__nshRollups ?? 0) + 1; return computeRollup(tree, sessionId) }')
        }
        if (anchor === 'sync/event-pipeline.ts') {
          const marker = 'syncDebug.pipeline.flush(events.length)'
          if (!code.includes(marker)) throw new Error('flush marker')
          return code.replace(marker, `${marker}; globalThis.__nshFlushes = (globalThis.__nshFlushes ?? 0) + 1`)
        }
        if (anchor === 'sync/session-materialization-recovery.ts') {
          const marker = 'countSyncPerformance("materializationEnqueues")'
          if (!code.includes(marker)) throw new Error('recovery marker')
          return code.replace(marker, `${marker}
            if (request.reason === "orphan-delta") globalThis.__nshOrphans = (globalThis.__nshOrphans ?? 0) + 1
            if (request.reason === "missing-delta-part") globalThis.__nshMissing = (globalThis.__nshMissing ?? 0) + 1`)
        }
        const name = stores[anchor]
        if (!name) return
        seen.add(name)
        return `${code}\n;(globalThis.__nsh ??= {}).${name} = ${name};`
      },
    }],
  })
  if (seen.size !== Object.keys(stores).length) throw new Error('build')
  return outDir
}
