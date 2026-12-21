import { execFileSync } from 'node:child_process'
import { loadavg } from 'node:os'
import { monitorEventLoopDelay } from 'node:perf_hooks'
import { setTimeout as wait } from 'node:timers/promises'
import { SourceMap } from 'node:module'
import { readFileSync } from 'node:fs'
import { basename, join } from 'node:path'

const round = n => Math.round(n * 100) / 100
const percentile = (sorted, p) => sorted.length ? round(sorted[Math.ceil(sorted.length * p) - 1]) : null
function distribution(values) {
  const sorted = values.toSorted((a, b) => a - b)
  return { n: sorted.length, p50: percentile(sorted, .5), p95: percentile(sorted, .95), p99: percentile(sorted, .99), max: sorted.length ? round(sorted.at(-1)) : null }
}

function processes(pids) {
  const rows = execFileSync('/bin/ps', ['-p', Object.values(pids).join(','), '-o', 'pid=,time=,rss='], { encoding: 'utf8' })
    .trim().split('\n').map(line => line.trim().split(/\s+/))
  return Object.fromEntries(Object.entries(pids).map(([name, pid]) => {
    const [, time, rss] = rows.find(row => Number(row[0]) === pid)
    return [name, { ms: time.split(':').reduce((n, v) => n * 60 + Number(v), 0) * 1000, rss: round(Number(rss) / 1024) }]
  }))
}

function watcher() {
  const frames = [], tasks = [], wheel = [], input = [], scrollGaps = [], wheelDispatch = [], timerGaps = []
  let previousTick = performance.now()
  const timer = setInterval(() => {
    const now = performance.now()
    timerGaps.push(now - previousTick)
    previousTick = now
  }, 50)
  let last, frame, previousScroll, changes = 0, focusLosses = 0
  let longestFrame = 0, timerCount = 0, ticksDuringLongestFrame = 0
  let top = null, travel = 0, reversals = 0, direction = 0, target
  const tick = now => {
    if (last !== undefined) {
      frames.push(now - last)
      if (now - last > longestFrame) {
        longestFrame = now - last
        ticksDuringLongestFrame = timerGaps.length - timerCount
      }
    }
    timerCount = timerGaps.length
    last = now
    frame = requestAnimationFrame(tick)
  }
  const observer = new PerformanceObserver(list => tasks.push(...list.getEntries().map(row => row.duration)))
  observer.observe({ type: 'longtask' })
  const controller = new AbortController()
  const opts = { capture: true, passive: true, signal: controller.signal }
  window.addEventListener('blur', event => {
    if (event.target === window) focusLosses++
  }, opts)
  window.addEventListener('wheel', e => {
    if (!e.target?.closest?.('[data-scrollbar="chat"]')) return
    wheelDispatch.push(performance.now() - e.timeStamp)
    const at = e.timeStamp
    requestAnimationFrame(() => wheel.push(performance.now() - at))
  }, opts)
  window.addEventListener('scroll', e => {
    if (!e.target?.matches?.('[data-scrollbar="chat"]')) return
    changes++
    const now = performance.now()
    const next = e.target.scrollTop
    if (target === e.target) {
      scrollGaps.push(now - previousScroll)
      const diff = next - top
      travel += Math.abs(diff)
      if (diff && direction && Math.sign(diff) !== direction) reversals++
      if (diff) direction = Math.sign(diff)
    } else direction = 0
    target = e.target
    top = next
    previousScroll = now
  }, opts)
  window.addEventListener('input', e => {
    if (e.target.closest?.('[data-composer-slot]')) requestAnimationFrame(() => input.push(performance.now() - e.timeStamp))
  }, opts)
  frame = requestAnimationFrame(tick)
  window.__stopNsh = () => {
    clearInterval(timer)
    cancelAnimationFrame(frame)
    controller.abort()
    tasks.push(...observer.takeRecords().map(row => row.duration))
    observer.disconnect()
    return { frames, tasks, wheel, wheelDispatch, scrollGaps, timerGaps, ticksDuringLongestFrame,
      input, changes, scrollTop: { top, travel, reversals }, focusLosses, visible: !document.hidden && document.hasFocus() }
  }
}

export async function evaluate(call, fn, ...args) {
  const reply = await call('Runtime.evaluate', {
    expression: `(${fn.toString()})(...${JSON.stringify(args)})`, awaitPromise: true, returnByValue: true,
  })
  if (reply.exceptionDetails) throw new Error('renderer')
  return reply.result.value
}

export async function until(call, fn, ...args) {
  const end = performance.now() + 30000
  do {
    const result = await evaluate(call, fn, ...args)
    if (result) return result
    await wait(150)
  } while (performance.now() < end)
  throw new Error('timeout')
}

export async function calibrate(call) {
  await evaluate(call, watcher)
  await wait(2000)
  const { frames, visible } = await evaluate(call, () => window.__stopNsh())
  if (!visible || frames.length < 20) throw new Error('focus')
  return distribution(frames)
}

