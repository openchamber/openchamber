// Synthetic Squad fixtures for the Overview and task detail scenes.
// No real sessions, machines, paths, or private data live here.

type Outcome = 'pass' | 'fail' | 'blocked' | 'ready' | 'partial'
type Spent = { cost: number; tokens: number; missing: boolean }
type Finding = { id: string; title: string; detail: string }
type Artifact = {
  id: string; kind: 'screenshot' | 'before' | 'after' | 'test' | 'file' | 'measurement'
  label: string; name: string; mime: string; size: number; pair?: string
}
type Interval = {
  attempt: number; startedAt?: number; finishedAt?: number; phase?: string; worker?: string
  sessionId?: string; machine?: string; machineId?: string; model: string; spent?: Spent
  reason?: string; outcome?: Outcome
}
type Report = {
  summary: string; evidence: string[]; outcome?: Outcome; findings?: Finding[]; artifacts?: Artifact[]
}
type HistoryEntry = Interval & { report?: Report; updates?: Report[] }
type Message = {
  id: number; at: number; from: string
  to: { agent?: string; task?: string; tasks?: string[]; role?: string; group?: string }
  text: string; recipients: string[]
}
type Phase = { name: string; brief: string; resources: string[] }
type FollowUp = { squadId: string; key: string; attempt: number; findingId: string }
type QueueTask = {
  escalated?: boolean
  dependencies?: string[]; dependencyConditions?: Record<string, 'accepted' | 'pass' | 'result'>
  startedAt?: number; finishedAt?: number; attempts?: number
  key: string; title?: string; role: string; brief: string
  state: 'running' | 'blocked' | 'queued' | 'done' | 'cancelled'
  question?: string; waiting: string[]; model?: string; machine?: string; machineId?: string; sessionId?: string
  worker?: string; accepted?: boolean; outcome?: Outcome; summary?: string
  dependsOn?: string[]; verifies?: string; followUp?: FollowUp; intervals?: Interval[]; spent?: Spent
}
type TaskDetails = {
  sessionId: string; poolId: string; revision: number; key: string; title?: string; brief: string
  acceptance?: string; role?: string; state?: string; worker?: string
  dependsOn: string[]; resources: string[]; verifies?: string; followUp?: FollowUp
  phases?: Phase[]; phaseIndex?: number; question?: string; answer?: string
  summary?: string; evidence?: string[]; outcome?: Outcome; findings?: Finding[]; accepted?: boolean
  intervals?: Interval[]; spent?: Spent; history?: HistoryEntry[]; artifacts?: Artifact[]
}
type PoolSummary = {
  closedAt?: number
  poolId: string; revision: number; goal: string; state: string
  title?: string; summary?: string; outcome?: Outcome; accepted?: number
  total: number; done: number; running: number; blocked: number
}
type SquadFixture = {
  pool: PoolSummary
  queue: { sessionId: string; poolId: string; revision: number; tasks: QueueTask[] }
  details: Record<string, TaskDetails>
  messages: Message[]
}
type TaskSpec = {
  escalated?: boolean
  key: string; title?: string; role?: string; brief: string; acceptance?: string
  state: 'running' | 'blocked' | 'queued' | 'done' | 'cancelled'
  worker?: string; dependsOn?: string[]; resources?: string[]; verifies?: string
  followUp?: FollowUp; phases?: Phase[]; phaseIndex?: number
  question?: string; answer?: string; summary?: string; evidence?: string[]
  outcome?: Outcome; findings?: Finding[]; accepted?: boolean
  intervals?: Interval[]; spent?: Spent; history?: HistoryEntry[]; artifacts?: Artifact[]
  model?: string; machine?: string; machineId?: string; sessionId?: string
}

const SESSION = 'ses_overview_synthetic'
const MODEL = 'synthetic/worker'
const T0 = 1797100000000
const minute = 60_000
const at = (base: number, offset: number) => base + offset * minute
const spent = (cost: number, tokens: number, missing = false): Spent => ({ cost, tokens, missing })
const interval = (
  base: number, attempt: number, start: number, finish: number | null,
  extra: Partial<Interval> = {},
): Interval => ({
  attempt, startedAt: at(base, start), finishedAt: finish === null ? undefined : at(base, finish),
  model: MODEL, ...extra,
})
const history = (entry: Interval, report?: Report, updates?: Report[]): HistoryEntry => ({ ...entry, report, updates })
const exactBrief = (length: number, seed: string) => {
  let value = ''
  while (value.length < length) value += seed
  const result = value.slice(0, length)
  return result.endsWith(' ') ? `${result.slice(0, -1)}.` : result
}

const buildSquad = (
  pool: PoolSummary,
  specs: TaskSpec[],
  messages: Message[],
): SquadFixture => ({
  pool,
  queue: {
    sessionId: SESSION,
    poolId: pool.poolId,
    revision: pool.revision,
    tasks: specs.map((spec) => ({
      key: spec.key, title: spec.title, role: spec.role ?? 'execute', brief: spec.brief.slice(0, 240),
      state: spec.state, question: spec.question, waiting: spec.state === 'queued' ? spec.dependsOn ?? [] : [],
      model: spec.model ?? MODEL, machine: spec.machine, machineId: spec.machineId, sessionId: spec.sessionId,
      worker: spec.worker, accepted: spec.accepted, escalated: spec.escalated, outcome: spec.outcome, summary: spec.summary?.slice(0, 240),
      dependsOn: spec.dependsOn ?? [], verifies: spec.verifies, followUp: spec.followUp,
      intervals: spec.intervals ?? [], spent: spec.spent,
    })),
  },
  details: Object.fromEntries(specs.map((spec) => [spec.key, {
    sessionId: SESSION, poolId: pool.poolId, revision: pool.revision, key: spec.key, title: spec.title,
    brief: spec.brief, acceptance: spec.acceptance, role: spec.role ?? 'execute', state: spec.state,
    worker: spec.worker, dependsOn: spec.dependsOn ?? [], resources: spec.resources ?? [],
    verifies: spec.verifies, followUp: spec.followUp, phases: spec.phases, phaseIndex: spec.phaseIndex,
    question: spec.question, answer: spec.answer, summary: spec.summary, evidence: spec.evidence,
    outcome: spec.outcome, findings: spec.findings, accepted: spec.accepted,
    intervals: spec.intervals ?? [], spent: spec.spent, history: spec.history, artifacts: spec.artifacts,
  }])),
  messages,
})

