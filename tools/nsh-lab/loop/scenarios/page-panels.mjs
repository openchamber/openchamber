// Panels drawn as page DOM (`?page-dom=git` and so on), each with its toolbar in a header that the engine draws: the same rows at the same places as in React.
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
const ROOTS = `(()=>{let parts=0;const walk=(n)=>{for(const e of n.querySelectorAll("*")){if(e.classList?.contains("pg"))parts+=e.querySelectorAll("*").length;if(e.shadowRoot)walk(e.shadowRoot)}};walk(document);return parts})()`
const LACKS = `JSON.stringify([...new Set(Array.from(window.frames).concat(window).flatMap((f) => { try { return [...(f.__pageLacks ?? [])] } catch { return [] } }))])`

const panel = (surface, open, steps) => ({
  // The app opens on a new chat and deletes its folder when another one opens, perhaps while it still reads it.
  expectedConsole: (text) => text.includes("cannot change to"),
  name: surface, theme: "dark", width: 1454, height: 841, setup, query: () => `?page-dom=${surface}`,
  run: async (side, { note, shot, wait, kind }) => {
    await side.still({ quiet: 1500, limit: 15000 })
    const chat = (await side.texts()).find(({ text, box }) => box.x < 200 && text.startsWith("Повтор"))
    await side.click({ x: chat.box.x + 20, y: chat.box.y + 8 }); await wait(3000)
    await open(side)
    for (const [name, act, words] of steps) {
      await act?.(side); await wait(3000)
      if (kind !== "react") {
        const parts = await side.evaluate(ROOTS)
        console.log(`${surface}, ${name}: ${parts} parts on the page, lacks ${await side.evaluate(LACKS)}`)
        if (!parts) throw Error("The panel is not page DOM")
      }
      const texts = await side.texts()
      for (const word of words) {
        const found = texts.findLast(({ text, box }) => text.trim() === word && (surface === "board" || box.x > 780))
        note(`${name}: ${word}`, found ? [found.box.x, found.box.y].map((at) => Math.round(at / 2)) : null)
      }
      if (surface === "git") note(`${name}: file icons`, (await side.find({ sel: kind === "react" ? "svg.block.flex-shrink-0:has(use)" : ".pg-i>img" })).filter(({ x }) => x > 780).map(({ x, y, w, h }) => [x, y, w, h].map(Math.round)))
      await shot(name)
    }
  },
})
const rail = (label) => async (side) => {
  const [button] = (await side.find({ labelPrefix: label })).sort((a, b) => b.x - a.x)
  await side.click({ x: button.x + button.w / 2, y: button.y + button.h / 2 })
}
export const scenarios = [
  panel("workflows", rail("Workflows"), [["result", null, ["review"]], ["progress", (side) => side.click({ label: "Progress" }), ["review", "Review", "Agent a", "Tokens 1.5K"]]]),
  panel("git", rail("Git"), [["rows", null, ["Publish", "Staged", "one.md", "client.ts", "retry.ts", "Revert all", "Commit"]], ["diff", (side) => side.click({ text: "one.md" }), ["# One", "Second line", "client.ts"]]]),
  panel("board", (side) => side.click({ text: "Issues and PRs" }), [["no remote", null, ["relay-desk", "Open settings"]]]),
]
