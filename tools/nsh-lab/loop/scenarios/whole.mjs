// A Settings page appears whole. It is timed in the page, frame by frame.
// The word motion here makes the apps play one after the other, so one does not slow the other down.
/** Keeps what is drawn to the right of `left` in each frame that changed, from the next press on. */
export const watcher = `(() => {
  const range = document.createRange()
  const look = (left) => {
    const items = new Map(), visible = new Map()
    const shown = (node) => {
      if (!node) return true
      if (visible.has(node)) return visible.get(node)
      const style = getComputedStyle(node)
      const own = style.visibility !== "hidden" && style.display !== "none" && Number(style.opacity) > 0.02 && shown(node.parentElement ?? node.getRootNode().host ?? null)
      visible.set(node, own)
      return own
    }
    const edges = new Map()
    const edge = (node) => {
      if (!node) return innerHeight
      if (!edges.has(node)) edges.set(node, Math.min(edge(node.parentElement ?? node.getRootNode().host ?? null), /auto|scroll/.test(getComputedStyle(node).overflowY) ? node.getBoundingClientRect().bottom : innerHeight))
      return edges.get(node)
    }
    const add = (e, name, rect) => {
      if (rect.width < 1 || rect.height < 1 || rect.left < left || rect.right > innerWidth + 1 || rect.top < 0 || rect.top > innerHeight || rect.top >= edge(e)) return
      let key = name
      for (let n = 2; items.has(key); n++) key = name + " (" + n + ")"
      items.set(key, place(e, rect).map(Math.round).join(","))
    }
    // The settings dialog grows as it opens. Places in it are taken from its search field, at full size.
    const dialog = document.querySelector("[role=dialog]"), field = dialog?.querySelector("input[placeholder='Search settings']")
    const origin = field?.getBoundingClientRect()
    let scale = 1
    for (let e = field; e; e = e.parentElement ?? e.getRootNode().host) {
      const style = getComputedStyle(e)
      if (style.transform !== "none") scale *= new DOMMatrix(style.transform).a
      if (style.scale !== "none") scale *= parseFloat(style.scale)
    }
    const place = (e, { left: x, top: y }) => origin && scale && dialog.contains(e) ? [(x - origin.left) / scale, (y - origin.top) / scale] : [x, y]
    let skeleton = false
    const walk = (root) => {
      for (const e of root.children) {
        if (e.tagName === "STYLE" || e.tagName === "SCRIPT") continue
        const rect = e.getBoundingClientRect()
        if (rect.width > 0 && rect.height > 20 && rect.right <= left) continue
        if (e.matches("[data-chat-hydration-skeleton], [data-testid=hydration-skeleton], #hydration-skeleton") && shown(e)) skeleton = true
        for (const n of e.childNodes) if (n.nodeType === 3 && n.data.trim() && shown(e)) { range.selectNodeContents(n); add(e, n.data.trim().slice(0, 40), range.getBoundingClientRect()) }
        if (e.matches("input, textarea, [role=switch], [role=checkbox], [role=combobox]") && shown(e)) add(e, "<" + (e.getAttribute("role") ?? e.localName) + ">", rect)
        if (e.shadowRoot) walk(e.shadowRoot)
        walk(e)
      }
    }
    walk(document.body)
    return { items: Object.fromEntries(items), skeleton }
  }
  window.__arm = (left, ms) => {
    performance.clearResourceTimings()
    const frames = [[0, look(left)]], ticks = []
    let start = null, dirty = false
    const seen = new WeakSet()
    const observer = new MutationObserver((list) => { dirty = true; for (const { addedNodes } of list) for (const n of addedNodes) if (n.nodeType === 1) join(n) })
    const join = (root) => {
      const own = root.shadowRoot ?? (root === document.body ? root : null)
      if (own && !seen.has(own)) { seen.add(own); observer.observe(own, { subtree: true, childList: true, characterData: true, attributes: true }) }
      for (const e of (root.shadowRoot ?? root).querySelectorAll("*")) if (e.shadowRoot) join(e)
    }
    join(document.body)
    addEventListener("pointerdown", () => { start = performance.now() }, { capture: true, once: true })
    const asked = performance.now()
    window.__seen = new Promise((done) => {
      const tick = () => {
        const now = performance.now()
        if (start !== null) {
          ticks.push(Math.round(now - start))
          if (dirty || now - start > ms) { dirty = false; frames.push([Math.round(now - start), look(left)]) }
        }
        if (start === null ? now - asked < 8000 : now - start < ms) return requestAnimationFrame(tick)
        observer.disconnect()
        const loads = performance.getEntriesByType("resource").filter((e) => e.startTime >= start).map((e) => [e.name.replace(/^https?:..[^/]+/, "").slice(0, 60), Math.round(e.startTime - start), Math.round(e.responseEnd - start)])
        done(start === null ? { error: "no press reached the page" } : { frames, loads, gap: Math.max(0, ...ticks.map((at, i) => at - (ticks[i - 1] ?? 0))) })
      }
      requestAnimationFrame(tick)
    })
    return true
  }
})()`

export const watch = async (side, left, ms, action) => {
  await side.evaluate(`window.__arm(${left}, ${ms})`)
  await action()
  const seen = await side.evaluate("window.__seen")
  if (seen.error) throw Error(seen.error)
  return seen
}

const samePlace = (a, b) => a === b || (!!a && !!b && a.split(",").every((n, i) => Math.abs(n - b.split(",")[i]) <= 1))

