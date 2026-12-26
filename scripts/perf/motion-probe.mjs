/**
 * The page-side recorder and the pure analysis behind `profile:chat-motion`.
 *
 * The recorder only observes: animation-frame timestamps, and mutation records
 * of the visible transcript. It reads no layout unless `geometry` is on, and
 * then only once the frame has been painted.
 */

import { percentile, round } from "./metrics.mjs"

export const MOTION_PROBE_GLOBAL = "__openchamberChatMotion"
export const FRAME_BUDGET_MS = 17.5
export const GAP_BUDGET_MS = 34
const MIN_WINDOW_MS = 450
const START_LEAD_MS = 20

/** Installed into a loaded page, more than once if needed: a new install replaces the old one. */
export function installMotionProbe(name, geometry) {
  globalThis[name]?.stop()
  const visible = () => [...document.querySelectorAll("[data-transcript]")].find((node) => node.getClientRects().length > 0) ?? null
  const state = { running: true, frames: [], changes: [], motions: [], places: [], loaf: [], transcript: visible() }
  const open = new Map()
  const describe = (node) => {
    if (node.hasAttribute("data-row-motion")) return "rows"
    if (node.hasAttribute("data-part-motion")) return "part"
    if (node.classList.contains("oc-transcript-row")) return "row"
    return "text"
  }
  let frameAt = performance.now()
  const observer = new MutationObserver((records) => {
    const at = performance.now()
    let changed = false
    for (const record of records) {
      if (record.type === "childList") {
        changed = true
        continue
      }
      const node = record.target
      if (node.hasAttribute("data-height-motion")) {
        if (open.has(node)) continue
        const motion = { kind: describe(node), startAt: at, frameAt, endAt: null }
        open.set(node, motion)
        state.motions.push(motion)
      } else if (open.has(node)) {
        open.get(node).endAt = at
        open.delete(node)
      }
    }
    if (changed) state.changes.push(at)
  })
  const watch = (transcript) => {
    observer.disconnect()
    state.transcript = transcript
    if (transcript) observer.observe(transcript, { subtree: true, childList: true, attributes: true, attributeFilter: ["data-height-motion"] })
  }
  watch(state.transcript)
  let marker = null
  let pinned = null
  const place = (at) => {
    const transcript = state.transcript
    if (!transcript) return
    if (pinned?.isConnected) marker = pinned
    else if (!marker?.isConnected) marker = [...transcript.querySelectorAll("[data-turn-id]")].at(-1) ?? null
    if (marker) state.places.push([at, marker === pinned ? "pinned" : marker.getAttribute("data-turn-id"), marker.getBoundingClientRect().top, transcript.scrollTop])
  }
  // The chat corrects its scroll in resize observers, which run after the
  // animation-frame callbacks: a position read there was never painted.
  const painted = new MessageChannel()
  painted.port1.onmessage = ({ data }) => { if (state.running) place(data) }
  const loaf = globalThis.PerformanceObserver?.supportedEntryTypes?.includes("long-animation-frame")
    ? new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        state.loaf.push({
          at: entry.startTime, durationMs: entry.duration, renderAt: entry.renderStart, styleAt: entry.styleAndLayoutStart,
          scripts: entry.scripts.map((script) => ({ invoker: script.invoker, name: script.sourceFunctionName, url: script.sourceURL.split("/").pop(), at: script.sourceCharPosition, durationMs: script.duration, forcedMs: script.forcedStyleAndLayoutDuration })),
        })
      }
    })
    : null
  loaf?.observe({ type: "long-animation-frame", buffered: false })
  const tick = (at) => {
    if (!state.running) return
    frameAt = at
    state.frames.push(at)
    if (state.frames.length % 30 === 0) {
      const current = visible()
      if (current !== state.transcript) watch(current)
    }
    if (geometry) {
      if (state.frames.length % 10 === 0) marker = null
      painted.port2.postMessage(at)
    }
    requestAnimationFrame(tick)
  }
  requestAnimationFrame(tick)
  globalThis[name] = {
    /** Follows the block at the middle of the transcript instead of the last prompt: what a reader looks at. */
    pin() {
      const box = state.transcript.getBoundingClientRect()
      const blocks = [...state.transcript.querySelectorAll("p, li, pre, [data-turn-id]")]
      const middle = box.top + box.height / 2
      const distance = (node) => { const rect = node.getBoundingClientRect(); return Math.abs((rect.top + rect.bottom) / 2 - middle) }
      pinned = blocks.reduce((best, node) => (best && distance(best) <= distance(node) ? best : node), null)
      return Boolean(pinned)
    },
    stop() { state.running = false; observer.disconnect(); loaf?.disconnect() },
    read() {
      const { frames, changes, motions, places, loaf: long } = state
      // Also lands in a trace, so its clock can be matched to the page's.
      const markedAt = performance.mark(`${name}:read`).startTime
      return { markedAt, origin: performance.timeOrigin, frames, changes, places, loaf: long, motions, attached: Boolean(state.transcript), visibility: document.visibilityState }
    },
  }
  return Boolean(state.transcript)
}

/**
 * The window of each marked case: from the frame before the transcript first
 * changed for it to the end of the motions that change started, at least
 * `MIN_WINDOW_MS`, cut at the next mark. A mark whose case never changed the
 * transcript yields no window, and the caller counts it as missing.
 */
