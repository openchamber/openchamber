// The panels' frame and the phone's workspace drawer drawn as page DOM (`?page-dom=context`), against React; `engine` plays the same with the layer off.
import { execFileSync } from "node:child_process"
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
const { CdpClient } = await import(join(process.env.LOOP_REPO, "scripts/perf/cdp.mjs"))
const { Page } = await import(join(process.env.LOOP_REPO, "scripts/design/shots.mjs"))
const KIT = readFileSync(join(process.env.LOOP_REPO, "tools/nsh-lab/loop/page-kit.js"), "utf8")

const DEEP = `const all = (r) => [...r.querySelectorAll("*")].flatMap((e) => [e, ...(e.shadowRoot ? all(e.shadowRoot) : [])]);`
const MENU = `(() => { ${DEEP} return all(document).filter((e) => /^menuitem/.test(e.getAttribute("role") ?? "") && e.getClientRects().length && !e.closest("[inert]")).map((e) => (e.getAttribute("aria-label") || e.textContent).trim()) })()`
const FOCUSED = `(() => { let e = document.activeElement; while (e?.shadowRoot?.activeElement) e = e.shadowRoot.activeElement; return (e?.getAttribute("aria-label") || e?.tagName || "none").trim().toLowerCase() })()`
const PARTS = `(() => { ${DEEP} return all(document).filter((e) => e.closest?.(".pg")).length })()`
const LACKS = `[...(window.__pageLacks ?? []), ...Array.from(window.frames).flatMap((f) => { try { return [...(f.__pageLacks ?? [])] } catch { return [] } })]`
const FRAMES = `(() => { ${DEEP} return all(document).filter((e) => e.tagName === "IFRAME" && e.getBoundingClientRect().width > 100 && getComputedStyle(e).visibility === "visible").map((e) => { const r = e.getBoundingClientRect(); return [r.x, r.width].map((n) => Math.round(n / 4)) }) })()`

