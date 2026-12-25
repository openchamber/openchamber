import { execFileSync } from "node:child_process"
import { mkdirSync } from "node:fs"
import { join } from "node:path"

const ANSWER = "пауза між повторами"
const DRAFT = "typed before the reload"
const REPLY_END = "restored from the saved return address"

const api = async (state, method, path, body, directory = state.project) => {
  const response = await fetch(`http://127.0.0.1:${state.server}/api/session${path}`, {
    method, headers: { "content-type": "application/json", "x-opencode-directory": encodeURIComponent(directory) }, ...(body && { body: JSON.stringify(body) }),
  })
  const text = await response.text()
  if (!response.ok) throw Error(`${method} ${path}: ${response.status} ${text.slice(0, 200)}`)
  return text ? JSON.parse(text).data : undefined
}
const watchPlaces = `(() => {
  if (window !== window.top) return
  const seen = window.__places = { chat: [], field: [], rows: {}, moved: [] }
  const all = (root, out) => { for (const e of root.querySelectorAll("*")) { out.push(e); if (e.shadowRoot) all(e.shadowRoot, out) } return out }
  const shown = (e) => { for (let n = e; n; n = n.parentElement ?? n.getRootNode().host ?? null) { const s = getComputedStyle(n); if (s.opacity === "0" || s.visibility === "hidden" || s.display === "none") return false } return true }
  const text = (e) => [...e.childNodes].filter((n) => n.nodeType === 3).map((n) => n.data.trim()).join("")
  const add = (list, box) => { const next = box.map(Math.round).join(); if (list.at(-1) !== next) list.push(next) }
  const look = () => {
    if (document.body) for (const e of all(document.body, [])) {
      const b = e.getBoundingClientRect()
      if (!b.width || !b.height) continue
      const own = text(e)
      if (own.includes(${JSON.stringify(ANSWER)}) && shown(e)) add(seen.chat, [b.left, b.width])
      else if (e.matches("textarea, [contenteditable=true], [role=textbox]") && b.left > 330 && seen.chat.length && shown(e)) add(seen.field, [b.left, b.width])
      else if (own.length > 6 && b.left > 4 && b.right < 330 && b.top > 60 && shown(e)) {
        const top = Math.round(b.top)
        if (seen.chat.length && seen.rows[own] !== undefined && Math.abs(seen.rows[own] - top) > 1) seen.moved.push([own, seen.rows[own], top])
        seen.rows[own] = top
      }
    }
    requestAnimationFrame(look)
  }
  requestAnimationFrame(look)
})()`

const selected = (side) => side.evaluate(`new URLSearchParams(location.search).get("session")`)