const t3AuditBase = T0
const auditTopics = [
  ['audit-cache', 'Cache and stale state', 'cache invalidation', 0, 12, 'pass', 'Stale cache clears after a workspace switch.'],
  ['audit-editor', 'Editor input handling', 'editor input', 1, 13, 'pass', 'Editor input keeps selection across tabs.'],
  ['audit-files', 'File tree actions', 'file tree', 2, 11, 'pass', 'File tree audit notes one unclear rename affordance.'],
  ['audit-search', 'Search result ranking', 'search ranking', 3, 14, 'pass', 'Search ranking is stable for repeated queries.'],
  ['audit-terminal', 'Terminal resize behavior', 'terminal resize', 4, 12, 'pass', 'Terminal resizes without losing the cursor row.'],
  ['audit-settings', 'Settings persistence', 'settings persistence', 5, 15, 'pass', 'Settings survive a reload in the synthetic profile.'],
  ['audit-mobile', 'Narrow layout controls', 'narrow layout', 11, 21, 'pass', 'Narrow toolbar audit notes one hidden secondary action.'],
  ['audit-diff', 'Diff view scrolling', 'diff scrolling', 12, 22, 'pass', 'Diff scrolling keeps the sticky header aligned.'],
  ['audit-git', 'Git panel refresh', 'git refresh', 12, 23, 'pass', 'Git panel refreshes after a synthetic commit.'],
  ['audit-session', 'Session switching', 'session switch', 13, 24, 'pass', 'Session switching restores the previous draft.'],
  ['audit-theme', 'Theme token contrast', 'theme contrast', 14, 25, 'pass', 'Light and dark tokens meet the fixture contrast check.'],
  ['audit-shortcuts', 'Keyboard shortcuts', 'shortcut routing', 15, 26, 'pass', 'Shortcut routing does not fire inside text fields.'],
  ['audit-updates', 'Update notice states', 'update notice', 21, 31, 'pass', 'Update notice states match the fixture copy.'],
  ['audit-auth', 'Sign-in error copy', 'sign-in errors', 22, 32, 'pass', 'Sign-in errors stay readable without a stack trace.'],
  ['audit-network', 'Offline banner', 'offline banner', 23, 33, 'pass', 'Offline banner audit notes overlap with the narrow status row.'],
  ['audit-a11y', 'Focus order', 'focus order', 24, 34, 'pass', 'Focus order follows the visible reading order.'],
] as const

const auditSpecs: TaskSpec[] = auditTopics.map(([key, title, focus, start, finish, outcome, summary]) => {
  const entry = interval(t3AuditBase, 1, start, finish, {
    worker: 'fresh', sessionId: `ses_t3_${key}`, machine: 'mac-run', machineId: 'node_mac_run',
    spent: spent(0.04, 12_000 + start * 120),
  })
  const report: Report = {
    summary,
    evidence: [`Synthetic ${focus} checklist completed`, `Notes attached for ${key}`],
    outcome,
  }
  return {
    key, title, role: 'audit', brief: `Audit T3 ${focus} in the synthetic workspace. Record concrete evidence and avoid private paths.`,
    acceptance: `Return a pass, partial, or fail outcome with evidence for ${focus}.`,
    state: 'done', worker: 'fresh', dependsOn: [], resources: [],
    summary, evidence: report.evidence, outcome, accepted: true,
    machine: 'mac-run', machineId: 'node_mac_run', sessionId: `ses_t3_${key}`,
    intervals: [entry], spent: entry.spent,
    history: [history(entry, report)],
  }
})

const auditSynthesisEntry = interval(t3AuditBase, 1, 34, 41, {
  worker: 'fresh', sessionId: 'ses_t3_audit_synthesis', machine: 'mac-run', machineId: 'node_mac_run',
  spent: spent(0.09, 28_000),
})
const auditSynthesis: TaskSpec = {
  key: 'synthesis', title: 'Synthesize audit findings', role: 'integrate',
  brief: 'Merge the 16 independent audit notes into one prioritized list of confirmed findings and open questions.',
  acceptance: 'Every audit note is accounted for and each finding links back to its source key.',
  state: 'done', worker: 'fresh', dependsOn: auditTopics.map(([key]) => key), resources: [],
  summary: 'Merged 16 audit notes into 3 confirmed gaps and a short watch list.',
  evidence: ['16/16 audit notes accounted for', '3 confirmed gaps recorded', 'Watch list includes narrow layout overlap'],
  outcome: 'pass', accepted: true,
  machine: 'mac-run', machineId: 'node_mac_run', sessionId: 'ses_t3_audit_synthesis',
  intervals: [auditSynthesisEntry], spent: auditSynthesisEntry.spent,
  history: [history(auditSynthesisEntry, {
    summary: 'Merged 16 audit notes into 3 confirmed gaps and a short watch list.',
    evidence: ['16/16 audit notes accounted for', '3 confirmed gaps recorded'],
    outcome: 'pass',
  })],
}

const t3Audit = buildSquad(
  {
    poolId: 'pool_t3_audit_01', revision: 42, goal: 'Audit T3 workspace for correctness and UX gaps',
    title: 'T3 workspace audit', outcome: 'pass', accepted: 17,
    summary: 'Merged 16 audit notes into 3 confirmed gaps and a short watch list.',
    state: 'done', total: 17, done: 17, running: 0, blocked: 0,
  },
  [...auditSpecs, auditSynthesis],
  [{
    id: 1, at: at(t3AuditBase, 35), from: 'synthesis', to: { group: 'audit' },
    text: 'All 16 audit notes are in. Synthesis is merging the findings now.',
    recipients: auditTopics.map(([key]) => key),
  }],
)