function snapshot() {
  return { ...window.__openchamberSyncPerformance?.getSnapshot(), flushes: window.__nshFlushes ?? 0,
    approvalScans: window.__nshApprovals ?? 0,
    chatCommits: window.__nsh_chat ?? 0, sidebarCommits: window.__nsh_sidebar ?? 0, leadCommits: window.__nsh_lead ?? 0,
    partCopies: window.__nshPartCopies ?? 0, discardedCopies: window.__nshDiscardedCopies ?? 0,
    recoveryCopies: window.__nshRecoveryCopies ?? 0, costSliceReads: window.__nshSliceReads ?? 0, costRollups: window.__nshRollups ?? 0,
    orphanDelta: window.__nshOrphans ?? 0, missingDeltaPart: window.__nshMissing ?? 0 }
}

function delta(from, to) {
  return Object.fromEntries(Object.keys(to).map(k => [k, to[k] - (from[k] ?? 0)]))
}

export async function measure({ call, pids, frameMs, stream, diagnostic }, action) {
  const layout = async () => Object.fromEntries((await call('Performance.getMetrics')).metrics
    .filter(m => ['LayoutCount', 'LayoutDuration', 'RecalcStyleCount', 'RecalcStyleDuration'].includes(m.name))
    .map(m => [m.name, m.value]))
  const initialLayout = await layout()
  const lag = monitorEventLoopDelay({ resolution: 10 })
  const samples = () => processes({ ...pids, driver: process.pid })
  const load = loadavg()[0]
  const before = await call('counts')
  const first = samples()
  const source = stream.metrics()
  const baseline = await evaluate(call, snapshot)
  if (baseline.pipelineRawEvents === undefined) throw new Error('sync counters')
  const start = performance.now()
  lag.enable()
  await evaluate(call, watcher)
  const activity = await action()
  await wait(250)
  const result = await evaluate(call, () => window.__stopNsh())
  lag.disable()
  const duration = performance.now() - start
  const upstream = stream.metrics()
  const sync = delta(baseline, await evaluate(call, snapshot))
  if (!diagnostic) for (const key of ['flushes', 'orphanDelta', 'missingDeltaPart', 'partCopies', 'discardedCopies',
    'recoveryCopies', 'costSliceReads', 'costRollups', 'chatCommits', 'sidebarCommits', 'leadCommits', 'approvalScans']) delete sync[key]
  const last = samples()
  const after = await call('counts')
  const skipped = result.frames.reduce((sum, ms) => sum + Math.max(0, Math.round(ms / frameMs) - 1), 0)
  return {
    layout: delta(initialLayout, await layout()), scrollTop: result.scrollTop,
    replayMs: [source.elapsedMs * source.speed, upstream.elapsedMs * upstream.speed].map(round),
    ms: round(duration), load, focused: before.focused && after.focused && result.visible && !result.focusLosses,
    rendererFocused: result.visible && !result.focusLosses, focusLosses: result.focusLosses,
    frames: distribution(result.frames), skipped, missedPct: round(100 * skipped / (skipped + result.frames.length)),
    input: distribution(result.input), wheelToFrame: distribution(result.wheel), wheelDispatch: distribution(result.wheelDispatch),
    scrollGaps: distribution(result.scrollGaps), timerGaps: distribution(result.timerGaps),
    ticksDuringLongestFrame: result.ticksDuringLongestFrame, changes: result.changes,
    longTasks: distribution(result.tasks), driverLoopP99: round(lag.percentile(99) / 1e6),
    upstream: { emitted: upstream.events - source.events, bytes: upstream.bytes - source.bytes,
      writes: upstream.writes - source.writes, writeBytes: upstream.writeBytes - source.writeBytes,
      types: delta(source.types, upstream.types), reads: delta(source.reads, upstream.reads) },
    sync, socketFrames: after.events - before.events, socketBytes: after.eventBytes - before.eventBytes,
    overviewReads: after.reads - before.reads,
    processes: Object.fromEntries(Object.keys(last).map(name => [name, {
      cpu: round((last[name].ms - first[name].ms) * 100 / duration), rssMiB: last[name].rss,
      rssDeltaMiB: round(last[name].rss - first[name].rss),
    }])), activity,
  }
}

export function hottest(profile, dist) {
  const maps = new Map()
  const total = profile.samples?.length || 1
  const rows = []
  for (const node of profile.nodes.toSorted((a, b) => b.hitCount - a.hitCount)) {
    if (!node.hitCount || rows.length === 12) break
    const { url, lineNumber, columnNumber, functionName } = node.callFrame
    const asset = basename(url)
    let label = ['(idle)', '(program)', '(garbage collector)'].includes(functionName) ? functionName : 'native/unknown'
    if (/^openchamber-ui:\/\/app\/assets\/[\w.-]+\.js$/.test(url)) {
      if (!maps.has(asset)) {
        try { maps.set(asset, new SourceMap(JSON.parse(readFileSync(join(dist, 'assets', `${asset}.map`), 'utf8')))) }
        catch { maps.set(asset, null) }
      }
      const entry = maps.get(asset)?.findEntry(lineNumber, columnNumber)
      const fn = entry?.name || functionName
      const file = basename(entry?.originalSource ?? asset)
      label = `${/^[\w.-]+$/.test(file) ? file : 'chunk'}:${(entry?.originalLine ?? lineNumber) + 1}:${/^[\w$]+$/.test(fn) ? fn : 'anonymous'}`
    }
    rows.push({ label, samples: node.hitCount, share: round(100 * node.hitCount / total) })
  }
  return rows
}
