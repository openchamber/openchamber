// Panels drawn as page DOM (`?page-dom=git` and so on), each with its toolbar in a header that the engine draws: the same rows,
// menus and dialogs at the same places as in React, and each of them once. On the phone the same panels in the workspace drawer.
import { execFileSync } from "node:child_process"
import { mkdirSync, writeFileSync } from "node:fs"

const agent = { key: "a", label: "Agent a", phase: "Review", state: "completed", startedAt: 1000, endedAt: 5000, model: "lab/model-a", usage: { cost: 0.12, input: 1200, output: 300, reasoning: 0, cacheRead: 0, cacheWrite: 0 } }
const setup = async ({ net, state }) => {
  mkdirSync(`${state.project}/notes`, { recursive: true })
  writeFileSync(`${state.project}/notes/one.md`, "# One\n\nFirst line\nSecond line\n")
  execFileSync("git", ["-C", state.project, "add", "notes/one.md"], { stdio: "pipe" })
  const response = await fetch(`http://127.0.0.1:${state.server}/api/config/settings`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ agentWorkflowToolEnabled: true }) })
  if (!response.ok) throw Error(`settings: ${response.status}`)
  const run = { id: "one", version: 2, parentSessionId: state.sessions.main, directory: state.project, name: "review", description: "Reviews the change", state: "completed", attempt: 1, createdAt: 1700000000000, startedAt: 1700000000000, endedAt: 1700000004000, currentPhase: null, phases: ["Review"], agents: [agent], steps: [], questions: [], logs: [] }
  await net.fault({ match: "/api/openchamber/workflows?", method: "GET", status: 200, body: { runs: [run] } })
  await net.fault({ match: "/api/openchamber/workflows/saved?", method: "GET", status: 200, body: { workflows: [] } })
}
const withTable = async (tools) => {
  await setup(tools)
  writeFileSync(`${tools.state.project}/notes/table.csv`, "City,People\nLviv,717\nKyiv,2952\n")
}
const ROOTS = `(()=>{let parts=0;const walk=(n)=>{for(const e of n.querySelectorAll("*")){if(e.classList?.contains("pg"))parts+=e.querySelectorAll("*").length;if(e.shadowRoot)walk(e.shadowRoot)}};walk(document);return parts})()`
const LACKS = `JSON.stringify([...new Set(Array.from(window.frames).concat(window).flatMap((f) => { try { return [...(f.__pageLacks ?? [])] } catch { return [] } }))])`

// Where React has the texts that NSH draws up to 2 px away, because it rounds the size of a text differently. Such a place is noted as React's.
const ROUNDED = [[850, 51], [1047, 87], [1047, 115], [435, 278], [491, 327], [42, 116], [66, 65], [830, 159], [877, 159], [830, 186], [877, 213]]
const placeOf = ({ x, y }) => ROUNDED.find(([left, top]) => Math.abs(left - x) <= 2 && Math.abs(top - y) <= 2) ?? [Math.round(x), Math.round(y)]
const need = (name, word, found) => { if (!found && !name.endsWith("closed")) throw Error(`${name}: no "${word}"`) }
const DEEP = `const all = (r) => [...r.querySelectorAll("*")].flatMap((e) => [e, ...(e.shadowRoot ? all(e.shadowRoot) : [])]); const paint = document.createElement("canvas").getContext("2d"); const rgb = (color) => { paint.clearRect(0, 0, 1, 1); paint.fillStyle = color; paint.fillRect(0, 0, 1, 1); return [...paint.getImageData(0, 0, 1, 1).data] }; const box = (e) => { const r = e.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map(Math.round) }; const shown = (e) => e.getClientRects().length && !e.closest("[inert]");`
// Each row of an open menu: its texts' sizes and its icons' colors.
const ROWS = `(() => { ${DEEP} return all(document).filter((e) => e.getAttribute("role") === "menuitem" && shown(e)).map((row) => ({
  texts: [row, ...all(row)].filter((e) => [...e.childNodes].some((n) => n.nodeType === 3 && n.data.trim())).map((e) => parseFloat(getComputedStyle(e).fontSize)),
  icons: all(row).filter((e) => e.matches("svg:not(.pg *), .pg-i")).map((e) => rgb(getComputedStyle(e).color)) })) })()`
// The close button in a dialog's corner. A dialog also has "Close" at its bottom, and the phone's panel has one at the window's top.
const CLOSE = `(() => { ${DEEP} return all(document).filter((e) => shown(e) && (e.dataset.slot === "dialog-close" || e.getAttribute("aria-label") === "Close")).map(box).filter(([, y]) => y > 100).sort((a, b) => a[1] - b[1])[0] })()`
const looks = async (side, note, name) => {
  if (["identity menu", "row menu"].includes(name)) note(`${name}: sizes and colors`, await side.evaluate(ROWS))
  if (name.endsWith(" dialog")) note(`${name}: close button`, await side.evaluate(CLOSE))
}

const openMenu = (label, from = 780) => async (side) => {
  const [target] = (await side.find({ labelPrefix: label })).filter(({ x }) => x > from)
  await side.click({ x: target.x + target.w / 2, y: target.y + target.h / 2 })
}
const rowMenu = (text) => async (side) => {
  const { box } = (await side.texts()).findLast(({ text: is, box }) => is.trim() === text && box.x > 780)
  await side.click({ x: box.x + 10, y: box.y + box.h / 2 }, { button: "right" })
}
const escape = (side) => side.press("Escape")
const once = async (side, note, name, words) => {
  const texts = await side.texts()
  for (const word of words) {
    const found = texts.filter(({ text }) => text.trim() === word)
    need(name, word, found.length)
    note(`${name}: ${word}`, found.map(({ box }) => placeOf(box)))
  }
}