const t3OptBase = Date.now() - 45 * minute
const t3OptSpecs: TaskSpec[] = [
  {
    key: 'profile-baseline', title: 'Profile current T3 chat switch', role: 'execute',
    brief: 'Measure the current chat switch path and capture a baseline profile before changing renderer code.',
    acceptance: 'Baseline numbers and a short profile summary are attached.',
    state: 'done', worker: 'fresh', dependsOn: [], resources: ['mac-run'],
    summary: 'Baseline recorded: 18.4 MB transfer, chat switch dominated by renderer work.',
    evidence: ['Synthetic profile trace saved', 'Baseline transfer size 18.4 MB'],
    outcome: 'pass', accepted: true, machine: 'mac-run', machineId: 'node_mac_run', sessionId: 'ses_t3_opt_01',
    intervals: [interval(t3OptBase, 1, 0, 6, { worker: 'fresh', sessionId: 'ses_t3_opt_01', machine: 'mac-run', machineId: 'node_mac_run', spent: spent(0.03, 15_000) })],
    spent: spent(0.03, 15_000),
  },
  {
    key: 'split-bundle', title: 'Split renderer bundle', role: 'execute',
    brief: 'Split the renderer bundle so the initial chat view does not load editor and settings code.',
    acceptance: 'Initial bundle contains only the chat shell and shared tokens.',
    state: 'done', worker: 'impl-worker', dependsOn: ['profile-baseline'], resources: [],
    summary: 'Renderer bundle split into chat shell, editor, and settings chunks.',
    evidence: ['Chunk manifest checked', 'Editor chunk deferred until requested'],
    outcome: 'pass', accepted: true, machine: 'build-node', machineId: 'node_build', sessionId: 'ses_t3_opt_02',
    intervals: [interval(t3OptBase, 1, 0, 14, { worker: 'impl-worker', sessionId: 'ses_t3_opt_02', machine: 'build-node', machineId: 'node_build', spent: spent(0.05, 26_000) })],
    spent: spent(0.05, 26_000),
  },
  {
    key: 'lazy-editor', title: 'Load editor on demand', role: 'execute',
    brief: 'Load the editor module only when a file opens, keeping the chat view independent of it.',
    acceptance: 'Chat opens without requesting the editor chunk.',
    state: 'done', worker: 'impl-worker', dependsOn: [], resources: [],
    summary: 'Editor module now loads on first file open.',
    evidence: ['Network log shows no editor chunk on chat open'],
    outcome: 'pass', accepted: true, machine: 'build-node', machineId: 'node_build', sessionId: 'ses_t3_opt_03',
    intervals: [interval(t3OptBase, 1, 1, 12, { worker: 'impl-worker', sessionId: 'ses_t3_opt_03', machine: 'build-node', machineId: 'node_build', spent: spent(0.04, 21_000) })],
    spent: spent(0.04, 21_000),
  },
  {
    key: 'cache-assets', title: 'Cache static assets', role: 'execute',
    brief: 'Give fingerprinted static assets a long cache lifetime without hiding version changes.',
    acceptance: 'Reload reuses fingerprinted assets and picks up a new build.',
    state: 'done', worker: 'impl-worker', dependsOn: [], resources: [],
    summary: 'Fingerprinted assets cached with immutable headers.',
    evidence: ['Reload reused assets', 'New build invalidated the entry point'],
    outcome: 'pass', accepted: true, machine: 'build-node', machineId: 'node_build', sessionId: 'ses_t3_opt_04',
    intervals: [interval(t3OptBase, 1, 2, 10, { worker: 'impl-worker', sessionId: 'ses_t3_opt_04', machine: 'build-node', machineId: 'node_build', spent: spent(0.03, 18_000) })],
    spent: spent(0.03, 18_000),
  },
  {
    key: 'trim-polyfills', title: 'Remove unused polyfills', role: 'execute',
    brief: 'Remove polyfills that the supported Electron and browser baselines already provide.',
    acceptance: 'Supported baselines still pass the synthetic smoke checks.',
    state: 'done', worker: 'impl-worker', dependsOn: [], resources: [],
    summary: 'Removed 4 unused polyfills from the chat entry.',
    evidence: ['Smoke checks passed on supported baselines'],
    outcome: 'pass', accepted: true, machine: 'build-node', machineId: 'node_build', sessionId: 'ses_t3_opt_05',
    intervals: [interval(t3OptBase, 1, 8, 18, { worker: 'impl-worker', sessionId: 'ses_t3_opt_05', machine: 'build-node', machineId: 'node_build', spent: spent(0.04, 20_000) })],
    spent: spent(0.04, 20_000),
  },
  {
    key: 'compress-wasm', title: 'Compress WASM payload', role: 'execute',
    brief: 'Compress the syntax highlighting WASM payload and verify it still loads from cache.',
    acceptance: 'Compressed payload is smaller and loads without a network stall.',
    state: 'done', worker: 'impl-worker', dependsOn: [], resources: [],
    summary: 'WASM payload compressed and loaded from cache after a retry.',
    evidence: ['Compressed payload loads', 'Retry passed after fixing the size budget'],
    outcome: 'pass', accepted: true, machine: 'build-node', machineId: 'node_build', sessionId: 'ses_t3_opt_06b',
    intervals: [
      interval(t3OptBase, 1, 12, 16, { worker: 'impl-worker', sessionId: 'ses_t3_opt_06a', machine: 'build-node', machineId: 'node_build', reason: 'WASM build exceeded the size budget', outcome: 'fail', spent: spent(0.03, 16_000) }),
      interval(t3OptBase, 2, 16, 22, { worker: 'impl-worker', sessionId: 'ses_t3_opt_06b', machine: 'build-node', machineId: 'node_build', spent: spent(0.05, 24_000), outcome: 'pass' }),
    ],
    spent: spent(0.08, 40_000),
    history: [
      history(interval(t3OptBase, 1, 12, 16, { worker: 'impl-worker', sessionId: 'ses_t3_opt_06a', machine: 'build-node', machineId: 'node_build', reason: 'WASM build exceeded the size budget', outcome: 'fail', spent: spent(0.03, 16_000) }), {
        summary: 'Compressed payload exceeded the size budget.', evidence: ['Build failed the size check'], outcome: 'fail',
      }),
      history(interval(t3OptBase, 2, 16, 22, { worker: 'impl-worker', sessionId: 'ses_t3_opt_06b', machine: 'build-node', machineId: 'node_build', spent: spent(0.05, 24_000), outcome: 'pass' }), {
        summary: 'WASM payload compressed and loaded from cache.', evidence: ['Compressed payload loads'], outcome: 'pass',
      }),
    ],
  },
  {
    key: 'measure-bytes', title: 'Measure transfer bytes', role: 'verify',
    brief: 'Measure the transfer size of the optimized T3 build against the baseline on the shared mac-run machine.',
    acceptance: 'Before and after byte counts are recorded with the same build flags.',
    state: 'done', worker: 'fresh', dependsOn: ['split-bundle', 'lazy-editor', 'cache-assets', 'trim-polyfills', 'compress-wasm'], resources: ['mac-run'],
    phases: [
      { name: 'prepare', brief: 'Build baseline and optimized artifacts with identical flags.', resources: [] },
      { name: 'measure', brief: 'Measure transfer bytes for both artifacts on mac-run.', resources: ['mac-run'] },
    ],
    phaseIndex: 1,
    summary: '82.57% fewer bytes transferred (18.4 MB → 3.21 MB) on the synthetic measurement fixture.',
    evidence: ['Baseline 18.4 MB', 'Optimized 3.21 MB', 'Reduction 82.57%'],
    outcome: 'pass', accepted: true, machine: 'mac-run', machineId: 'node_mac_run', sessionId: 'ses_t3_opt_07',
    artifacts: [{
      id: '00000000-0000-4000-8000-000000000001', kind: 'measurement', label: 'Transfer size measurement', name: 'bytes.json',
      mime: 'text/plain', size: 842,
    }],
    intervals: [interval(t3OptBase, 1, 14, 20, { worker: 'fresh', sessionId: 'ses_t3_opt_07', machine: 'mac-run', machineId: 'node_mac_run', phase: 'measure', spent: spent(0.04, 19_000), outcome: 'pass' })],
    spent: spent(0.04, 19_000),
    history: [history(interval(t3OptBase, 1, 14, 20, { worker: 'fresh', sessionId: 'ses_t3_opt_07', machine: 'mac-run', machineId: 'node_mac_run', phase: 'measure', spent: spent(0.04, 19_000), outcome: 'pass' }), {
      summary: '82.57% fewer bytes transferred (18.4 MB → 3.21 MB).',
      evidence: ['Baseline 18.4 MB', 'Optimized 3.21 MB', 'Reduction 82.57%'],
      outcome: 'pass',
      artifacts: [{
        id: '00000000-0000-4000-8000-000000000001', kind: 'measurement', label: 'Transfer size measurement', name: 'bytes.json',
        mime: 'text/plain', size: 842,
      }],
    })],
  },
  {
    key: 'measure-chat-switch', title: 'Measure chat switch time', role: 'verify',
    brief: 'Measure chat switch latency on mac-run. The first attempt was stopped for an Electron test run; start a new session for the clean measurement.',
    acceptance: 'A clean session records chat switch timing and states clearly whether visible speedup is proven.',
    state: 'done', worker: 'fresh', dependsOn: ['measure-bytes'], resources: ['mac-run'],
    summary: 'First attempt stopped for Electron test run; new session recorded 82.57% fewer bytes, but no proven visible speedup.',
    evidence: ['Attempt 1 stopped for Electron test run', 'Attempt 2 used a new session', '82.57% fewer bytes; visible speedup not proven'],
    outcome: 'partial', accepted: false, machine: 'mac-run', machineId: 'node_mac_run', sessionId: 'ses_t3_chat_new',
    findings: [{
      id: 'F-speed-visible', title: 'Visible chat switch speedup is not proven',
      detail: 'Transfer bytes fell by 82.57%, but the synthetic chat switch timing stays inside noise on the test machine.',
    }],
    intervals: [
      interval(t3OptBase, 1, 20, 24, { worker: 'fresh', sessionId: 'ses_t3_chat_old', machine: 'mac-run', machineId: 'node_mac_run', reason: 'Stopped for Electron test run', outcome: 'blocked', spent: spent(0.02, 8_000) }),
      interval(t3OptBase, 2, 30, 38, { worker: 'fresh', sessionId: 'ses_t3_chat_new', machine: 'mac-run', machineId: 'node_mac_run', spent: spent(0.06, 31_000), outcome: 'partial' }),
    ],
    spent: spent(0.08, 39_000),
    history: [
      history(interval(t3OptBase, 1, 20, 24, { worker: 'fresh', sessionId: 'ses_t3_chat_old', machine: 'mac-run', machineId: 'node_mac_run', reason: 'Stopped for Electron test run', outcome: 'blocked', spent: spent(0.02, 8_000) }), undefined, [{
        summary: 'Collected the first browser sample.',
        evidence: ['Browser baseline: 94 ms'],
        artifacts: [{ id: '00000000-0000-4000-8000-000000000006', kind: 'measurement', label: 'Browser trace', name: 'browser.txt', mime: 'text/plain', size: 13 }],
      }]),
      history(interval(t3OptBase, 2, 30, 38, { worker: 'fresh', sessionId: 'ses_t3_chat_new', machine: 'mac-run', machineId: 'node_mac_run', spent: spent(0.06, 31_000), outcome: 'partial' }), {
        summary: 'First attempt stopped for Electron test run; new session recorded 82.57% fewer bytes, but no proven visible speedup.',
        evidence: ['Attempt 1 stopped for Electron test run', 'Attempt 2 used a new session', '82.57% fewer bytes; visible speedup not proven'],
        outcome: 'partial',
      }, [{
        summary: 'Measured the clean session.',
        evidence: ['Second sample: 93 ms'],
        artifacts: [{ id: '00000000-0000-4000-8000-000000000007', kind: 'measurement', label: 'Clean session trace', name: 'clean.txt', mime: 'text/plain', size: 19 }],
      }]),
    ],
  },
  {
    key: 'electron-measure', title: 'Re-run measurement in Electron', role: 'verify',
    brief: 'Run the same chat switch measurement inside the Electron shell on the Windows lab machine.',
    acceptance: 'Electron timing is recorded with the same synthetic fixture as the browser run.',
    state: 'done', worker: 'fresh', dependsOn: ['measure-bytes'], resources: ['windows-lab'],
    phases: [
      { name: 'prepare', brief: 'Prepare the Electron measurement harness.', resources: [] },
      { name: 'measure', brief: 'Run the chat switch measurement inside Electron.', resources: ['windows-lab'] },
    ],
    phaseIndex: 1,
    summary: 'Electron measurement completed; chat switch stays within noise.',
    evidence: ['Electron harness ran on windows-lab', 'Timing within noise'],
    outcome: 'pass', accepted: true, machine: 'windows-lab', machineId: 'node_windows_lab', sessionId: 'ses_t3_opt_09',
    intervals: [interval(t3OptBase, 1, 24, 30, { worker: 'fresh', sessionId: 'ses_t3_opt_09', machine: 'windows-lab', machineId: 'node_windows_lab', phase: 'measure', spent: spent(0.04, 17_000), outcome: 'pass' })],
    spent: spent(0.04, 17_000),
  },
  {
    key: 'windows-leak-audit', title: 'Inspect Windows renderer leak', role: 'verify',
    brief: 'Soak the synthetic T3 workspace on the Windows lab machine and check renderer memory growth.',
    acceptance: 'Memory growth is measured over a synthetic soak and any leak becomes a linked finding.',
    state: 'done', worker: 'fresh', dependsOn: ['compress-wasm'], resources: ['windows-lab'],
    summary: 'Renderer memory grows slowly on the Windows synthetic soak.',
    evidence: ['Soak run added 180 MB over 30 synthetic cycles', 'Leak reproduced twice'],
    outcome: 'partial', accepted: false, machine: 'windows-lab', machineId: 'node_windows_lab', sessionId: 'ses_t3_opt_10',
    findings: [{
      id: 'F-windows-leak', title: 'Renderer memory keeps growing on Windows',
      detail: 'The synthetic Windows soak shows renderer memory growing by about 6 MB per cycle without returning to baseline.',
    }],
    intervals: [interval(t3OptBase, 1, 18, 27, { worker: 'fresh', sessionId: 'ses_t3_opt_10', machine: 'windows-lab', machineId: 'node_windows_lab', spent: spent(0.05, 22_000), outcome: 'partial' })],
    spent: spent(0.05, 22_000),
    history: [history(interval(t3OptBase, 1, 18, 27, { worker: 'fresh', sessionId: 'ses_t3_opt_10', machine: 'windows-lab', machineId: 'node_windows_lab', spent: spent(0.05, 22_000), outcome: 'partial' }), {
      summary: 'Renderer memory grows slowly on the Windows synthetic soak.',
      evidence: ['Soak run added 180 MB over 30 synthetic cycles'],
      outcome: 'partial',
      findings: [{
        id: 'F-windows-leak', title: 'Renderer memory keeps growing on Windows',
        detail: 'The synthetic Windows soak shows renderer memory growing by about 6 MB per cycle without returning to baseline.',
      }],
    })],
  },
  {
    key: 'verify-bundle', title: 'Verify bundle output', role: 'verify',
    brief: 'Verify the optimized bundle loads all synthetic chat fixtures without missing chunks.',
    acceptance: 'No missing chunk errors and all fixture routes open.',
    state: 'done', worker: 'fresh', dependsOn: ['split-bundle', 'lazy-editor'], resources: [],
    summary: 'Optimized bundle opened every synthetic chat fixture without missing chunks.',
    evidence: ['All synthetic fixture routes opened', 'No missing chunk errors'],
    outcome: 'pass', accepted: true, machine: 'build-node', machineId: 'node_build', sessionId: 'ses_t3_opt_11',
    intervals: [interval(t3OptBase, 1, 22, 29, { worker: 'fresh', sessionId: 'ses_t3_opt_11', machine: 'build-node', machineId: 'node_build', spent: spent(0.04, 16_000), outcome: 'pass' })],
    spent: spent(0.04, 16_000),
  },
  {
    key: 'verify-chat', title: 'Verify chat switch behavior', role: 'verify',
    brief: 'Verify chat switching still keeps drafts and scroll position while the optimized bundle is active.',
    acceptance: 'Draft and scroll position survive three synthetic switches.',
    state: 'running', worker: 'fresh', dependsOn: ['measure-chat-switch'], resources: ['mac-run'],
    machine: 'mac-run', machineId: 'node_mac_run', sessionId: 'ses_t3_verify_chat',
    intervals: [interval(t3OptBase, 1, 38, null, { worker: 'fresh', sessionId: 'ses_t3_verify_chat', machine: 'mac-run', machineId: 'node_mac_run', spent: spent(0.01, 4_200, true) })],
    spent: spent(0.01, 4_200, true),
  },
  {
    key: 'windows-leak-followup', title: 'Windows leak follow-up', role: 'execute',
    brief: 'Follow up the Windows renderer leak finding and scope a fix before changing the renderer.',
    acceptance: 'The leak fix is scoped or explicitly deferred with evidence.',
    state: 'running', worker: 'impl-worker', dependsOn: [], resources: ['windows-lab'],
    followUp: { squadId: 'pool_t3_optimizations_01', key: 'windows-leak-audit', attempt: 1, findingId: 'F-windows-leak' },
    machine: 'windows-lab', machineId: 'node_windows_lab', sessionId: 'ses_t3_leak_followup',
    intervals: [interval(t3OptBase, 1, 39, null, { worker: 'impl-worker', sessionId: 'ses_t3_leak_followup', machine: 'windows-lab', machineId: 'node_windows_lab', spent: spent(0.01, 3_000, true) })],
    spent: spent(0.01, 3_000, true),
  },
  {
    key: 'regression-sweep', title: 'Regression sweep', role: 'execute',
    brief: 'Run the final synthetic regression sweep once chat verification and the Windows leak decision are settled.',
    acceptance: 'All synthetic checks pass or have a linked finding.',
    state: 'queued', worker: 'impl-worker', dependsOn: ['verify-chat', 'windows-leak-followup'], resources: ['mac-run'],
    phases: [
      { name: 'prepare', brief: 'Prepare the regression fixture list.', resources: [] },
      { name: 'measure', brief: 'Run the synthetic regression sweep on mac-run.', resources: ['mac-run'] },
    ],
    phaseIndex: 0,
    intervals: [],
  },
]

