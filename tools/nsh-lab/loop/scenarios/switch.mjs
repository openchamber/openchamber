// Going back to a chat opened a moment ago builds it again: whole, without a skeleton and where it was left.
// The word motion here makes the apps play one after the other, so one does not slow the other down.
import { readFileSync, writeFileSync } from "node:fs"
import { basename, join } from "node:path"
import process from "node:process"
import { arrival, watch, watcher } from "./whole.mjs"

const LEFT = 285, RIGHT = 1090, TOP = 50, BOTTOM = 960
// For the middle one of all returns, since a busy server delays single ones.
const LIMIT = 350
// Both apps keep the old chat and its figures this long. After that React too takes the figures' rows out of the status column.
const HOLD = 300
// React plays first and leaves how each of its first openings went, so ours is excused only where React waited as well.
const REACT = join(process.env.LOOP_WORK, "out", basename(import.meta.filename, ".mjs"), "react-openings.json")
const reactOpenings = () => { try { return JSON.parse(readFileSync(REACT, "utf8")) } catch { return {} } }
const inChat = (at) => { const [x, y] = at.split(",").map(Number); return x < RIGHT && y > TOP && y < BOTTOM }
const chatOnly = (seen) => ({
  ...seen,
  frames: seen.frames.map(([at, { items, skeleton }]) => [at, { skeleton, items: Object.fromEntries(Object.entries(items).filter(([, place]) => inChat(place))) }]),
})