const clock = /\d{1,2}:\d{2}(\s?[AP]M)?/g
// The line on top of Usage says that it refreshes, then when it last did, in the same place.
const refreshing = "Refreshing usage..."
const timeless = (items) => Object.fromEntries(Object.entries(items).map(([name, place]) => [name.replace(clock, "time").replace(refreshing, "Last updated: time"), place]))

/** When the page came, and what of it came or moved later. A time of day that ticks on in place is no late part. */
export const arrival = ({ frames: seen }) => {
  const frames = seen.map(([at, look]) => [at, { ...look, items: timeless(look.items) }])
  const before = frames[0][1].items, last = frames.at(-1)[1].items
  const settled = (name) => frames[frames.findLastIndex(([, { items }]) => !samePlace(items[name], last[name])) + 1][0]
  const parts = Object.keys(last).filter((name) => before[name] !== last[name]).map((name) => [name, settled(name)])
  if (!parts.length) return null
  // A spinner or a line about loading counts too, though it is gone at the end.
  const first = frames.find(([, { items }]) => Object.keys(items).some((name) => items[name] !== before[name]))[0]
  return { first, last: Math.max(...parts.map(([, at]) => at)), late: parts.filter(([, at]) => at > first + 40).sort((a, b) => a[1] - b[1]) }
}
/** The app waits 250 ms at most for a page's requests. A page that waited that long for an answer still out shows without it by design. */
const outwaited = ({ loads }, { first }) => {
  const own = loads.filter(([name]) => name.startsWith("/api/")), from = Math.min(...own.map(([, start]) => start))
  return first - from >= 230 && own.some(([, start, end]) => start < first && end > first - 40)
}
const told = ({ first, last, late }) => `shows ${first} ms, whole ${last} ms, ${late.length} late: ${late.slice(0, 5).map(([name, at]) => `${name}@${at}`).join(" | ")}`

export const scenarios = [{
  name: "settings pages",
  height: 1500,
  run: async (side, { kind, note, shot, wait }) => {
    await side.waitText("Issues and PRs", { timeoutMs: 30_000 })
    await wait(4000)
    await side.evaluate(watcher)
    await side.click({ label: "Settings" })
    await side.wait({ sel: "input[placeholder='Search settings']" })
    await wait(2500)
    await shot("open")
    const [field] = await side.find({ sel: "input[placeholder='Search settings']" })
    const right = field.x + field.w + 14
    await side.press("Escape")
    await wait(1500)
    const opening = arrival(await watch(side, right, 2500, () => side.click({ label: "Settings" })))
    console.log(`${kind.padEnd(5)} opening: ${told(opening)}`)
    // The list is taller than the dialog: read what shows, then turn the wheel and read on.
    const listed = async () => (await side.texts()).filter(({ text, box, fontSize }) => box.x > field.x && box.x < right - 40 && box.y > field.y + 30 && fontSize === "13.5px" && !/^(beta|new)$/i.test(text))
    // About asks the internet for its release notes and versions, so those may come later, even while the next page is awaited.
    const done = new Set(), torn = opening.late.length ? [`opening (${told(opening)})`] : []
    for (let turn = 0; turn < 6; turn++) {
      const dialog = await side.evaluate(`(() => { let e = document.elementFromPoint(${right + 60}, ${field.y + 60}), box; for (; e; e = e.parentElement ?? e.getRootNode().host) { const r = e.getBoundingClientRect(); if (r.left > 20 && r.left <= ${field.x} && r.width > 500) box = r.bottom } return box ?? innerHeight })()`)
      const rows = (await listed()).filter(({ text, box }) => !done.has(text) && box.y + box.h < dialog - 30)
      for (const { text, box } of rows) {
        done.add(text)
        const seen = await watch(side, right, 1300, () => side.click({ x: box.x + 10, y: box.y + box.h / 2 }))
        if (text === "About") await wait(3000)
        const came = arrival(seen)
        const slow = came && came.late.length > 0 && outwaited(seen, came)
        if (slow) console.log(`${kind.padEnd(5)} ${text}: an answer took longer than the app waits, so its parts are not counted`)
        if (done.size > 1 && text !== "About" && !slow && (!came || came.late.length)) torn.push(`${text} (${came ? told(came) : "never came"})`)
        console.log(`${kind.padEnd(5)} first ${text}: ${came ? told(came) : "nothing changed"}; longest frame ${seen.gap}; requests ${seen.loads.length}: ${seen.loads.slice(0, 5).map((load) => load.join("-")).join(" ")}`)
      }
      if (rows.length === 0 && turn > 0) break
      await side.wheel({ x: field.x + 40, y: field.y + 200 }, { y: 900 })
      await wait(500)
    }
    // A page whose row the pointer rests on is built before the press. It has to come whole too.
    await side.wheel({ x: field.x + 40, y: field.y + 200 }, { y: -9000 })
    await wait(500)
    const rested = ["Chat", "Shortcuts", "Projects", "Sessions"]
    for (const name of rested) {
      const { box } = (await listed()).find(({ text }) => text === name)
      const point = { x: box.x + 10, y: box.y + box.h / 2 }
      const came = arrival(await watch(side, right, 1300, async () => {
        await side.page.mouse("mouseMoved", point)
        await wait(200)
        await side.click(point)
      }))
      if (!came || came.late.length) torn.push(`${name} after a rest (${came ? told(came) : "never came"})`)
      console.log(`${kind.padEnd(5)} rested ${name}: ${came ? told(came) : "nothing changed"}`)
    }
    note("rested", rested)
    note("pages", [...done])
    await shot("last")
    if (kind !== "react" && torn.length) throw Error(`These pages did not come whole: ${torn.join("; ")}`)
  },
}]