const t3Optimizations = buildSquad(
  {
    poolId: 'pool_t3_optimizations_01', revision: 57, goal: 'Cut T3 transfer size and render cost without slowing visible use',
    title: 'T3 optimization pass', outcome: 'partial', accepted: 9,
    summary: 'First attempt stopped for Electron test run; new session recorded 82.57% fewer bytes, but no proven visible speedup.',
    state: 'running', total: 14, done: 11, running: 2, blocked: 0,
  },
  t3OptSpecs,
  [{
    id: 1, at: at(t3OptBase, 21), from: 'measure-chat-switch', to: { agent: 'owner' },
    text: 'First chat switch measurement was stopped for the Electron test run. A new session will measure again on mac-run.',
    recipients: ['owner'],
  }, {
    id: 2, at: at(t3OptBase, 38), from: 'measure-chat-switch', to: { group: 't3-optimizations' },
    text: 'New session measured 82.57% fewer bytes, but there is no proven visible speedup yet.',
    recipients: ['verify-chat', 'verify-bundle', 'windows-leak-audit'],
  }],
)

const pagesBase = T0 + 360 * minute
const pinToPillBrief = exactBrief(
  2781,
  'Document the PIN entry to status pill handoff so a person can see when the PIN is pending, accepted, or rejected without opening a second dialog. Check the visible copy, focus target, keyboard path, narrow layout, and the synthetic acceptance evidence. ',
)
const pagesSpecs: TaskSpec[] = [
  {
    key: 'pages-audit', title: 'Audit finished Pages work', role: 'verify',
    brief: 'Audit the Pages implementation that was already marked finished. Confirm visible behavior and record defects with evidence.',
    acceptance: 'Every defect has a finding id, a visible symptom, and an evidence note.',
    state: 'done', worker: 'fresh', dependsOn: [], resources: [],
    summary: '3 defects found after the implementation tasks were already marked finished.',
    evidence: ['Audit checklist completed', '3 findings recorded', 'PIN focus, pill contrast, and narrow overflow reproduced'],
    outcome: 'fail', accepted: false, machine: 'review-node', machineId: 'node_review', sessionId: 'ses_pages_audit',
    findings: [
      { id: 'F-PIN-1', title: 'PIN focus returns to the wrong control', detail: 'After the PIN is accepted, focus stays on the hidden prompt instead of moving to the status pill.' },
      { id: 'F-PILL-2', title: 'Pill contrast fails on the warning state', detail: 'The warning pill text falls below readable contrast on the light surface.' },
      { id: 'F-LAYOUT-3', title: 'Narrow layout overflows the pill row', detail: 'At 320px the pill row pushes the status text off screen.' },
    ],
    artifacts: [
      { id: '00000000-0000-4000-8000-000000000002', kind: 'before', label: 'PIN prompt before', name: 'before-pin.png', mime: 'image/png', size: 48_120, pair: 'pin' },
      { id: '00000000-0000-4000-8000-000000000003', kind: 'after', label: 'Status pill after', name: 'after-pill.png', mime: 'image/png', size: 44_310, pair: 'pin' },
      { id: '00000000-0000-4000-8000-000000000004', kind: 'test', label: 'Audit notes', name: 'audit.txt', mime: 'text/plain', size: 1_204 },
    ],
    intervals: [interval(pagesBase, 1, 0, 10, { worker: 'fresh', sessionId: 'ses_pages_audit', machine: 'review-node', machineId: 'node_review', spent: spent(0.05, 23_000), outcome: 'fail' })],
    spent: spent(0.05, 23_000),
    history: [history(interval(pagesBase, 1, 0, 10, { worker: 'fresh', sessionId: 'ses_pages_audit', machine: 'review-node', machineId: 'node_review', spent: spent(0.05, 23_000), outcome: 'fail' }), {
      summary: '3 defects found after the implementation tasks were already marked finished.',
      evidence: ['Audit checklist completed', '3 findings recorded'],
      outcome: 'fail',
      findings: [
        { id: 'F-PIN-1', title: 'PIN focus returns to the wrong control', detail: 'After the PIN is accepted, focus stays on the hidden prompt instead of moving to the status pill.' },
        { id: 'F-PILL-2', title: 'Pill contrast fails on the warning state', detail: 'The warning pill text falls below readable contrast on the light surface.' },
        { id: 'F-LAYOUT-3', title: 'Narrow layout overflows the pill row', detail: 'At 320px the pill row pushes the status text off screen.' },
      ],
      artifacts: [
        { id: '00000000-0000-4000-8000-000000000002', kind: 'before', label: 'PIN prompt before', name: 'before-pin.png', mime: 'image/png', size: 48_120, pair: 'pin' },
        { id: '00000000-0000-4000-8000-000000000003', kind: 'after', label: 'Status pill after', name: 'after-pill.png', mime: 'image/png', size: 44_310, pair: 'pin' },
        { id: '00000000-0000-4000-8000-000000000004', kind: 'test', label: 'Audit notes', name: 'audit.txt', mime: 'text/plain', size: 1_204 },
      ],
    })],
  },
  {
    key: 'pages-pin-flow', title: 'PIN prompt to status pill flow', role: 'execute',
    brief: pinToPillBrief,
    acceptance: 'PIN entry hands off to one status pill with no duplicate dialog and a visible focus target.',
    state: 'done', worker: 'impl-worker', dependsOn: [], resources: [],
    summary: 'PIN entry now hands off directly to the status pill.',
    evidence: ['PIN pending state shown in the pill', 'Focus moves to the pill after acceptance'],
    outcome: 'pass', accepted: true, machine: 'mac-run', machineId: 'node_mac_run', sessionId: 'ses_pages_pin',
    intervals: [interval(pagesBase, 1, 0, 12, { worker: 'impl-worker', sessionId: 'ses_pages_pin', machine: 'mac-run', machineId: 'node_mac_run', spent: spent(0.06, 27_000), outcome: 'pass' })],
    spent: spent(0.06, 27_000),
  },
  {
    key: 'pages-pill-status', title: 'Status pill states', role: 'execute',
    brief: 'Implement pending, success, warning, and error states for the Pages status pill.',
    acceptance: 'Each pill state has readable copy and a stable icon.',
    state: 'done', worker: 'impl-worker', dependsOn: ['pages-pin-flow'], resources: [],
    summary: 'Status pill states implemented for pending, success, warning, and error.',
    evidence: ['Four pill states rendered in the synthetic fixture'],
    outcome: 'pass', accepted: true, machine: 'mac-run', machineId: 'node_mac_run', sessionId: 'ses_pages_pill',
    intervals: [interval(pagesBase, 1, 1, 13, { worker: 'impl-worker', sessionId: 'ses_pages_pill', machine: 'mac-run', machineId: 'node_mac_run', spent: spent(0.05, 24_000), outcome: 'pass' })],
    spent: spent(0.05, 24_000),
  },
  {
    key: 'pages-pill-copy', title: 'Status pill copy and icons', role: 'execute',
    brief: 'Align pill copy and icons with the Pages wording in the synthetic fixture.',
    acceptance: 'Copy stays short at narrow widths and matches the fixture terms.',
    state: 'done', worker: 'impl-worker', dependsOn: ['pages-pill-status'], resources: [],
    summary: 'Pill copy shortened and icons aligned.',
    evidence: ['All four pill labels fit the synthetic narrow row'],
    outcome: 'pass', accepted: true, machine: 'mac-run', machineId: 'node_mac_run', sessionId: 'ses_pages_pill_copy',
    intervals: [interval(pagesBase, 1, 1, 14, { worker: 'impl-worker', sessionId: 'ses_pages_pill_copy', machine: 'mac-run', machineId: 'node_mac_run', spent: spent(0.04, 19_000), outcome: 'pass' })],
    spent: spent(0.04, 19_000),
  },
  {
    key: 'pages-layout-wide', title: 'Wide layout spacing', role: 'execute',
    brief: 'Tune wide layout spacing around the pill row and the PIN prompt.',
    acceptance: 'Wide layout keeps the pill row aligned with the page header.',
    state: 'done', worker: 'impl-worker', dependsOn: ['pages-pin-flow'], resources: [],
    summary: 'Wide layout spacing aligned with the page header.',
    evidence: ['Wide fixture screenshot checked'],
    outcome: 'pass', accepted: true, machine: 'mac-run', machineId: 'node_mac_run', sessionId: 'ses_pages_wide',
    intervals: [interval(pagesBase, 1, 10, 18, { worker: 'impl-worker', sessionId: 'ses_pages_wide', machine: 'mac-run', machineId: 'node_mac_run', spent: spent(0.03, 15_000), outcome: 'pass' })],
    spent: spent(0.03, 15_000),
  },
  {
    key: 'pages-layout-narrow', title: 'Narrow layout spacing', role: 'execute',
    brief: 'Tune narrow layout spacing around the pill row and the PIN prompt.',
    acceptance: 'Narrow layout keeps the pill row inside the viewport.',
    state: 'done', worker: 'impl-worker', dependsOn: ['pages-pin-flow'], resources: [],
    summary: 'Narrow layout spacing adjusted for the pill row.',
    evidence: ['Narrow fixture checked at 320px and 390px'],
    outcome: 'pass', accepted: true, machine: 'mac-run', machineId: 'node_mac_run', sessionId: 'ses_pages_narrow',
    intervals: [interval(pagesBase, 1, 12, 20, { worker: 'impl-worker', sessionId: 'ses_pages_narrow', machine: 'mac-run', machineId: 'node_mac_run', spent: spent(0.03, 16_000), outcome: 'pass' })],
    spent: spent(0.03, 16_000),
  },
  {
    key: 'pages-keyboard', title: 'Keyboard and focus order', role: 'execute',
    brief: 'Check keyboard navigation and focus order for the PIN prompt and status pill.',
    acceptance: 'Tab order follows the visible sequence and Escape returns focus predictably.',
    state: 'done', worker: 'impl-worker', dependsOn: ['pages-pin-flow'], resources: [],
    summary: 'Keyboard path through PIN and pill verified.',
    evidence: ['Tab order follows visible controls', 'Escape returns to the trigger'],
    outcome: 'pass', accepted: true, machine: 'mac-run', machineId: 'node_mac_run', sessionId: 'ses_pages_keyboard',
    intervals: [interval(pagesBase, 1, 13, 21, { worker: 'impl-worker', sessionId: 'ses_pages_keyboard', machine: 'mac-run', machineId: 'node_mac_run', spent: spent(0.04, 18_000), outcome: 'pass' })],
    spent: spent(0.04, 18_000),
  },
  {
    key: 'pages-rework-pill', title: 'Fix pill contrast and focus ring', role: 'execute',
    brief: 'Rework the pill warning contrast and focus ring from finding F-PILL-2, then return it to verification.',
    acceptance: 'Warning pill contrast passes and the focus ring stays visible in light and dark themes.',
    state: 'running', worker: 'impl-worker', dependsOn: ['pages-audit'], resources: ['mac-run'],
    verifies: 'pages-pill-status', machine: 'mac-run', machineId: 'node_mac_run', sessionId: 'ses_pages_rework',
    intervals: [interval(pagesBase, 1, 35, null, { worker: 'impl-worker', sessionId: 'ses_pages_rework', machine: 'mac-run', machineId: 'node_mac_run', spent: spent(0.01, 5_600, true) })],
    spent: spent(0.01, 5_600, true),
  },
  {
    key: 'pages-review', title: 'Independent Pages review', role: 'verify',
    brief: 'Review the Pages refresh separately from the acceptance run and decide whether the 3 audit defects block release.',
    acceptance: 'Review states pass or fail with evidence linked to the audit findings.',
    state: 'blocked', escalated: true, worker: 'fresh', dependsOn: ['pages-audit'], resources: [],
    question: 'Should the separate review block release until all 3 audit defects are fixed?',
    summary: 'Waiting on the owner to confirm whether the separate review blocks release.',
    evidence: ['Review checklist prepared', 'Acceptance run result linked separately'],
    outcome: 'blocked', accepted: false, machine: 'review-node', machineId: 'node_review', sessionId: 'ses_pages_review',
    intervals: [interval(pagesBase, 1, 21, 34, { worker: 'fresh', sessionId: 'ses_pages_review', machine: 'review-node', machineId: 'node_review', reason: 'Waiting for owner answer', outcome: 'blocked', spent: spent(0.03, 14_000) })],
    spent: spent(0.03, 14_000),
    history: [history(interval(pagesBase, 1, 21, 34, { worker: 'fresh', sessionId: 'ses_pages_review', machine: 'review-node', machineId: 'node_review', reason: 'Waiting for owner answer', outcome: 'blocked', spent: spent(0.03, 14_000) }), {
      summary: 'Separate review needs a release decision for the 3 audit defects.',
      evidence: ['Review checklist prepared'],
      outcome: 'blocked',
    })],
  },
  {
    key: 'pages-acceptance-link', title: 'Acceptance run handoff', role: 'integrate',
    brief: 'Hand the fixed Pages flow to the linked acceptance run once rework and the separate review are settled.',
    acceptance: 'Acceptance run is linked back to the Pages audit finding.',
    state: 'queued', worker: 'fresh', dependsOn: ['pages-rework-pill', 'pages-review'], resources: ['mac-run'],
    followUp: { squadId: 'pool_pages_release_01', key: 'pages-audit', attempt: 1, findingId: 'F-PIN-1' },
    intervals: [],
  },
]