export const caseWindows = (marks, recording) => {
  const sorted = [...marks].sort((left, right) => left.at - right.at)
  return sorted.flatMap((mark, index) => {
    const limit = sorted[index + 1]?.at ?? Number.POSITIVE_INFINITY
    const first = mark.immediate ? mark.at : recording.changes.find((at) => at >= mark.at && at < limit)
    if (first === undefined) return []
    let end = first + MIN_WINDOW_MS
    for (const motion of recording.motions) {
      if (motion.startAt < first - 1 || motion.startAt > end) continue
      end = Math.max(end, motion.endAt ?? end)
    }
    return [{ kind: mark.kind, startAt: first - START_LEAD_MS, endAt: Math.min(end, limit), motions: recording.motions.filter((motion) => motion.startAt >= first - 1 && motion.startAt < Math.min(end, limit)).length }]
  })
}

/** Every span the page itself animated, for a window nobody drives (the live app). */
export const observedWindows = (recording) => {
  const windows = []
  for (const motion of recording.motions) {
    if (motion.endAt === null) continue
    const last = windows.at(-1)
    if (last && motion.startAt <= last.endAt) {
      last.endAt = Math.max(last.endAt, motion.endAt)
      last.motions += 1
      if (!last.kinds.includes(motion.kind)) last.kinds.push(motion.kind)
    } else {
      windows.push({ kinds: [motion.kind], startAt: motion.startAt - START_LEAD_MS, endAt: motion.endAt, motions: 1 })
    }
  }
  return windows.map(({ kinds, ...window }) => ({ kind: kinds.sort().join("+"), ...window }))
}

/** Frame gaps that overlap the window, the one it started in included. */
export const gapsIn = (frames, { startAt, endAt }) => {
  const gaps = []
  for (let index = 1; index < frames.length; index += 1) {
    if (frames[index] <= startAt) continue
    if (frames[index - 1] >= endAt) break
    gaps.push(frames[index] - frames[index - 1])
  }
  return gaps
}

/**
 * Single frames in which the text moved far more than in the frames around it.
 * Distance is taken per 1/60 s, so a glide that crosses a dropped frame is not
 * one: its speed is that of its neighbours.
 */
export const placeSnaps = (places, { startAt, endAt }, floorPx = 8) => {
  const speeds = []
  let previous = null
  for (const [at, id, top] of places) {
    if (at < startAt || at > endAt) continue
    if (previous?.id === id) speeds.push({ at, px: Math.abs(top - previous.top) / Math.max(1, (at - previous.at) / (1000 / 60)) })
    previous = { at, id, top }
  }
  return speeds.flatMap(({ at, px }, index) => {
    const beside = Math.max(speeds[index - 1]?.px ?? 0, speeds[index + 1]?.px ?? 0)
    return px - beside >= floorPx ? [{ at, px: round(px - beside, 1) }] : []
  })
}

/** How often the reference row turned back on its way, and its largest single step. */
export const placeTravel = (places, { startAt, endAt }) => {
  let reversalPx = 0
  let largestStepPx = 0
  let direction = 0
  let previous = null
  for (const [at, id, top] of places) {
    if (at < startAt || at > endAt) continue
    if (previous && previous.id === id) {
      const step = top - previous.top
      if (Math.abs(step) >= 0.5) {
        if (direction !== 0 && Math.sign(step) !== direction) reversalPx = Math.max(reversalPx, Math.abs(step))
        direction = Math.sign(step)
        largestStepPx = Math.max(largestStepPx, Math.abs(step))
      }
    }
    previous = { id, top }
  }
  return { reversalPx: round(reversalPx, 1), largestStepPx: round(largestStepPx, 1) }
}

/** One row per case: pooled frames of all its repeats, and whether they meet the budget. */
export const summarizeCases = (windows, recording) => {
  const kinds = new Map()
  for (const window of windows) kinds.set(window.kind, [...(kinds.get(window.kind) ?? []), window])
  return [...kinds].map(([kind, repeats]) => {
    const perRepeat = repeats.map((window) => gapsIn(recording.frames, window))
    const gaps = perRepeat.flat()
    const within = gaps.filter((gap) => gap <= FRAME_BUDGET_MS).length
    const travel = repeats.map((window) => placeTravel(recording.places, window))
    const withinPercent = gaps.length > 0 ? round((within / gaps.length) * 100, 1) : 0
    const worst = perRepeat.map((own) => Math.max(0, ...own)).sort((left, right) => left - right)
    return {
      kind, repeats: repeats.length, frames: gaps.length, withinPercent,
      worstGapMs: round(worst.at(-1) ?? 0, 1), medianWorstGapMs: round(percentile(worst, 0.5), 1),
      repeatsOverGap: worst.filter((gap) => gap > GAP_BUDGET_MS).length,
      motions: repeats.reduce((total, window) => total + window.motions, 0),
      reversalPx: Math.max(0, ...travel.map((entry) => entry.reversalPx)),
      largestStepPx: Math.max(0, ...travel.map((entry) => entry.largestStepPx)),
      pass: gaps.length > 0 && withinPercent >= 95 && (worst.at(-1) ?? 0) <= GAP_BUDGET_MS,
    }
  })
}

export const formatCases = (rows, geometry = false) => [
  `| case | repeats | frames | ≤17.5 ms | worst gap | median worst | repeats over 34 ms |${geometry ? " turned back | largest step |" : ""} |`,
  `|---|---|---|---|---|---|---|${geometry ? "---|---|" : ""}---|`,
  ...rows.map((row) => `| ${row.kind} | ${row.repeats} | ${row.frames} | ${row.withinPercent}% | ${row.worstGapMs} | ${row.medianWorstGapMs} | ${row.repeatsOverGap} |${geometry ? ` ${row.reversalPx} px | ${row.largestStepPx} px |` : ""} ${row.pass ? "pass" : "FAIL"} |`),
].join("\n")