const setup = async ({ state }) => {
  mkdirSync(`${state.project}/notes`, { recursive: true })
  writeFileSync(`${state.project}/notes/one.md`, "# One\n\nFirst line\nSecond line\n")
  execFileSync("git", ["-C", state.project, "add", "notes/one.md"], { stdio: "pipe" })
}
// side.click counts every click as the first, and side.drag moves a mouse.
const doubleClick = async (side, point) => {
  for (const clickCount of [1, 2]) for (const [type, buttons] of [["mousePressed", 1], ["mouseReleased", 0]]) await side.page.client.send("Input.dispatchMouseEvent", { type, ...point, button: "left", buttons, clickCount })
}
const swipe = async (side, wait, { x, y }, by) => {
  const send = (type, touchPoints) => side.page.client.send("Input.dispatchTouchEvent", { type, touchPoints })
  await send("touchStart", [{ x, y }])
  for (let step = 1; step <= 10; step++) { await wait(20); await send("touchMove", [{ x: x + by * step / 10, y }]) }
  await send("touchEnd", []); await wait(1200)
}
const tools = (side, { note, wait, kind }, surface) => {
  const find = async (labelPrefix, from = 0) => (await side.find({ labelPrefix })).filter(({ x, w }) => x >= from && w > 0)[0]
  return {
    find,
    // RECORDED DIFFERENCE: with the layer off NSH leaves the focus on the rail's button. React and the page move it into the panel.
    focus: async (name) => { if (surface !== "none") note(name, await side.evaluate(FOCUSED)) },
    // React paints its terminal into a canvas, so only NSH's text can be read.
    typed: async (name, words) => { if (kind === "react") return; await side.waitText(words[0], { timeoutMs: 5000 }).catch(() => { throw Error(`${name}: no "${words[0]}" in the terminal`) }) },
    tap: async (label, from, options) => { const at = await find(label, from); if (!at) throw Error(`no "${label}"`); await side.click({ x: at.cx, y: at.cy }, options); await wait(1500); await side.still({ quiet: 400, limit: 6000 }) },
    box: async (name, label, from) => { const at = await find(label, from); note(name, at ? [at.x, at.y].map((n) => Math.round(n / 3)) : null) },
    drawn: async (name) => {
      if (kind === "react") return
      const parts = await side.evaluate(PARTS), lacks = await side.evaluate(LACKS)
      console.log(`${name}: ${parts} parts on the page, lacks ${JSON.stringify(lacks)}`)
      if ((parts > 60) !== surface.includes("context")) throw Error(`${parts} parts on the page with page-dom=${surface}`)
    },
    shows: async (name, words, from = 0) => { const all = (await side.texts()).filter(({ box }) => box.x >= from).map(({ text }) => text.trim()); note(name, words.filter((word) => all.some((text) => text.includes(word)))) },
  }
}
const ALL = "context,git,files,workflows,board"
const both = (name, run, more = {}) => [["page", "context"], ["all panels", ALL], ["with the sidebar", `shell,sidebar,${ALL}`], ["engine", "none"]].map(([by, surface]) => ({
  name: `${name} ${by}`, theme: "dark", width: 1454, height: 841, setup, expectedConsole: (text) => text.includes("cannot change to"), ...more,
  query: ({ sessions }) => `?session=${sessions.main}&page-dom=${surface}`,
  run: async (side, context) => { await side.waitText(more.waits ?? "Issues and PRs", { timeoutMs: 30_000 }); await context.wait(6000); await run(side, context, tools(side, context, surface)) },
}))
const RAIL = 1400, PANEL = 560
const THREE = "shell,sidebar,context"
const three = (name, prepare, run, session = "main") => [["shell sidebar context", THREE], ["engine", "none"]].map(([by, surface]) => ({
  name: `${name} ${by}`, theme: "dark", width: 1454, height: 841, setup: async (context) => { await prepare?.(context) }, expectedConsole: () => true,
  query: ({ sessions, state }) => `?session=${session === "main" ? sessions.main : state[session]}&page-dom=${surface}`,
  run: async (side, context) => { await side.waitText("Issues and PRs", { timeoutMs: 30_000 }); await context.wait(6000); await run(side, context, tools(side, context, surface), surface) },
}))
// React only covers a guest that is behind another panel, NSH hides it.
const ON_TOP = `(() => { let e = document.elementFromPoint(1090, 500); while (e?.shadowRoot) { const inner = e.shadowRoot.elementFromPoint(1090, 500); if (!inner || inner === e) break; e = inner } return e?.tagName === "IFRAME" })()`
const appears = async (side, wait, label) => { for (let i = 0; i < 100; i++) { if ((await side.find({ labelPrefix: label })).some(({ x, w }) => x >= RAIL && w > 0)) return; await wait(300) } throw Error(`no "${label}" on the rail`) }
const labelsOf = async (side, from, to, top) => (await side.controls()).filter(({ label, box }) => label && box.x >= from && box.x < to && box.y < top).sort((a, b) => a.box.x - b.box.x).map(({ label }) => label)
const REPO = "https://github.com/acme/app"
const model = { providerID: "anthropic", id: "claude-sonnet-5-5" }
const api = async (state, method, path, body) => {
  const response = await fetch(`http://127.0.0.1:${state.server}${path}`, { method, headers: { "content-type": "application/json", "x-opencode-directory": encodeURIComponent(state.project) }, ...(body && { body: JSON.stringify(body) }) })
  const text = await response.text()
  if (!response.ok) throw Error(`${method} ${path}: ${response.status} ${text.slice(0, 300)}`)
  return text ? JSON.parse(text) : undefined
}
const HOST = { provider: "github", instance: "github.com" }
const REMOTE = { displayUrl: `${REPO}.git`, fingerprint: "f".repeat(64) }
const user = { ...HOST, id: "7", username: "octo", name: "Octo" }
const account = { id: "cred", credentialId: "cred", credentialRevision: 1, providerUserId: "7", providerUserStatus: "available", user, current: true, source: "pat", status: "valid", usable: true }
const repository = { supported: true, repositoryId: "repo_c", configRevision: "cfg", bare: false, remotes: [{ name: "origin", fetch: REMOTE, push: REMOTE }] }
const binding = { repository, revision: 1, binding: { repositoryId: "repo_c", configRevision: "cfg", revision: 1, state: "bound", auxiliary: [], remotes: [], providers: [{ ...HOST, accountId: "cred", primaryRemote: "origin", readiness: "ready", endpoint: REMOTE, repository: { owner: "acme", name: "app" } }] } }
const capabilities = { identity: HOST, authentication: true, authenticationMethods: ["pat"], multipleAccounts: true, projects: true, issues: true, changeRequests: true, draftChangeRequests: true, draftConversion: true, mergeChangeRequests: true, mergeMethods: ["squash"], ci: true }
const BODY = "Keeps the actions visible.\n\n- one `code`\n- two\n\n```ts\nconst still = true\n```\n"
const item = { provider: "github", kind: "issue", number: 1, title: "Keep the header still", body: BODY, bodyTruncated: false, url: `${REPO}/issues/1`, state: "open", draft: false, author: { login: "octo" }, labels: [{ name: "bug", color: "d73a4a" }], commentCount: 0, createdAt: "2026-01-02T10:00:00Z", updatedAt: "2026-01-03T10:00:00Z", sourceRepo: { owner: "acme", repo: "app", source: "origin" } }
const tracker = async (net) => {
  const answer = (match, body) => net.fault({ match, status: 200, body })
  await answer("/api/source-control/repository-context", repository); await answer("/api/source-control/binding", binding); await answer("/api/source-control/instances", { instances: [HOST] })
  await answer("/api/source-control/github/auth/status", { ...HOST, status: "connected", connected: true, user, accounts: [account] }); await answer("/api/source-control/github/capabilities", capabilities)
  await answer("/api/source-control/github/references/detail", { connected: true, detail: { number: 1, body: BODY, writeAccess: true, branchWriteAccess: true, commentTotal: 0, comments: [], pull: null } })
  await answer("/api/source-control/github/references", { connected: true, repo: { owner: "acme", repo: "app", url: REPO }, items: [item], cursor: null, hasMore: false, total: 1 })
}
const chat = async (state, title, text, more = {}) => {
  const { id } = (await api(state, "POST", "/api/session", { title, location: { directory: state.project }, model, ...more })).data
  await api(state, "POST", `/api/session/${id}/prompt`, { text }); await quiet(state, id)
  return id
}
// Until the chat has a finished turn and starts no other.
const quiet = async (state, id) => {
  let last, same = 0
  for (let i = 0; i < 200 && same < 8; i++) { const all = (await api(state, "GET", `/api/session/${id}/message?limit=200`)).data; const now = JSON.stringify(all.map((m) => [m.id, m.type])); same = all[0]?.type === "idle" && now === last ? same + 1 : 0; last = now; await new Promise((r) => setTimeout(r, 400)) }
}
const guest = async (state) => {
  const dir = `${state.project}/../parity-desk`
  mkdirSync(`${dir}/panel`, { recursive: true })
  writeFileSync(`${dir}/package.json`, JSON.stringify({ name: "parity-desk", version: "1.0.0", private: true, openchamber: { apiVersion: 1, contributes: { panel: { id: "parity-desk", name: "Parity desk", icon: "task", entry: "panel/index.html" }, capabilities: [] } } }))
  writeFileSync(`${dir}/panel/index.html`, `<!doctype html><meta charset="utf-8"><style>html,body{margin:0;height:100%}body{background:#3a83;font:14px sans-serif}</style><button id="b" style="position:absolute;left:20px;top:20px;width:120px;height:40px">0 presses</button><script>let n=0;b.onclick=()=>{b.textContent=++n+" presses"}</script>`)
  await api(state, "POST", "/api/guests", { path: dir }).catch((e) => { if (!/already|taken/.test(e.message)) throw e })
}
const walkthrough = async (state, net, first) => {
  const source = { kind: "working-tree", scope: "all" }
  const now = await api(state, "GET", `/api/walkthrough?directory=${encodeURIComponent(state.project)}&source=${encodeURIComponent(JSON.stringify(source))}`)
  const stops = [...now.hunks].sort((x, y) => Number(y.path === first) - Number(x.path === first)).map((hunk, at) => ({ id: `s${at}`, title: `Stop ${at + 1}`, hunkIds: [hunk.id], importance: at ? "normal" : "critical", prose: `What **stop ${at + 1}** does with \`${hunk.path}\`.`, observations: at ? [] : [{ kind: "cost", note: "One more branch." }] }))
  const body = { ...now, walkthrough: { title: "Retries stop on cancel", focus: "Cancelled requests.", chapters: [{ id: "c1", title: "The retry loop", icon: "bug", blurb: "Why it kept going.", stops: stops.slice(0, 2) }, { id: "c2", title: "The rest", icon: "flask", blurb: "Tests and callers.", stops: stops.slice(2) }], routine: [] }, model, language: null, generatedAt: "2026-01-05T10:00:00Z", fromCache: true, isStale: false, missingHunkIds: [], staleStopIds: [], uncoveredHunkIds: [], generating: false }
  body.model = { providerID: "anthropic", modelID: "claude-sonnet-5-5" }
  await net.fault({ match: "/api/walkthrough/progress", method: "GET", status: 200, body: { stage: null } })
  await net.fault({ match: "/api/walkthrough?", method: "GET", status: 200, body })
}
// The second window is a page of its own, so it gets the driver's kit and a side of its own.
const popup = async (side, wait) => {
  const root = side.page.client, port = new URL(root.socket.url).port
  let found
  for (let i = 0; i < 50 && !found; i++) { found = (await root.send("Target.getTargets")).targetInfos.find(({ type, url }) => type === "page" && url.includes("contextWindow=")); if (!found) await wait(200) }
  if (!found) throw Error("no second window")
  const client = new CdpClient(`ws://127.0.0.1:${port}/devtools/page/${found.targetId}`); await client.connect()
  const page = new Page(client); for (const domain of ["Page", "Runtime", "Network"]) await client.send(`${domain}.enable`)
  await client.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 860, deviceScaleFactor: 1, mobile: false })
  await client.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: "dark" }] })
  const own = new side.constructor(page, side.kind)
  for (let i = 0; i < 100; i++) { await own.evaluate(KIT).catch(() => undefined); if (await own.evaluate("Boolean(window.__kit) && document.readyState === 'complete'").catch(() => false)) break; await wait(200) }
  return own
}