const pagesRelease = buildSquad(
  {
    poolId: 'pool_pages_release_01', revision: 63, goal: 'Ship the Pages layout refresh with a clear PIN-to-pill handoff',
    title: 'Pages release refresh', outcome: 'fail', accepted: 6,
    summary: '3 defects found after the implementation tasks were already marked finished.',
    state: 'running', total: 10, done: 7, running: 1, blocked: 1,
  },
  pagesSpecs,
  [{
    id: 1, at: at(pagesBase, 2), from: 'pages-pin-flow', to: { task: 'pages-pill-status' },
    text: 'PIN entry now hands off to the status pill as soon as verification succeeds. Keep the pill neutral while the PIN resolves.',
    recipients: ['pages-pill-status'],
  }, {
    id: 2, at: at(pagesBase, 4), from: 'pages-pill-status', to: { task: 'pages-pin-flow' },
    text: 'Got it. The pill shows neutral pending, then success or error without a second dialog.',
    recipients: ['pages-pin-flow'],
  }, {
    id: 3, at: at(pagesBase, 11), from: 'pages-audit', to: { group: 'pages' },
    text: 'Audit found 3 defects in the finished work: PIN focus loss, pill contrast, and narrow layout overflow.',
    recipients: ['pages-pin-flow', 'pages-pill-status', 'pages-pill-copy', 'pages-layout-wide', 'pages-layout-narrow', 'pages-keyboard'],
  }, {
    id: 4, at: at(pagesBase, 35), from: 'pages-review', to: { agent: 'owner' },
    text: 'The linked acceptance run passed 126 tests, but this separate review still needs a decision on the 3 audit defects.',
    recipients: ['owner'],
  }, {
    id: 5, at: at(pagesBase, 36), from: 'owner', to: { tasks: ['pages-layout-wide', 'pages-layout-narrow'] },
    text: 'Check both widths before sign-off.', recipients: ['layout-worker'],
  }],
)