async function chats(side, { state, wait }, most) {
  await side.waitText("Issues and PRs", { timeoutMs: 30_000 })
  await wait(4000)
  const api = async (path) => (await (await fetch(`http://127.0.0.1:${state.server}/api${path}`)).json()).data
  const ids = Object.values(state.sessions), rows = []
  for (const { id, title } of (await api("/session?limit=50")).filter((session) => ids.includes(session.id))) {
    const [row] = (await side.find({ contains: title.slice(0, 16) })).filter(({ cx }) => cx < 270)
    const said = (await api(`/session/${id}/message?limit=200`)).filter((message) => message.type === "user" && message.text).map((message) => message.text.replace(/[`*_]/g, "").trim().split("\n")[0].slice(0, 22))
    if (row && said.length && rows.length < most) rows.push({ title: title.slice(0, 20), row, said })
  }
  if (rows.length < 4) throw Error(`Only ${rows.length} chats to switch between`)
  return rows
}
// The status column stays and only its words change, as in React. Counts what was taken out of it from now on.
const countRemoved = `(() => {
  window.__removed = 0
  window.__removedParts = []
  window.__around = []
  const find = (root, id) => {
    for (const e of root.querySelectorAll("*")) {
      if (e.getAttribute("data-testid") === id) return e
      const inner = e.shadowRoot && find(e.shadowRoot, id)
      if (inner) return inner
    }
  }
  // React's has no name: the tallest part right of the chat around "Turn stats".
  const byWords = () => {
    let part = [...document.querySelectorAll("*")].findLast((e) => !e.children.length && e.textContent.trim() === "Turn stats")
    while (part?.parentElement && part.parentElement.getBoundingClientRect().left > ${RIGHT}) part = part.parentElement
    return part
  }
  const column = find(document, "shell-status-column") ?? byWords()
  // The buttons under the message field and the menu beside the title stay as well.
  for (const id of ["composer-form-footer", "shell-header"]) {
    const part = find(document, id)
    if (!part) window.__around.push("no " + id)
    else new MutationObserver((list) => { for (const { removedNodes } of list) for (const n of removedNodes) if (n.nodeType === 1 && (n.getAttribute("role") === "button" || n.querySelector('[role="button"]'))) window.__around.push(id + " " + (1 + n.querySelectorAll("*").length) + " " + (n.querySelector("[aria-label]") ?? n).getAttribute("aria-label") + " " + n.textContent.slice(0, 40)) }).observe(part, { subtree: true, childList: true })
  }
  if (column) new MutationObserver((list) => { for (const { removedNodes } of list) for (const n of removedNodes) if (n.nodeType === 1) { const size = 1 + n.querySelectorAll("*").length; window.__removed += size; window.__removedParts.push(size + " " + (n.getAttribute("data-testid") ?? n.localName) + " " + n.textContent.slice(0, 40)) } }).observe(column, { subtree: true, childList: true })
  window.__column = column
  return Boolean(column)
})()`
const presser = (side) => ({ row }) => side.click({ x: row.x + 30, y: row.cy })
const chatTexts = async (side) => (await side.texts()).filter(({ box }) => box.x > LEFT && box.x < RIGHT && box.y > TOP && box.y < BOTTOM)

export const scenarios = [{
  name: "back to a chat",
  height: 1100,
  run: async (side, { kind, state, note, shot, wait }) => {
    const rows = await chats(side, { state, wait }, 4), press = presser(side), texts = () => chatTexts(side)
    const wrong = [], drawn = [], times = []
    for (const row of rows) { await press(row); await wait(1500) }
    await side.evaluate(watcher)
    for (const round of [1, 2]) {
      for (const row of rows) {
        const seen = chatOnly(await watch(side, LEFT, 1300, () => press(row)))
        const came = arrival(seen)
        const empty = seen.frames.some(([, { items }]) => Object.keys(items).length === 0)
        const skeleton = seen.frames.some(([, frame]) => frame.skeleton)
        const now = (await texts()).map(({ text }) => text)
        const shown = rows.filter(({ said }) => said.some((line) => now.some((text) => text.includes(line)))).map(({ title }) => title)
        drawn.push(shown.join(" + ") || "none")
        console.log(`${kind.padEnd(5)} round ${round} ${row.title}: shows ${came?.first} ms, whole ${came?.last} ms, longest frame ${seen.gap}${skeleton ? ", skeleton" : ""}${empty ? ", empty" : ""}, late ${came?.late.slice(0, 5).map(([name, at]) => `${name}@${at}`).join(" | ") || "nothing"}`)
        if (shown.join() !== row.title) wrong.push(`${row.title} shows ${shown.join(" + ") || "no chat"}`)
        if (!came) wrong.push(`${row.title} never came`)
        if (came) times.push(came.first)
        if (came?.late.length) wrong.push(`${row.title} came in parts`)
        if (skeleton || empty) wrong.push(`${row.title} was ${skeleton ? "a skeleton" : "empty"} first`)
      }
    }
    const middle = times.sort((a, b) => a - b)[Math.floor(times.length / 2)]
    console.log(`${kind.padEnd(5)} middle return ${middle} ms`)
    if (middle > LIMIT) wrong.push(`the middle return took ${middle} ms`)
    note("chats", drawn)
    await press(rows[0]); await wait(700)
    await side.wheel({ x: 700, y: 500 }, { y: -500 }); await wait(800)
    const place = async () => (await texts()).filter(({ box }) => box.y > 100 && box.y < 800).map(({ text, box }) => `${text.slice(0, 30)}@${Math.round(box.y)}`)
    const left = await place()
    await press(rows[1]); await wait(700)
    await press(rows[0]); await wait(700)
    const found = await place()
    const kept = left.length === found.length && left.every((line, at) => line === found[at])
    note("place kept", kept)
    if (!kept) wrong.push(`${rows[0].title} lost its place: ${left[0]} became ${found[0]}`)
    await shot("back")
    if (kind !== "react" && wrong.length) throw Error(`Going back to a chat: ${wrong.join("; ")}`)
  },
}, {
  name: "a chat opened for the first time",
  height: 1100,
  run: async (side, { kind, state, note, shot, wait }) => {
    const rows = await chats(side, { state, wait }, 8), press = presser(side)
    await side.evaluate(watcher)
    const wrong = [], drawn = []
    const column = await side.evaluate(countRemoved)
    if (!column) wrong.push("no status column")
    const react = kind === "react" ? {} : reactOpenings(), skipped = []
    let removed = 0
    // The app starts with one of them open.
    const open = (await chatTexts(side)).map(({ text }) => text)
    const unread = rows.filter(({ said }) => !said.some((line) => open.some((text) => text.includes(line))))
    for (const row of unread) {
      await side.evaluate("window.__removed = 0")
      const seen = chatOnly(await watch(side, LEFT, 1300, () => press(row)))
      const came = arrival(seen)
      const skeleton = seen.frames.some(([, frame]) => frame.skeleton)
      const blank = seen.frames.findIndex(([, { items }]) => Object.keys(items).length === 0)
      const empty = blank < 0 ? 0 : (seen.frames.slice(blank).find(([, { items }]) => Object.keys(items).length > 0)?.[0] ?? 1300) - seen.frames[blank][0]
      const now = (await chatTexts(side)).map(({ text }) => text)
      const shown = row.said.some((line) => now.some((text) => text.includes(line)))
      drawn.push(`${row.title}: ${shown}`)
      console.log(`${kind.padEnd(5)} first ${row.title}: shows ${came?.first} ms, whole ${came?.last} ms, longest frame ${seen.gap}${skeleton ? ", skeleton" : ""}${empty ? `, empty for ${empty} ms from ${seen.frames[blank][0]}` : ""}, late ${came?.late.slice(0, 5).map(([name, at]) => `${name}@${at}`).join(" | ") || "nothing"}`)
      const taken = await side.evaluate("window.__removed"), beside = react[row.title]
      if (kind === "react") react[row.title] = { whole: came?.last ?? null, removed: taken }
      if (came?.last > HOLD && beside && (beside.whole > HOLD || beside.removed > 10)) skipped.push(`${row.title} (${came.last} ms, ${taken} removed; react ${beside.whole} ms, ${beside.removed} removed)`)
      else removed += taken
      if (!shown || !came) wrong.push(`${row.title} never came`)
      if (skeleton || empty) wrong.push(`${row.title} was ${skeleton ? "a skeleton" : `empty for ${empty} ms`} first`)
    }
    if (kind === "react") writeFileSync(REACT, JSON.stringify(react))
    else console.log(`${kind.padEnd(5)} status column not checked in ${skipped.length} of ${unread.length} openings, where React waited too${skipped.length ? `: ${skipped.join("; ")}` : ""}`)
    if (skipped.length > unread.length / 4) wrong.push(`${skipped.length} of ${unread.length} openings were too slow in both apps to check the status column, more than a quarter`)
    const beside = (await side.texts()).filter(({ box }) => box.x > RIGHT).map(({ text }) => text).join(" ")
    if (kind !== "react" && !(await side.evaluate("window.__column?.isConnected === true"))) wrong.push("the status column was replaced")
    if (!/Project/.test(beside) || !/Turn stats .*\d+(\.\d+)?s/.test(beside)) wrong.push(`the status column lacks its figures: ${beside.slice(0, 200)}`)
    console.log(`${kind.padEnd(5)} status column: ${removed} elements removed`)
    const around = await side.evaluate("window.__around")
    if (kind !== "react" && around.length) wrong.push(`buttons around the chat were built again: ${around.join(", ")}`)
    if (removed > 20) wrong.push(`the status column was built again, ${removed} elements removed: ${(await side.evaluate("window.__removedParts")).join(" | ")}`)
    note("chats", drawn)
    await shot("first")
    if (kind !== "react" && wrong.length) throw Error(`Opening a chat for the first time: ${wrong.join("; ")}`)
  },
}]
