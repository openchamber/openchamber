import { setTimeout as wait } from 'node:timers/promises'
import { isDeepStrictEqual } from 'node:util'
import { appearance as appearanceKeys } from './preferences.mjs'
import { calibrate, evaluate, hottest, measure, until } from './measure.mjs'

function state() {
  const stores = window.__nsh
  if (!stores?.useSessionUIStore || !stores.useGlobalSessionsStore || !stores.useProjectsStore || !stores.useUIStore) return null
  const index = stores.useGlobalSessionsStore.getState()
  const projects = stores.useProjectsStore.getState()
  return { ready: index.status === 'ready', projects: projects.projects.length, sessions: index.entityById.size }
}

async function audit(call, data, storage) {
  const parent = s => s.parentID || s.metadata.openchamber.parentID
  const children = data.sessions.filter(parent)
  const appearance = appearanceKeys.filter(key => Object.hasOwn(data.settings, key))
  const observed = await evaluate(call, (ids, keys) => {
    const stores = window.__nsh
    const index = stores.useGlobalSessionsStore.getState()
    const ui = stores.useUIStore.getState()
    const live = {}
    for (const key of keys) {
      const reader = stores.SETTINGS_REGISTRY?.[key]?.ui?.read
      if (reader) live[key] = reader()
      else if (Object.hasOwn(ui, key)) live[key] = ui[key]
    }
    return {
      live: { ...live, ...window.__nshTheme },
      sidebarVisible: !!document.querySelector('[data-theme-part="sidebar"]')?.getClientRects().length,
      projects: stores.useProjectsStore.getState().projects.map(p => p.path),
      links: window.__nshChildren ?? null,
      indexed: stores.getIndexedParentId ? ids.map(id => stores.getIndexedParentId(id)) : null,
      folders: Object.values(stores.useSessionFoldersStore.getState().foldersMap).flat().length,
      sessions: Array.from(index.entityById.keys()), active: index.activeSessions.length, archived: index.archivedSessions.length,
      tabs: JSON.parse(localStorage.getItem('session-tabs-store') || '{}').state?.tabIds?.length ?? 0,
      sidebar: Object.keys(localStorage).filter(k => k.startsWith('oc.sessions.')).length,
      panels: Object.keys(ui.contextPanelByDirectory || {}).length,
      contextTabs: Object.values(ui.contextPanelByDirectory || {}).reduce((n, panel) => n + panel.tabs.length, 0),
      ui: JSON.parse(localStorage.getItem('ui-store') || '{}').state ?? {},
    }
  }, children.map(s => s.id), appearance)
  const readable = appearance.filter(k => Object.hasOwn(observed.live, k))
  const differences = readable.filter(k => !isDeepStrictEqual(observed.live[k], data.settings[k]))
  const projects = new Set(observed.projects)
  const sessions = new Set(observed.sessions)
  const source = JSON.parse(storage['ui-store'] || '{}').state ?? {}
  const keys = Object.keys(source)
  const matches = key => JSON.stringify(observed.ui[key]) === JSON.stringify(source[key])
  const panelKeys = keys.filter(k => /panel|sidebar|zone|layout/i.test(k))
  const absent = data.sessions.filter(s => !sessions.has(s.id))
  const missing = absent.filter(s => !parent(s) || observed.links?.[s.id]?.parentID !== parent(s))
  const missingOther = missing.filter(s => !data.nshIds.has(s.id)).length
  return {
    projects: projects.size, missingProjects: data.settings.projects.filter(p => !projects.has(p.path)).length, folders: observed.folders,
    sessions: sessions.size, active: observed.active, archived: observed.archived,
    missing: missing.length, missingOther, missingNsh: missing.length - missingOther,
    roots: data.sessions.length - children.length, missingRoots: absent.filter(s => !parent(s)).length,
    appearanceRead: readable.length, appearanceMatched: readable.length - differences.length,
    appearanceDifferences: differences, appearanceUnavailable: appearance.filter(k => !readable.includes(k)),
    sidebarVisible: observed.sidebarVisible,
    expectedChildren: children.length, childIndexCount: observed.links ? Object.keys(observed.links).length : null,
    missingChildren: observed.links ? children.filter(s => !observed.links[s.id]).length : null,
    wrongParents: observed.links ? children.filter(s => observed.links[s.id] && observed.links[s.id].parentID !== parent(s)).length : null,
    rendererParentMismatches: observed.indexed ? children.filter((s, i) => observed.indexed[i] !== parent(s)).length : null,
    extra: sessions.size - data.sessions.length + absent.length,
    tabCount: observed.tabs, sidebarKeys: observed.sidebar, panels: observed.panels, contextTabs: observed.contextTabs,
    uiKeys: keys.length, uiMatched: keys.filter(matches).length, panelKeys: panelKeys.length, panelMatched: panelKeys.filter(matches).length,
  }
}