const pagesAcceptanceBase = T0 + 480 * minute
const acceptanceSpecs: TaskSpec[] = [
  {
    key: 'acceptance-plan', title: 'Plan linked acceptance', role: 'integrate',
    brief: 'Read the Pages audit findings and plan the linked acceptance run.',
    acceptance: 'Acceptance plan lists each linked finding and check.',
    state: 'done', worker: 'fresh', dependsOn: [], resources: [],
    summary: 'Acceptance plan prepared for 6 checks.', evidence: ['Plan links F-PIN-1, F-PILL-2, and F-LAYOUT-3'],
    outcome: 'pass', accepted: true, machine: 'mac-run', machineId: 'node_mac_run', sessionId: 'ses_pages_acc_plan',
    intervals: [interval(pagesAcceptanceBase, 1, 0, 5, { worker: 'fresh', sessionId: 'ses_pages_acc_plan', machine: 'mac-run', machineId: 'node_mac_run', spent: spent(0.02, 9_000), outcome: 'pass' })],
    spent: spent(0.02, 9_000),
  },
  {
    key: 'acceptance-desktop', title: 'Acceptance: desktop flow', role: 'verify',
    brief: 'Run the desktop PIN-to-pill acceptance checks.',
    acceptance: 'Desktop acceptance checks pass.',
    state: 'done', worker: 'fresh', dependsOn: ['acceptance-plan'], resources: ['mac-run'],
    summary: 'Desktop PIN-to-pill checks passed.', evidence: ['Desktop acceptance group passed'],
    outcome: 'pass', accepted: true, machine: 'mac-run', machineId: 'node_mac_run', sessionId: 'ses_pages_acc_desktop',
    intervals: [interval(pagesAcceptanceBase, 1, 5, 12, { worker: 'fresh', sessionId: 'ses_pages_acc_desktop', machine: 'mac-run', machineId: 'node_mac_run', spent: spent(0.03, 13_000), outcome: 'pass' })],
    spent: spent(0.03, 13_000),
  },
  {
    key: 'acceptance-narrow', title: 'Acceptance: narrow flow', role: 'verify',
    brief: 'Run the narrow-width acceptance checks for the pill row.',
    acceptance: 'Narrow acceptance checks pass at 320px and 390px.',
    state: 'done', worker: 'fresh', dependsOn: ['acceptance-plan'], resources: ['mac-run'],
    summary: 'Narrow-width checks passed.', evidence: ['320px and 390px groups passed'],
    outcome: 'pass', accepted: true, machine: 'mac-run', machineId: 'node_mac_run', sessionId: 'ses_pages_acc_narrow',
    intervals: [interval(pagesAcceptanceBase, 1, 5, 13, { worker: 'fresh', sessionId: 'ses_pages_acc_narrow', machine: 'mac-run', machineId: 'node_mac_run', spent: spent(0.03, 14_000), outcome: 'pass' })],
    spent: spent(0.03, 14_000),
  },
  {
    key: 'acceptance-keyboard', title: 'Acceptance: keyboard flow', role: 'verify',
    brief: 'Run keyboard and focus acceptance checks for PIN entry and the pill.',
    acceptance: 'Keyboard acceptance checks pass.',
    state: 'done', worker: 'fresh', dependsOn: ['acceptance-plan'], resources: ['mac-run'],
    summary: 'Keyboard and focus checks passed.', evidence: ['Tab and Escape checks passed'],
    outcome: 'pass', accepted: true, machine: 'mac-run', machineId: 'node_mac_run', sessionId: 'ses_pages_acc_keyboard',
    intervals: [interval(pagesAcceptanceBase, 1, 6, 14, { worker: 'fresh', sessionId: 'ses_pages_acc_keyboard', machine: 'mac-run', machineId: 'node_mac_run', spent: spent(0.03, 15_000), outcome: 'pass' })],
    spent: spent(0.03, 15_000),
  },
  {
    key: 'acceptance-regression', title: 'Acceptance: regression checks', role: 'verify',
    brief: 'Run the regression checks linked to the Pages refresh.',
    acceptance: 'Regression acceptance checks pass.',
    state: 'done', worker: 'fresh', dependsOn: ['acceptance-plan'], resources: ['mac-run'],
    summary: 'Regression checks passed.', evidence: ['Regression group passed'],
    outcome: 'pass', accepted: true, machine: 'mac-run', machineId: 'node_mac_run', sessionId: 'ses_pages_acc_regression',
    intervals: [interval(pagesAcceptanceBase, 1, 7, 15, { worker: 'fresh', sessionId: 'ses_pages_acc_regression', machine: 'mac-run', machineId: 'node_mac_run', spent: spent(0.03, 14_000), outcome: 'pass' })],
    spent: spent(0.03, 14_000),
  },
  {
    key: 'acceptance-run', title: 'Run linked acceptance suite', role: 'integrate',
    brief: 'Run the full linked acceptance suite and record the total test count.',
    acceptance: 'Total test count is recorded and every group passed.',
    state: 'done', worker: 'fresh', dependsOn: ['acceptance-desktop', 'acceptance-narrow', 'acceptance-keyboard', 'acceptance-regression'], resources: ['mac-run'],
    followUp: { squadId: 'pool_pages_release_01', key: 'pages-audit', attempt: 1, findingId: 'F-PIN-1' },
    summary: '126 tests passed across the linked Pages acceptance suite.',
    evidence: ['126 tests passed', '0 failed', 'Separate review remains open in the Pages squad'],
    outcome: 'pass', accepted: true, machine: 'mac-run', machineId: 'node_mac_run', sessionId: 'ses_pages_acc_run',
    artifacts: [{
      id: '00000000-0000-4000-8000-000000000005', kind: 'test', label: 'Acceptance test report', name: 'acceptance-report.txt',
      mime: 'text/plain', size: 3_412,
    }],
    intervals: [interval(pagesAcceptanceBase, 1, 15, 24, { worker: 'fresh', sessionId: 'ses_pages_acc_run', machine: 'mac-run', machineId: 'node_mac_run', spent: spent(0.04, 18_000), outcome: 'pass' })],
    spent: spent(0.04, 18_000),
    history: [history(interval(pagesAcceptanceBase, 1, 15, 24, { worker: 'fresh', sessionId: 'ses_pages_acc_run', machine: 'mac-run', machineId: 'node_mac_run', spent: spent(0.04, 18_000), outcome: 'pass' }), {
      summary: '126 tests passed across the linked Pages acceptance suite.',
      evidence: ['126 tests passed', '0 failed'],
      outcome: 'pass',
      artifacts: [{
        id: '00000000-0000-4000-8000-000000000005', kind: 'test', label: 'Acceptance test report', name: 'acceptance-report.txt',
        mime: 'text/plain', size: 3_412,
      }],
    })],
  },
]