export const scenarios = [
  ...both("frame", async (side, { note, wait, shot }, { tap, box, find, focus, drawn, shows }) => {
    await tap("Git", RAIL); await wait(1500); await drawn("git")
    await box("opened", "Close panel", PANEL); await focus("focus after opening"); await shows("git", ["one.md", "Commit"], PANEL)
    const edge = (await side.find({ labelPrefix: "Close panel" })).find(({ x }) => x > PANEL) && { cx: 783, cy: 600 }
    await side.drag({ x: edge.cx, y: edge.cy }, { x: 90, ms: 400 }); await wait(900); await box("narrower by the mouse", "Stage all changes", PANEL)
    await tap("Expand panel", PANEL); await box("expanded", "Stage all changes"); await shot("expanded"); await tap("Collapse panel")
    await tap("Close panel", PANEL); await wait(600); note("closed", (await find("Close panel", PANEL)) === undefined); await shot("closed")
    await tap("Git", RAIL); await box("open again", "Stage all changes", PANEL); await shot("again")
  }),
  ...both("tabs", async (side, { note, wait, shot }, { tap, drawn, shows }) => {
    const strip = async (name) => note(name, (await side.controls()).filter(({ role, box }) => role === "tab" && box.x > PANEL && box.y < 100).sort((a, b) => a.box.x - b.box.x).map(({ label }) => label.split(":")[0]))
    await tap("Files", RAIL); await wait(1500); await drawn("files")
    for (const file of ["package.json", "README.md", "tsconfig.json"]) { const row = (await side.texts()).filter(({ text, box }) => text.trim() === file && box.x > 1150)[0].box; await doubleClick(side, { x: row.x + 10, y: row.y + 8 }); await wait(1500) }
    await strip("opened"); await shot("opened")
    if ((await side.controls()).filter(({ role, box }) => role === "tab" && box.x > PANEL && box.y < 100).length !== 3) throw Error("three files did not open three tabs")
    const tab = async (name) => (await side.controls()).find(({ label, role, box }) => role === "tab" && label.split(":")[0] === name && box.x > PANEL && box.y < 100)?.box
    const last = await tab("tsconfig.json")
    if (last) {
      await side.click({ x: last.x + 30, y: last.y + 15 }, { button: "right" }); await wait(700); note("the tab's menu", await side.evaluate(MENU)); await shot("menu")
      await side.press("Escape"); await wait(500); note("closed menu", await side.evaluate(MENU))
      await side.drag({ x: last.x + 30, y: last.y + 15 }, { x: -260, ms: 600 }); await wait(1000)
    }
    await strip("moved"); await shows("the editor", ["compilerOptions"], PANEL)
    await tap("Close tsconfig.json", PANEL).catch(() => note("close button", null)); await strip("one closed"); await shot("closed one")
  }),
  ...both("surfaces", async (side, { shot }, { tap, box, drawn, shows }) => {
    for (const [label, words] of [["Project knowledge", ["Notes", "Todo", "Plans"]], ["Context", ["Session Totals", "Last Assistant Message", "Raw Messages"]], ["Walkthrough", ["All uncommitted", "No walkthrough yet", "Generate walkthrough"]]]) {
      await tap(label, RAIL); await drawn(label); await box(`${label}: the panel`, "Close panel", PANEL); await shows(label, words, PANEL); await shot(label)
    }
  }),
  ...both("zones", async (side, { note, wait, shot }, { tap, box, drawn, shows, typed }) => {
    await tap("Terminal", RAIL); await wait(2500); await drawn("terminal")
    await side.type("echo first-$((1+1))"); await side.press("Enter"); await wait(1500); await typed("typed", ["first-2"])
    await tap("Terminal", RAIL, { button: "right" }); note("the rail's menu", await side.evaluate(MENU))
    await side.click({ text: "Move panel to the bottom" }); await wait(2500); await box("at the bottom", "Close panel"); await shot("bottom")
    // The shell draws its long prompt again at the new width, over the output line above it, in React too. The command stays.
    await typed("keeps its text", ["echo first-"])
    await side.click({ x: 700, y: 760 }); await side.type("echo second-$((2+2))"); await side.press("Enter"); await wait(1500); await typed("types there", ["second-4"])
    await tap("Git", RAIL); await wait(1500); await typed("both", ["second-4"]); await shows("both", ["one.md"]); await shot("both")
    await tap("Terminal", RAIL); await wait(1200); await box("closed below", "Close panel", PANEL); await shows("closed below: git", ["one.md"])
  }),
  ...both("browser", async (side, { note, wait, shot }, { tap, drawn }) => {
    await tap("Browser", RAIL); await wait(1500); await drawn("browser")
    await side.waitText("localhost:", { timeoutMs: 15_000 }); await wait(800)
    const server = (await side.texts()).filter(({ text, box }) => /^localhost:\d+$/.test(text.trim()) && box.x > PANEL)[0].box
    await side.click({ x: server.x - 120, y: server.y + server.h / 2 }); await wait(3500)
    note("a page", await side.evaluate(FRAMES)); await shot("page")
    await tap("Git", RAIL); note("behind another panel", await side.evaluate(FRAMES)); await tap("Browser", RAIL); await wait(1000); note("back", await side.evaluate(FRAMES))
  }),
  ...both("side chat", async (side, { note, wait, shot }, { drawn, shows, box }) => {
    const chat = (await side.texts()).find(({ text, box }) => box.x < 200 && text.includes("Sidebar: keep the scroll")).box
    await side.click({ x: chat.x + 30, y: chat.y + chat.h / 2 }, { button: "right" }); await wait(800); await side.click({ text: "Open in Side Panel" }); await wait(4000); await drawn("side chat")
    await box("its header", "Close panel", PANEL); await shot("open")
    await shows("its words", ["Sidebar: keep the scroll"], PANEL)
    // NSH has no message field here yet on either path; the piece "side-chat-composer" adds it.
    await side.click({ label: "Expand panel" }); await wait(1500); await shot("wide")
  }),
  ...three("walkthrough", ({ state, net }) => walkthrough(state, net), async (side, { note, shot, wait, kind }, { tap, drawn, shows }) => {
    await tap("Walkthrough", RAIL); await side.waitText("Stop 5", { timeoutMs: 15_000 }); await drawn("walkthrough")
    await shows("the walkthrough", ["Cancelled requests.", "Key change", "One more branch.", "Stop 5"], PANEL)
    // React gives the resize edge and the model button no label of their own.
    const header = await labelsOf(side, PANEL, RAIL, 70)
    note("header", header.filter((label) => label !== "Resize context panel" && label !== "Claude Sonnet 5.5"))
    // The engine's text stands one pixel lower than React's, all stops alike, so the first is taken with that pixel and the rest from it.
    const stops = async (name, top, from = -9999) => {
      const found = (await side.texts()).filter(({ text, box }) => /^Stop \d$/.test(text.trim()) && box.x > PANEL && box.y >= from), first = found[0]?.box.y
      note(name, found.map(({ text, box }) => [text.trim(), Math.round(box.y - first)])); note(`${name} from the top`, Math.abs(first - top) < 1.6 || first)
    }
    await stops("stops", 133); await shot("open")
    const code = async () => (await side.texts()).find(({ text, box }) => box.x > PANEL && text.trim() === "attempts")?.box.x ?? Number.NaN
    const start = await code(), second = (await side.texts()).find(({ text, box }) => text.trim() === "Stop 2" && box.x > PANEL).box
    await side.wheel({ x: 1000, y: 400 }, { x: 60 }); await wait(600); note("px the code goes sideways", Math.round(start - await code()))
    await side.wheel({ x: 1000, y: 400 }, { x: -600 }); await wait(600); note("and back", Math.abs(await code() - start) < 1)
    // Chrome runs without scrollbars here, so React's strip has no thumb to drag.
    if (kind !== "react") {
      await side.drag({ x: 900, y: second.y - 22 }, { x: 60, ms: 400 }); await wait(800); const dragged = await code()
      if (!(start - dragged > 1)) throw Error(`the strip did not move the code: ${start} to ${dragged}`)
      await shot("sideways"); await side.drag({ x: 960, y: second.y - 22 }, { x: -200, ms: 400 }); await wait(500)
    }
    // React draws no code above the view, so the strip of a stop above it is gone and that stop is shorter.
    await tap("Next step", PANEL); await stops("the next step", 97, 0); await shot("next")
  }),
  ...three("wide code", async ({ state, net }) => {
    writeFileSync(`${state.project}/src/api/a.ts`, `const wide = "${"漢字かな交じり文".repeat(5)}${"🙂👩‍💻 ok ".repeat(6)}END ⚠️❤️⚠️❤️"\n`); await walkthrough(state, net, "src/api/a.ts")
  }, async (side, { note, shot, wait, kind }, { tap }) => {
    await tap("Walkthrough", RAIL); await side.waitText("Stop 5", { timeoutMs: 15_000 }); await wait(600)
    const words = async () => (await side.texts()).filter(({ box }) => box.x + box.w > PANEL && box.y > 200 && box.y < 420)
    const line = (await words()).find(({ text }) => /\bconst\b/.test(text)); if (!line) throw Error("the wide line is not on screen")
    const row = async () => (await words()).filter(({ box }) => Math.abs(box.y - line.box.y) < 12)
    const right = async () => Math.max(...(await row()).map(({ box }) => box.x + box.w))
    const over = { x: 1000, y: line.box.y + 8 }, start = await right()
    await side.wheel(over, { x: 3000 }); await wait(900); const end = await right(), room = start - end; await shot("end")
    // React's scroll range is whole pixels, so the two can end a pixel apart.
    note("the line ends one column before the edge", Math.abs(end - 1395) <= 2 || end)
    await side.wheel(over, { x: -6000 }); await wait(900); note("back at its start", Math.abs(await right() - start) < 1)
    if (kind !== "react") {
      const second = (await side.texts()).find(({ text, box }) => text.trim() === "Stop 2" && box.x > PANEL).box
      await side.drag({ x: 850, y: second.y - 22 }, { x: 60, ms: 500 }); await wait(600)
      const went = start - await right(), width = 620, due = 60 * room / (width - width * width / (width + room))
      if (Math.abs(went - due) > 4) throw Error(`the thumb went 60 px, so the code should go ${due}, but went ${went}`)
      await shot("dragged")
    }
  }),
  ...three("guest", ({ state }) => guest(state), async (side, { note, shot, wait }, { tap, drawn }) => {
    await tap("Parity desk", RAIL); await wait(1500); await drawn("guest"); note("its page", await side.evaluate(FRAMES)); await shot("open")
    await tap("Git", RAIL); note("behind another panel", await side.evaluate(ON_TOP)); await tap("Parity desk", RAIL); await wait(800); note("back", await side.evaluate(ON_TOP))
  }),
  ...three("subagents", async ({ state }) => { await chat(state, "Verify helper", "Print the verify banner in the shell.", { parentID: state.sessions.main }); await quiet(state, state.sessions.main) }, async (side, { shot, wait }, { tap, drawn, shows }) => {
    await appears(side, wait, "Subagents"); await tap("Subagents", RAIL); await wait(1500); await drawn("subagents")
    await shows("the list", ["Verify helper", "1/1 finished", "Claude Sonnet 5.5"], 780); await shot("open")
  }),
  ...three("tracker", async ({ state, net }) => {
    await tracker(net)
    state.linked = await chat(state, "Linked chat", "Print the verify banner in the shell.", { metadata: { openchamber: { linked_issues: [{ id: `${REPO}/issues/1`, number: 1, title: item.title, url: item.url, kind: "issue", linkedAt: 1767348000000 }] } } })
  }, async (side, { note, shot, wait }, { tap, drawn, shows }) => {
    await side.waitText("Context sources", { timeoutMs: 15_000 }); await side.click({ text: "Context sources" }); await side.waitText(item.title, { timeoutMs: 8000 }); await wait(600); await shot("chat"); await side.click({ contains: item.title }); await wait(5000); await drawn("tracker")
    await shows("the issue", ["#1", "Open", "acme/app", item.title, "octo", "bug", "Keeps the actions visible."], 780); await shot("issue")
    if (!(await side.texts()).some(({ text, box }) => box.x > 780 && text.includes("Keeps the actions visible."))) throw Error("the issue did not open in the panel")
    await tap("Close panel", PANEL); note("closed", (await side.texts()).some(({ text, box }) => box.x > 780 && text.includes("Keeps the actions visible.")))
  }, "linked"),
  ...three("window", null, async (side, { note, shot, wait }, { tap, drawn, box, shows }, surface) => {
    await tap("Git", RAIL); await drawn("git")
    await side.evaluate(`(() => { const open = window.open; window.open = (url, ...rest) => open.call(window, url + "&page-dom=${surface}", ...rest) })()`)
    await tap("Open the panel in its own window", PANEL); const own = await popup(side, wait); await own.waitText("retry.ts", { timeoutMs: 40_000 }); await wait(4000)
    note("the chat's rail", (await labelsOf(side, RAIL, 9999, 9999)).sort()); note("the panel left the chat", (await labelsOf(side, PANEL, RAIL, 70)).includes("Close panel"))
    await shows("the session card", ["Turn stats", "Prompt cache"], PANEL); await shot("chat")
    note("the window's rail", (await labelsOf(own, 1220, 9999, 9999)).sort())
    const words = (await own.texts()).map(({ text }) => text.trim()); note("the window", ["AI Review", "Publish", "abort.test.ts", "client.ts", "retry.ts", "Revert all", "Commit"].filter((word) => words.includes(word)))
    note("the window's errors", own.errors.length + own.exceptions.length)
    const back = (await own.find({ labelPrefix: "Return the panel" }))[0]; await own.click({ x: back.cx, y: back.cy }); await wait(4000)
    await box("back in the chat", "Close panel", PANEL); await shows("back: git", ["Commit", "Revert all"], PANEL); await shot("returned")
  }),
  ...both("drags", async (side, { note, wait, shot }, { find, tap, box, shows }) => {
    await tap("Git", RAIL); await wait(1000); const top = await find("Close panel", PANEL)
    await side.drag({ x: 1015, y: top.cy }, { x: -425, y: 660, ms: 700 }); await wait(2000); await box("the header dropped", "Close panel"); await box("its content", "Stage all changes"); await shot("dropped")
    await shows("git", ["one.md", "Commit"])
  }),
  ...both("drawer", async (side, { note, wait, shot }, { tap, box, drawn, shows }) => {
    await tap("Open workspace panel"); await wait(1200); await drawn("drawer"); await box("open", "Close"); await shot("open")
    for (const name of ["Files", "Terminal", "Git"]) { await tap(name); await wait(1500); await box(`${name}: the tab`, name) }
    await shows("git", ["Staged", "Commit"]); await tap("Close"); await wait(800); note("closed", (await side.find({ label: "Close" })).filter(({ x }) => x >= 0 && x < 390).length)
    await tap("Open workspace panel"); await wait(1000); await shows("again", ["Staged", "Commit"])
    const open = async () => (await side.find({ label: "Close" })).filter(({ x }) => x >= 0 && x < 390).length
    await swipe(side, wait, { x: 6, y: 420 }, 40); note("a short swipe leaves it", await open())
    await swipe(side, wait, { x: 200, y: 420 }, 150); note("a swipe from the middle leaves it", await open())
    await swipe(side, wait, { x: 6, y: 420 }, 220); note("closed by a swipe", await open()); if (await open()) throw Error("the swipe did not close the drawer")
    await tap("Open workspace panel"); await side.press("Escape"); await wait(1200); note("closed by Escape", (await side.find({ label: "Close" })).filter(({ x }) => x >= 0 && x < 390).length); await shot("end")
  }, { width: 390, height: 844, touch: true, waits: "3m 14s" }),
]