const ready = id => window.__nsh.useSessionUIStore.getState().currentSessionId === id
  && [...document.querySelectorAll('[data-scrollbar="chat"]')].some(el => el.clientHeight && el.scrollHeight > el.clientHeight + 100)
  && !document.querySelector('[data-chat-hydration-skeleton],[data-timeline-reveal="pending"]')

async function select(call, target) {
  const start = performance.now()
  await evaluate(call, async ({ sessionId, directory, owner }) => {
    const projects = window.__nsh.useProjectsStore.getState()
    const project = projects.projects.find(p => p.path === (owner ?? directory))
    if (project && project.id !== projects.activeProjectId) {
      projects.setActiveProject(project.id)
      await new Promise(resolve => setTimeout(resolve, 400))
    }
    const store = window.__nsh.useSessionUIStore
    if (owner && owner !== directory) {
      const worktrees = new Map(store.getState().availableWorktreesByProject)
      const entries = worktrees.get(owner) ?? []
      if (!entries.some(w => w.path === directory)) {
        worktrees.set(owner, [...entries, { path: directory, projectDirectory: owner, branch: 'replay', label: 'Replay' }])
        store.setState({ availableWorktreesByProject: worktrees })
      }
    }
    await store.getState().setCurrentSession(sessionId, directory, { confirmedDirectory: true })
  }, target)
  try { await until(call, ready, target.sessionId) }
  catch (error) {
    console.error(await evaluate(call, id => ({
      selected: window.__nsh.useSessionUIStore.getState().currentSessionId === id,
      chat: [...document.querySelectorAll('[data-scrollbar="chat"]')].map(el => [el.clientHeight, el.scrollHeight]),
      pending: !!document.querySelector('[data-chat-hydration-skeleton],[data-timeline-reveal="pending"]'),
      focused: document.hasFocus(),
    }), target.sessionId))
    throw error
  }
  return Math.round(performance.now() - start)
}

async function scroll(call, duration, scrollInput) {
  const point = await evaluate(call, () => {
    const el = [...document.querySelectorAll('[data-scrollbar="chat"]')].find(node => node.clientHeight && node.scrollHeight > node.clientHeight)
    const rect = el.getBoundingClientRect()
    for (const dx of [.48,.2,.8,.1,.9]) for (const dy of [.5,.3,.7,.2,.8]) {
      const px = Math.round(rect.x + rect.width * dx), py = Math.round(rect.y + rect.height * dy)
      if (el.contains(document.elementFromPoint(px,py))) return { x:px, y:py }
    }
    return null
  })
  if (!point) throw new Error('covered chat')
  if (scrollInput === 'gesture') {
    let distance = 0
    for (let i = 0; i < duration / 1000; i++) {
      const yDistance = i % 2 ? -4500 : 5500
      await call('Input.synthesizeScrollGesture', {
        ...point, yDistance, speed: Math.abs(yDistance), gestureSourceType: 'mouse', preventFling: true,
      })
      distance += Math.abs(yDistance)
    }
    return { scrollInput, sent: duration / 1000, distance }
  }
  const start = performance.now()
  let sent = 0
  for (let i = 0; i < duration / 25; i++) {
    const delay = start + i * 25 - performance.now()
    if (delay < -25) continue
    if (delay > 0) await wait(delay)
    await call('Input.dispatchMouseEvent', { type: 'mouseWheel', ...point, deltaX: 0, deltaY: Math.floor(i / 40) % 2 ? 130 : -160 })
    sent++
  }
  return { scrollInput, sent }
}

async function type(call, duration) {
  await until(call, () => {
    const el = [...document.querySelectorAll('[data-composer-slot] :is(textarea,[contenteditable]:not([contenteditable="false"]))')].find(node => node.clientHeight)
    if (!el) return null
    el.focus()
    return document.activeElement === el
  })
  if (!await evaluate(call, () => !!document.activeElement?.closest('[data-composer-slot]'))) throw new Error('composer')
  let sent = 0
  for (const start = performance.now(); performance.now() - start < duration;) {
    await call('Input.insertText', { text: 'nsh sample '[sent++ % 11] })
    await wait(60)
  }
  return { sent }
}

async function panel(call, directory, open) {
  await evaluate(call, (dir, wanted) => {
    if (!!document.querySelector('[data-lead-results]') !== wanted) window.__nsh.useUIStore.getState().openContextSurface(dir, 'subagents')
  }, directory, open)
  await until(call, wanted => wanted ? !!document.querySelector('[data-lead-stats]') : !document.querySelector('[data-lead-results]'), open)
}

