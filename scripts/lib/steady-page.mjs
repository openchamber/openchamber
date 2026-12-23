/**
 * What makes a headless page read the same on every run: a fixed clock and
 * seeded Math.random, a hidden caret, and a wait until the page is still.
 * Shared by the design shots (`scripts/design`) and the reference stand
 * (`scripts/reference`).
 */

import { wait } from "../perf/cdp.mjs"

export const TIMEZONE = "Europe/Kyiv"
export const LOCALE = "en-US"

/**
 * The moment the app believes it is: the latest 08:42 UTC (10:42 or 11:42 in
 * Kyiv) not after the real time. The page clock starts there and the seeded
 * history is stamped relative to it, so greetings, relative ages and dates
 * read the same on every run of the same day, and the server never sees a
 * timestamp from its future.
 */
export const fixedNow = (real = Date.now()) => {
  const day = new Date(real)
  const candidate = Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate(), 8, 42)
  return candidate <= real ? candidate : candidate - 24 * 60 * 60_000
}

export const STEADY_CSS = "*, *::before, *::after { caret-color: transparent !important; } .cm-cursorLayer { visibility: hidden !important; }"

/** Adds `STEADY_CSS` to every document the page loads; for `Page.addScriptToEvaluateOnNewDocument`. */
export const steadyCssScript = () => `addEventListener("DOMContentLoaded", () => { const style = document.createElement("style"); style.textContent = ${JSON.stringify(STEADY_CSS)}; document.head.append(style) })`

/** `Math.random` as a seeded generator, so choices the app makes at random come out the same on every run. */
export const seededRandomScript = () => `(() => {
  let seed = 0x5eed
  Math.random = () => {
    seed = (seed + 0x6d2b79f5) | 0
    let value = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296
  }
})()`

/**
 * Runs before the app: the page clock starts at `now` and moves on in real
 * time, and Math.random is a seeded generator, so choices the app makes at
 * random (the draft screen's greeting) come out the same on every run.
 */
export const clockScript = (now) => `${seededRandomScript()}
;(() => {
  const RealDate = Date
  const offset = ${now} - RealDate.now()
  class FixedDate extends RealDate {
    constructor(...args) { if (args.length === 0) super(RealDate.now() + offset); else super(...args) }
    static now() { return RealDate.now() + offset }
  }
  globalThis.Date = FixedDate
})()`

/**
 * Data requests and fonts in flight on a CDP client with `Network` enabled,
 * by id, with when they started. Other kinds are left out: Chrome never
 * reports a worker's script finished to the page. Event streams stay open for
 * the page's lifetime, so they are dropped once their response says what they
 * are. `pending()` lists the URLs still loading, other than ones open for
 * over 15 s (long polls).
 */
export const trackDataRequests = (client, { debug = false } = {}) => {
  const inflight = new Map()
  client.on("Network.requestWillBeSent", ({ requestId, type, request }) => {
    if (type !== "Fetch" && type !== "XHR" && type !== "Font") return
    // The manifest request is never reported finished either, whoever sends it.
    if (/\.webmanifest\b/.test(request.url)) return
    inflight.set(requestId, { startedAt: Date.now(), url: request.url })
  })
  client.on("Network.responseReceived", ({ requestId, response }) => {
    if (/event-stream/.test(response.mimeType ?? "")) inflight.delete(requestId)
  })
  client.on("Network.loadingFinished", ({ requestId }) => inflight.delete(requestId))
  client.on("Network.loadingFailed", ({ requestId }) => inflight.delete(requestId))
  return {
    pending() {
      const cutoff = Date.now() - 15_000
      return [...inflight.values()].filter(({ startedAt }) => startedAt > cutoff).map(({ url, startedAt }) => `${url.replace(/^https?:\/\/[^/]+/, "")}${debug ? `@${Date.now() - startedAt}` : ""}`)
    },
  }
}

const SETTLE_PROBE = `(async () => {
  await document.fonts.ready
  // A hidden tab gets no frames; the timeout keeps the probe from hanging there.
  const frame = () => new Promise((resolve) => { requestAnimationFrame(() => resolve()); setTimeout(resolve, 250) })
  const visible = (element) => {
    const rect = element.getBoundingClientRect()
    return rect.width > 0 && rect.height > 0 && rect.bottom > 0 && rect.right > 0 && rect.top < innerHeight && rect.left < innerWidth
      && getComputedStyle(element).visibility !== "hidden"
  }
  const running = document.getAnimations().filter((animation) => {
    if (animation.playState !== "running") return false
    const timing = animation.effect?.getComputedTiming?.()
    return timing && Number.isFinite(timing.endTime)
  }).length
  const loading = [...document.querySelectorAll('[aria-busy="true"], [data-spinner], .animate-spin, .animate-pulse, [data-slot="skeleton"], [class*="skeleton" i], [role="progressbar"]')]
    .filter(visible)
    .map((element) => (element.getAttribute("aria-label") || element.className?.baseVal || element.className || element.tagName).toString().slice(0, 80))
  // Loading placeholders that say so in words, such as "Loading sessions...".
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  while (walker.nextNode()) {
    const text = walker.currentNode.nodeValue.trim()
    const parent = walker.currentNode.parentElement
    if (/^Loading\\b/i.test(text) && parent && parent.tagName !== "SCRIPT" && parent.tagName !== "STYLE" && visible(parent)) loading.push(text.slice(0, 80))
  }
  let signature = ""
  for (let index = 0; index < 3; index += 1) {
    await frame()
    signature += document.body.innerHTML.length + ":" + document.body.scrollHeight + ";"
  }
  const stable = signature.split(";").filter(Boolean).every((entry, _, all) => entry === all[0])
  return { fonts: document.fonts.status, running, loading, stable }
})()`

/**
 * Waits until the page is still: fonts loaded, no finite animation or
 * transition running, no layout change for a few frames, nothing marked as
 * loading in view and no data request in flight, for 600 ms in a row: long
 * enough for a delayed popover, a debounced render, or a request that a
 * finished one triggers. Spinners and skeletons that stay are reported, so a
 * read of a half-loaded screen says so.
 */
export const settlePage = async ({ evaluate, pending, timeoutMs = 15_000, debug = false }) => {
  const deadline = Date.now() + timeoutMs
  let last = null
  let quietSince = null
  while (Date.now() < deadline) {
    last = { ...await evaluate(SETTLE_PROBE), requests: pending() }
    if (debug) console.log(JSON.stringify(last))
    const quiet = last.fonts === "loaded" && last.running === 0 && last.loading.length === 0 && last.stable && last.requests.length === 0
    if (quiet) {
      quietSince ??= Date.now()
      if (Date.now() - quietSince >= 600) return { settled: true, loading: [] }
    } else {
      quietSince = null
    }
    await wait(100)
  }
  return { settled: false, loading: last?.loading ?? [], running: last?.running ?? 0, requests: last?.requests ?? [] }
}