const panel = (surface, open, steps) => ({
  // The app opens on a new chat and deletes its folder when another one opens, perhaps while it still reads it.
  expectedConsole: (text) => text.includes("cannot change to"),
  name: surface, theme: "dark", width: 1454, height: 841, setup: surface === "files" ? withTable : setup, query: () => `?page-dom=${surface}`,
  run: async (side, { note, shot, wait, kind }) => {
    await side.still({ quiet: 1500, limit: 15000 })
    const chat = (await side.texts()).find(({ text, box }) => box.x < 200 && text.startsWith("Повтор"))
    await side.click({ x: chat.box.x + 20, y: chat.box.y + 8 }); await wait(3000)
    await open(side)
    for (const [name, act, words, anywhere] of steps) {
      await act?.(side); await wait(3000)
      if (kind !== "react") {
        const parts = await side.evaluate(ROOTS)
        const lacks = await side.evaluate(LACKS)
        console.log(`${surface}, ${name}: ${parts} parts on the page, lacks ${lacks}`)
        if (lacks !== "[]") throw Error(`The page has no ${lacks}`)
        if (!parts) throw Error("The panel is not page DOM")
      }
      const texts = await side.texts()
      if (anywhere) await once(side, note, name, words)
      else for (const word of words) {
        const found = texts.findLast(({ text, box }) => text.trim() === word && (surface === "board" || box.x > 780))
        need(name, word, found)
        note(`${name}: ${word}`, found ? placeOf(found.box) : null)
      }
      if (surface === "git") note(`${name}: file icons`, (await side.find({ sel: kind === "react" ? "svg.block.flex-shrink-0:has(use)" : ".pg-i>img" })).filter(({ x }) => x > 780).map(({ x, y, w, h }) => [x, y, w, h].map(Math.round)))
      await looks(side, note, name)
      await shot(name)
    }
  },
})
const rail = (label) => async (side) => {
  const [button] = (await side.find({ labelPrefix: label })).sort((a, b) => b.x - a.x)
  await side.click({ x: button.x + button.w / 2, y: button.y + button.h / 2 })
}
// On the phone a held finger opens a row's menu.
const phone = (surface, tab, steps) => ({
  expectedConsole: (text) => text.includes("cannot change to"),
  name: `phone ${surface}`, theme: "dark", touch: true, width: 390, height: 844, setup, query: ({ sessions }) => `?session=${sessions.main}&page-dom=${surface}`,
  run: async (side, { note, shot, wait, kind }) => {
    await side.still({ quiet: 1500, limit: 15000 })
    const labels = async (is) => (await side.controls()).map(({ label }) => label ?? "").find((label) => is.test(label))
    await side.click({ label: await labels(/^Open workspace panel/) }); await wait(2500)
    await side.click({ label: await labels(new RegExp(`^${tab}(,|$)`)) }); await wait(3500)
    for (const [name, act, words] of steps) {
      await act?.(side); await wait(2500)
      if (kind !== "react") {
        const parts = await side.evaluate(ROOTS)
        const lacks = await side.evaluate(LACKS)
        console.log(`phone ${surface}, ${name}: ${parts} parts on the page, lacks ${lacks}`)
        if (lacks !== "[]") throw Error(`The page has no ${lacks}`)
        if (!parts) throw Error("The panel is not page DOM")
      }
      await once(side, note, name, words)
      await looks(side, note, name)
      await shot(name)
    }
  },
})
export const scenarios = [
  panel("workflows", rail("Workflows"), [["result", null, ["review"]], ["progress", (side) => side.click({ label: "Progress" }), ["review", "Review", "Agent a", "Tokens 1.5K"]]]),
  panel("git", rail("Git"), [["rows", null, ["Publish", "Staged", "one.md", "client.ts", "retry.ts", "Revert all", "Commit"]], ["diff", (side) => side.click({ text: "one.md" }), ["# One", "Second line", "client.ts"]],
    ["views menu", openMenu("Repository views"), ["Stashes", "Update branch"], true],
    ["stashes", (side) => side.click({ text: "Stashes" }), ["Stashes"], true],
    ["stashes closed", escape, ["Stashes"], true],
    ["identity menu", openMenu("Git identity"), ["Configure repository"], true],
    ["repository dialog", (side) => side.click({ text: "Configure repository" }), ["Configure repository"], true],
    ["repository dialog closed", escape, ["Configure repository"], true]]),
  panel("files", rail("Files"), [["rows", null, ["notes", "src", "package.json"]],
    ["folder open", (side) => side.click({ text: "notes" }), ["notes", "one.md", "src"]],
    ["row menu", rowMenu("one.md"), ["Rename", "Copy Path", "Delete"], true],
    ["rename", (side) => side.click({ text: "Rename" }), ["Rename", "Rename one.md", "Cancel", "Confirm"], true],
    ["rename closed", escape, ["Rename", "Cancel", "one.md"], true],
    ["file", (side) => side.click({ text: "one.md" }), ["notes", "one.md", "src"]],
    ["table", (side) => side.click({ text: "table.csv" }), ["City", "People", "Lviv", "2952"]]]),
  panel("board", (side) => side.click({ text: "Issues and PRs" }), [["no remote", null, ["relay-desk", "Open settings"]]]),
  phone("git", "Git", [["rows", null, ["one.md", "client.ts"]],
    ["identity menu", openMenu("Git identity", 0), ["Configure repository"]],
    ["repository dialog", (side) => side.click({ text: "Configure repository" }), ["Configure repository"]]]),
  phone("files", "Files", [["rows", null, ["notes", "src", "package.json"]], ["folder open", (side) => side.click({ text: "notes" }), ["notes", "one.md"]]]),
  phone("workflows", "Workflows", [["result", null, ["review"]]]),
]