export async function scenarios({ desktop, stream, data, targets, storage, mode, duration, stage, dist, profile, diagnostic, variant, scrollInput }) {
  const { info, call, pids } = desktop
  stage('index')
  const end = performance.now() + 60000
  let current
  do {
    current = await evaluate(call, state)
    if (current?.ready && current.projects && current.sessions) break
    await wait(300)
  } while (performance.now() < end)
  if (!current?.sessions || !current.projects) throw new Error('index')
  await wait(1500)
  if (data.expected.nested) await until(call, () => !!window.__nshChildren)
  const actual = await audit(call, data, storage)
  if (!data.settings.projects.some(p => p.path === targets.nsh.directory)) {
    targets.nsh.owner = targets.lead.directory
    actual.simulatedWorktree = true
  }
  const plan = stream.metrics().planned
  const archived = data.sessions.filter(s => s.time.archived).length
  if (plan.lanes && (plan.initialArchived !== archived || plan.initialActive !== data.sessions.length - archived)) {
    throw new Error('initial catalog')
  }
  stage('warm')
  for (const key of ['other', 'nsh', 'lead']) {
    stage(`warm-${key}`)
    await select(call, targets[key])
  }
  stage('panel')
  await panel(call, targets.lead.directory, false)
  stage('calibration')
  let calibration
  for (let attempt = 0; attempt < 3; attempt++) {
    await call('focus')
    await wait(1200)
    try {
      calibration = await calibrate(call)
      break
    } catch (error) {
      if (error.message !== 'focus' || attempt === 2) throw error
    }
  }
  const frameMs = calibration.p50
  const ctx = { call, pids, stream, frameMs, diagnostic }
  const phases = {}
  const phase = async (key, action) => {
    stage(key)
    phases[key] = await measure(ctx, action)
  }
  if (!stream.metrics().clients) throw new Error('upstream')
  const foreground = variant.startsWith('nsh') ? targets.nsh : variant === 'other' ? targets.other : targets.lead
  if (foreground !== targets.lead) await select(call, foreground)
  await panel(call, foreground.directory, variant === 'opened')
  await wait(750)
  await call('focus')
  await call('Performance.enable')
  const profiles = {}
  if (profile) await call('Profiler.enable')
  const sampled = async (name, action) => {
    if (profile) await call('Profiler.start')
    await phase(name, action)
    if (profile) profiles[name] = (await call('Profiler.stop')).profile
  }
  await phase('startup', async () => { stream.start(mode); await wait(1000 / stream.metrics().speed) })
  const speed = stream.metrics().speed
  const untilReplay = ms => wait(Math.max(0, ms / speed - stream.metrics().elapsedMs - 250))
  await phase('steady', () => untilReplay(8500))
  await phase('wave', () => untilReplay(12000))
  await sampled('scroll', () => scroll(call, duration, scrollInput))
  const { wheelDispatch, scrollTop, frames } = phases.scroll
  if (!wheelDispatch.n || !scrollTop.travel || !frames.n) throw new Error('no chat scroll')
  const typingOnLead = !await evaluate(call, () => !!document.querySelector('[data-composer-slot] :is(textarea,[contenteditable])'))
  if (typingOnLead) {
    await select(call, targets.lead)
    await wait(500)
  }
  await sampled('typing', async () => ({ ...await type(call, duration), typingOnLead }))
  await panel(call, typingOnLead ? targets.lead.directory : foreground.directory, false)
  await phase('switch', async () => {
    const timings = []
    for (const target of [targets.nsh, targets.lead, targets.other, targets.nsh, targets.other, targets.nsh]) {
      timings.push(await select(call, target))
      await wait(250)
    }
    return { timings }
  })
  const metrics = stream.stop()
  const hot = profile ? hottest(profiles.scroll, dist) : []
  const typingHot = profile ? hottest(profiles.typing, dist) : []
  const finalIndex = await evaluate(call, state)
  if (plan.lanes) {
    const sourceIds = new Set(data.sessions.map(s => s.id))
    const ids = await evaluate(call, () => Array.from(window.__nsh.useGlobalSessionsStore.getState().entityById.keys()))
    finalIndex.expectedNewRoots = plan.syntheticSessions
    finalIndex.newRoots = ids.filter(id => !sourceIds.has(id)).length
    finalIndex.newRootsMatch = actual.extra === 0 && finalIndex.newRoots === plan.syntheticSessions
  }
  const { events, bytes, planned, lagMs, writeLagMs, connections, disconnects, withoutClient, backpressure,
    writeErrors, maxActive, errors, denied, scenario, stepStarts, stepEnds } = metrics
  return { mode, variant, info, calibration, actual, finalIndex, phases, hot, typingHot, counts: await call('counts'),
    stream: { scenario, events, bytes, planned, lagMs, writeLagMs, connections, disconnects, withoutClient, backpressure,
      types: metrics.types, reads: metrics.reads, writes: metrics.writes, writeBytes: metrics.writeBytes,
      plannedGapMs: metrics.plannedGapMs, actualGapMs: metrics.actualGapMs, finalMismatches: metrics.finalMismatches,
      reversals: metrics.reversals, active: metrics.active, speed: metrics.speed,
      writeErrors, maxActive, errors, denied, stepStarts, stepEnds } }
}
