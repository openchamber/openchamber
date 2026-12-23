// For `loop pair --held`, in the page from its first line on. Until `hold` it changes nothing. Then the page's time stands
// still between steps: clocks, timers and frame callbacks here, the browser's own animations at rate 0 and by `currentTime`.
// Input, messages, the network, workers and idle callbacks go on in real time, so a step can wait for what follows from it.
(() => {
  if (window.__clock) return
  const nativeFrame = window.requestAnimationFrame.bind(window), nativeCancel = window.cancelAnimationFrame.bind(window)
  const nativeNow = performance.now.bind(performance), PageDate = Date
  const set = window.setTimeout.bind(window), clear = window.clearTimeout.bind(window)
  const frames = new Map(), timers = new Map(), scrolls = new Map(), seen = new WeakSet()
  let held = false, now = 0, dateAt = 0, next = 1, mutations = 0
  const time = () => held ? now : nativeNow()
  performance.now = time
  const date = () => held ? Math.floor(dateAt + now) : PageDate.now()
  class HeldDate extends PageDate { constructor(...args) { if (args.length) super(...args); else super(date()) } static now() { return date() } }
  window.Date = HeldDate
  const stamp = Object.getOwnPropertyDescriptor(Event.prototype, "timeStamp")
  Object.defineProperty(Event.prototype, "timeStamp", { ...stamp, get() { return held ? now : stamp.get.call(this) } })
  window.requestAnimationFrame = (run) => {
    const id = next++, entry = { run }; frames.set(id, entry)
    if (!held) entry.native = nativeFrame((at) => { if (!held && frames.delete(id)) run(at) })
    return id
  }
  window.cancelAnimationFrame = (id) => { const entry = frames.get(id); if (entry?.native) nativeCancel(entry.native); frames.delete(id) }
  const arm = (id, entry) => { entry.native = set(() => { if (held || !timers.has(id)) return; if (entry.every) { entry.at = nativeNow() + entry.wait; arm(id, entry) } else timers.delete(id); entry.run() }, Math.max(0, entry.at - nativeNow())) }
  const plan = (every) => (run, wait = 0, ...args) => {
    const id = next++, callable = Object(run) === run, ms = Math.max(1, Math.min(Number(wait) || 0, 2 ** 31 - 1))
    const entry = { every, wait: ms, at: time() + ms, run: callable ? () => run(...args) : () => (0, eval)(run) }
    timers.set(id, entry); if (!held) arm(id, entry)
    return id
  }
  window.setTimeout = plan(false); window.setInterval = plan(true)
  window.clearTimeout = window.clearInterval = (id) => { const entry = timers.get(id); if (entry?.native) clear(entry.native); timers.delete(id) }
  const roots = () => { const out = [document]; for (let i = 0; i < out.length; i++) for (const e of out[i].querySelectorAll("*")) if (e.shadowRoot) out.push(e.shadowRoot); return out }
  const all = () => [...new Set(roots().flatMap((root) => root.getAnimations()))].filter((a) => a.timeline instanceof DocumentTimeline)
  const running = () => all().filter((a) => a.playState === "running")
  const fresh = () => running().filter((a) => !seen.has(a) && seen.add(a)).length
  // The browser scrolls smoothly on its own clock, so on ours we do it: the same way there, in the same time.
  const chain = (element) => { const out = []; for (let e = element; e; e = e.parentElement ?? e.getRootNode().host) out.push(e); const page = document.scrollingElement; if (page && !out.includes(page)) out.push(page); return out }
  const glide = (native) => function (...args) {
    if (!held || args[0]?.behavior !== "smooth") return native.apply(this, args)
    const places = chain(this === window ? document.scrollingElement : this).map((e) => [e, e.scrollLeft, e.scrollTop])
    native.call(this, { ...args[0], behavior: "instant" })
    for (const [e, x, y] of places) {
      const to = [e.scrollLeft, e.scrollTop], far = Math.max(Math.abs(to[0] - x), Math.abs(to[1] - y))
      if (!far) continue
      e.scrollLeft = x; e.scrollTop = y
      scrolls.set(e, { from: [x, y], to, last: [e.scrollLeft, e.scrollTop], passed: null, takes: Math.min(1500, 1000 * Math.sqrt(far) / 60) })
    }
  }
  for (const [owner, names] of [[Element.prototype, ["scroll", "scrollTo", "scrollBy", "scrollIntoView"]], [window, ["scroll", "scrollTo", "scrollBy"]]]) for (const name of names) if (owner[name]) owner[name] = glide(owner[name])
  /** cubic-bezier(0.4, 0, 0, 1). It and the duration are measured in Chrome 158 and 159, from 100 to 90,000 px. */
  const eased = (part) => {
    let low = 0, high = 1
    const at = (t, a, b) => 3 * (1 - t) ** 2 * t * a + 3 * (1 - t) * t * t * b + t ** 3
    for (let i = 0; i < 40; i++) { const middle = (low + high) / 2; if (at(middle, 0.4, 0) < part) low = middle; else high = middle }
    return at(low, 0, 1)
  }
  const scrolled = (e, scroll, ms) => {
    // The page or the user scrolled there meanwhile, which ends a smooth scroll.
    if (!e.isConnected || e.scrollLeft !== scroll.last[0] || e.scrollTop !== scroll.last[1]) return scrolls.delete(e)
    scroll.passed = scroll.passed === null ? 0 : scroll.passed + ms // The first frame only starts it.
    const done = scroll.passed >= scroll.takes, part = done ? 1 : eased(scroll.passed / scroll.takes)
    const [x, y] = scroll.from.map((from, axis) => from + (scroll.to[axis] - from) * part)
    e.scrollLeft = x; e.scrollTop = y; scroll.last = [e.scrollLeft, e.scrollTop]
    if (done) scrolls.delete(e)
  }
  const message = () => new Promise((done) => { const c = new MessageChannel(); c.port1.onmessage = () => { c.port1.close(); done() }; c.port2.postMessage(0) })
  const guarded = (run, ...args) => { try { run(...args) } catch (error) { reportError(error) } }
  window.__clock = {
    hold() {
      now = Math.ceil(nativeNow()); dateAt = PageDate.now() - now; held = true
      for (const { native } of timers.values()) clear(native)
      new MutationObserver((list) => { mutations += list.length }).observe(document, { subtree: true, childList: true, attributes: true, characterData: true })
      fresh()
    },
    // One frame: the timers due before it, animations and smooth scrolls to their place, then the frame callbacks, as a
    // browser does it. An animation goes on from wherever it is, since the app may have placed it, and one that starts in
    // this frame stands at its start.
    async frame(ms) {
      const end = now + ms, moving = running(), scrolling = [...scrolls]
      for (let count = 0; count < 2000; count++) {
        let first
        for (const [id, entry] of timers) if (entry.at <= end && (!first || entry.at < first[1].at)) first = [id, entry]
        if (!first) break
        const [id, entry] = first
        now = Math.max(now, entry.at)
        if (entry.every) entry.at += entry.wait; else timers.delete(id)
        guarded(entry.run); await message()
      }
      now = end
      for (const a of moving) if (a.playState === "running") a.currentTime = Number(a.currentTime ?? 0) + ms * a.playbackRate
      for (const [e, scroll] of scrolling) if (scrolls.get(e) === scroll) scrolled(e, scroll, ms)
      // In one frame of the browser, which finishes each callback's promises before the next callback and lets nothing else in.
      for (const [id, { run }] of [...frames]) nativeFrame(() => { if (frames.delete(id)) guarded(run, now) })
      await new Promise(nativeFrame)
      return performance.timeOrigin + now
    },
    // Until the page has done what follows from it: two screen frames in a row that brought nothing new.
    async settle() {
      let quiet = 0, turns = 0
      while (quiet < 2 && turns < 60) {
        const before = mutations; await message(); await new Promise(nativeFrame); await message()
        const started = fresh(); turns++
        quiet = started || mutations !== before ? 0 : quiet + 1
      }
      return turns
    },
  }
})()