export const scenarios = [{
  name: "start without jumps",
  run: async (side, { kind, note, shot, wait }) => {
    await side.waitText(ANSWER)
    const { client } = side.page
    await client.send("Page.addScriptToEvaluateOnNewDocument", { source: watchPlaces })
    const places = () => side.evaluate("window.__old ? null : window.__places ?? null").catch(() => null)
    let shown
    // The first reload is slower and hides a late column: the chat comes after it.
    for (const start of ["first", "second"]) {
      await side.evaluate("window.__old = true")
      await client.send("Page.reload")
      for (const deadline = Date.now() + 30_000; Date.now() < deadline && !(await places())?.chat.length;) await wait(50)
      if (start === "second") await shot("chat first")
      await wait(6000)
      shown = await places()
      if (!shown?.chat.length) throw Error(`the chat never showed after the ${start} reload`)
      const { chat, field, moved } = shown
      if (kind !== "react" && (chat.length > 1 || field.length > 1 || moved.length > 0)) throw Error(`the page jumped after the ${start} reload: ${JSON.stringify({ chat, field, moved: moved.slice(0, 5) })}`)
    }
    const { chat, rows } = shown
    note("the chat shows", chat.length > 0)
    note("the sidebar fills", Object.keys(rows).length > 3)
    await shot("filled")
  },
}, {
  name: "start at a linked message",
  height: 560,
  setup: async ({ state }) => {
    const messages = await api(state, "GET", `/${state.sessions.main}/message?limit=200&order=asc`)
    const first = messages.find((message) => message.type === "user")
    state.linked = { id: first.id, text: first.text.slice(0, 40) }
  },
  query: ({ state }) => `?session=${state.sessions.main}&message=${state.linked.id}`,
  run: async (side, { state, note, shot, wait }) => {
    await side.waitText(state.linked.text)
    await wait(3000)
    const [row] = await side.find({ contains: state.linked.text })
    note("the linked message is in view", Boolean(row) && row.cy > 0 && row.cy < 280)
    note("the same chat stays open", await selected(side) === state.sessions.main)
    await shot("linked")
  },
}, {
  name: "start in a chat of another folder",
  setup: async ({ state }) => {
    const directory = join(state.project, "..", "elsewhere")
    mkdirSync(directory, { recursive: true })
    execFileSync("git", ["init", "-q"], { cwd: directory })
    const { id } = await api(state, "POST", "", { title: "Elsewhere", location: { directory } }, directory)
    await api(state, "POST", `/${id}/prompt`, { text: "Prompt in another folder" }, directory)
    for (const deadline = Date.now() + 90_000; ;) {
      const messages = await api(state, "GET", `/${id}/message?limit=5&order=desc`, undefined, directory)
      if (messages.some((message) => message.type === "assistant" && message.time.completed)) break
      if (Date.now() > deadline) throw Error("the reply in the other folder never ended")
      await new Promise((done) => setTimeout(done, 500))
    }
    Object.assign(state, { elsewhere: id, elsewhereDirectory: directory })
  },
  query: ({ state }) => `?session=${state.elsewhere}`,
  run: async (side, { state, net, note, shot, wait }) => {
    await side.waitText(REPLY_END)
    const readsGit = async () => (await net.log()).map(([, , url]) => new URL(url, "http://page"))
      .some((url) => url.pathname === "/api/git/status" && url.searchParams.get("directory")?.endsWith("/elsewhere"))
    const deadline = Date.now() + 20_000
    while (!await readsGit() && Date.now() < deadline) await wait(200)
    note("Git is read in the chat's own folder", await readsGit())
    note("the same chat stays open", await selected(side) === state.elsewhere)
    await shot("elsewhere")
  },
}, {
  name: "start behind the sign-in",
  expectedConsole: () => true,
  setup: async ({ net }) => {
    await net.fault({ match: "/auth/session", status: 401, body: { authenticated: false, locked: true } })
    await net.fault({ match: "/api/", status: 401, body: { error: "UI authentication required" } })
  },
  run: async (side, { state, net, note, shot, wait }) => {
    await side.wait({ sel: "input[type=password]" })
    await wait(2500)
    note("nothing of the chat shows", !(await side.text()).includes(ANSWER))
    await shot("locked")
    await net.clear()
    await net.fault({ match: "/auth/session", method: "POST", status: 200, body: { authenticated: true } })
    await side.click({ sel: "input[type=password]" })
    await side.type("secret")
    const [field] = await side.find({ sel: "input[type=password]" })
    await side.click({ x: 871, y: field.cy })
    const answered = await side.waitText(ANSWER).then(() => true, () => false)
    note("the chat opens after signing in", answered)
    note("the same chat stays open", await selected(side) === state.sessions.main)
    await shot("signed in")
  },
}, {
  name: "leave and come back",
  // Both come from the cut below, when it hits a request that is under way.
  expectedConsole: (line) => /^\[event-pipeline\] stream failed|^Failed to load commands: .*transport failure/.test(line),
  run: async (side, { state, net, note, shot, wait }) => {
    await side.waitText(ANSWER)
    await wait(5000)
    const { client } = side.page
    const field = (await side.find({ sel: "textarea, [contenteditable=true], [role=textbox]" })).find(({ cx }) => cx > 330)
    await side.click({ x: field.cx, y: field.cy })
    await side.type(DRAFT)
    // Redrawing the page being left as offline makes the next one wait. Its last changes are counted for the next page.
    await side.evaluate(`(() => {
      let leaving = false, changes = 0
      new MutationObserver((list) => { if (leaving) changes += list.length }).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true })
      addEventListener("pagehide", () => { leaving = true }, { capture: true })
      document.addEventListener("visibilitychange", () => Promise.resolve().then(() => sessionStorage.setItem("changes", String(changes))))
    })()`)
    await client.send("Page.reload")
    await wait(1000)
    await side.waitText(ANSWER)
    const changes = Number(await side.evaluate(`sessionStorage.getItem("changes") ?? "NaN"`))
    if (!(changes < 200)) throw Error(`the page was redrawn while it was left: ${changes} changes`)
    note("the typed text is kept", await side.waitText(DRAFT).then(() => true, () => false))
    await shot("reloaded")
    const address = await side.evaluate("location.href")
    await client.send("Page.navigate", { url: new URL("/health", address).href })
    await wait(500)
    await side.evaluate("history.back()").catch(() => undefined)
    await side.waitText(ANSWER)
    note("the same chat is back", await side.evaluate("location.href") === address)
    await wait(3000)
    const { count } = await net.cut(3)
    note("the connection was cut", count > 0)
    await api(state, "POST", `/${state.sessions.main}/prompt`, { text: "Prompt while offline" })
    note("the reply sent meanwhile arrives", await side.waitText(REPLY_END, { timeoutMs: 60_000 }).then(() => true, () => false))
    await shot("reconnected")
  },
}]