const pagesAcceptance = buildSquad(
  {
    poolId: 'pool_pages_acceptance_01', revision: 19, goal: 'Accept the Pages refresh against the linked audit findings',
    title: 'Pages acceptance run', outcome: 'pass', accepted: 6,
    summary: '126 tests passed across the linked Pages acceptance suite.',
    state: 'done', total: 6, done: 6, running: 0, blocked: 0,
  },
  acceptanceSpecs,
  [{
    id: 1, at: at(pagesAcceptanceBase, 25), from: 'acceptance-run', to: { agent: 'owner' },
    text: 'Linked Pages acceptance run finished: 126 tests passed. Separate review remains open in the Pages squad.',
    recipients: ['owner'],
  }],
)

const legacySquad: SquadFixture = {
  pool: { poolId: 'pool_legacy_pages_01', revision: 4, goal: 'Legacy Pages cleanup run\nCheck the PIN and pill handoff.', state: 'done', total: 3, done: 3, running: 0, blocked: 0 },
  queue: {
    sessionId: SESSION,
    poolId: 'pool_legacy_pages_01',
    revision: 4,
    tasks: [
      { key: 'fix_pin_pill_v2', state: 'done', role: 'engineering', brief: 'Clean up the old PIN and pill handoff without changing visible copy.', waiting: [], model: 'openai/gpt-6.3-astra', machine: 'mac-run', machineId: 'node_mac_run', sessionId: 'ses_legacy_01' },
      { key: 'migrate.pill-css', state: 'done', role: 'engineering'.repeat(12), brief: 'Move the legacy pill styles onto the shared surface tokens.', waiting: [], model: `provider/${'legacy'.repeat(18)}`, sessionId: 'ses_legacy_02' },
      { key: 'drop-legacy-banner', state: 'done', role: 'execute', brief: 'Remove the obsolete banner once the pill state is stable.', waiting: [], model: 'provider/legacy', machine: 'mac-run', machineId: 'node_mac_run', sessionId: 'ses_legacy_03' },
    ],
  },
  details: {
    fix_pin_pill_v2: {
      sessionId: SESSION, poolId: 'pool_legacy_pages_01', revision: 4, key: 'fix_pin_pill_v2',
      brief: 'Clean up the old PIN and pill handoff without changing visible copy.',
      acceptance: 'Legacy copy stays unchanged and the pill still updates.', dependsOn: [], resources: [],
      answer: 'Keep the existing copy.', summary: 'Legacy PIN and pill handoff cleaned up.',
      evidence: ['Legacy fixture opened'],
    },
    'migrate.pill-css': {
      sessionId: SESSION, poolId: 'pool_legacy_pages_01', revision: 4, key: 'migrate.pill-css',
      brief: 'Move the legacy pill styles onto the shared surface tokens.',
      acceptance: 'Legacy pill uses shared surface tokens.', dependsOn: ['fix_pin_pill_v2'], resources: [],
      summary: 'Legacy pill styles moved to shared tokens.', evidence: ['Token diff checked'],
    },
    'drop-legacy-banner': {
      sessionId: SESSION, poolId: 'pool_legacy_pages_01', revision: 4, key: 'drop-legacy-banner',
      brief: 'Remove the obsolete banner once the pill state is stable.',
      acceptance: 'Obsolete banner no longer appears.', dependsOn: ['fix_pin_pill_v2'], resources: ['mac-run'],
      summary: 'Obsolete banner removed.', evidence: ['Banner absent from the legacy fixture'],
    },
  },
  messages: [],
}

const legacyFlow = [
  ['late-pin', [], 0, 137052],
  ['sent-recovery', [], 0, 426216],
  ['app', ['late-pin', 'sent-recovery'], 426219, 1085121],
  ['author', ['app'], 1085126, 1717339],
  ['native', ['author'], 1717343, 2166220],
  ['final', ['native'], 2166225, 2295755],
] as const

const pagesTimeline = buildSquad({
  poolId: 'pool_timing', revision: 1, goal: 'Check Pages\nReview the final run.',
  state: 'done', total: 6, done: 6, running: 0, blocked: 0,
}, legacyFlow.map(([key, dependsOn]) => ({
  key, state: 'done', dependsOn: [...dependsOn], brief: 'Check the release.', summary: 'Review complete.',
})), [])
pagesTimeline.queue.tasks.forEach((task, index) => {
  const [, , start, end] = legacyFlow[index]
  delete task.intervals
  Object.assign(task, { startedAt: T0 + start, finishedAt: T0 + end, attempts: 1 })
})

const verification = buildSquad({
  poolId: 'pool_verification', title: 'Release', revision: 1, goal: 'Check the release', closedAt: T0,
  state: 'done', total: 3, done: 3, running: 0, blocked: 0,
}, [
  { key: 'build', title: 'Build', brief: 'Build', state: 'done' },
  { key: 'test', title: 'Independent tests', brief: 'Test', verifies: 'build', state: 'done' },
  { key: 'ship', title: 'Ship', brief: 'Ship', dependsOn: ['build'], state: 'done' },
], [])
verification.queue.tasks[0].dependencies = []
verification.queue.tasks[1].dependencies = ['build']
verification.queue.tasks[2].dependencies = ['build', 'test']
verification.queue.tasks[2].dependencyConditions = { build: 'result' }

export const squads = [
  t3Audit,
  t3Optimizations,
  pagesRelease,
  pagesAcceptance,
  verification,
  pagesTimeline,
  legacySquad,
]
