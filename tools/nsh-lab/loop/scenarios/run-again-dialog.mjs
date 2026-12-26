const agent = { key: "a", label: "Agent a", phase: "Review", state: "completed", startedAt: 1000, endedAt: 5000, model: "lab/model-a", usage: { cost: 0.12, input: 1200, output: 300, reasoning: 0, cacheRead: 0, cacheWrite: 0 } }
const saved = { name: "review", path: ".openchamber/workflows/review.js", status: "same" }
const spec = {
  path: { type: "string", required: true, description: "The file to review" },
  depth: { type: "integer", description: "How many levels to follow" },
  mode: { type: "string", enum: ["quick", "full"] },
  deep: { type: "boolean", description: "Read the callers too" },
}
const setup = (args) => async ({ net, state }) => {
  const response = await fetch(`http://127.0.0.1:${state.server}/api/config/settings`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ agentWorkflowToolEnabled: true }) })
  if (!response.ok) throw Error(`settings: ${response.status}`)
  const run = { id: "one", version: 2, parentSessionId: state.sessions.main, directory: state.project, name: "Review of a change with a very long name", description: "Reviews the change", state: "completed", attempt: 1, createdAt: 1700000000000, startedAt: 1700000000000, endedAt: 1700000004000, currentPhase: null, phases: ["Review"], agents: [agent], steps: [], questions: [], logs: [] }
  await net.fault({ match: "/api/openchamber/workflows?", method: "GET", status: 200, body: { runs: [run] } })
  await net.fault({ match: "/api/openchamber/workflows/saved?", method: "GET", status: 200, body: { workflows: [{ name: "review", description: "Reviews the change", phases: ["Review"], path: saved.path, ...(args && { args }) }] } })
  await net.fault({ match: "/api/openchamber/workflows/one", method: "GET", status: 200, body: { runId: "one", logs: [], script: "return 1\n", args: { path: "src/retry.ts", depth: 2, mode: "quick", deep: true }, result: { verdict: "approved" }, saved } })
}
const show = (name, args, options) => ({
  name, theme: "dark", ...options, setup: setup(args),
  run: async (side, { note, shot, wait }) => {
    await side.still({ quiet: 1500, limit: 15000 })
    const open = (await side.controls()).map(({ label }) => label).find((label) => label?.startsWith("Open workspace panel"))
    if (open) await side.click({ label: open })
    await wait(2000)
    if (options.touch) await side.click({ label: "Workflows" })
    else {
      // The status column beside the chat has a Workflows section too; the panel's icon stands to the right of it.
      await side.wait({ label: "Workflows" })
      const icon = (await side.find({ label: "Workflows" })).reduce((right, item) => (item.cx > right.cx ? item : right))
      await side.click({ x: icon.cx, y: icon.cy })
    }
    await wait(3500)
    await side.click({ label: "Run again" }); await wait(1500)
    const texts = await side.texts()
    const title = texts.findLast(({ text }) => text.trim().startsWith("Run Review of a"))
    note("title", title && [title.box.x, title.box.y].map(Math.round))
    for (const start of ["It runs", "Its report", "path", "The file", "depth", "How many", "mode", "quick", "deep", "Read the callers", "Cancel"]) {
      const found = title && texts.filter(({ box }) => box.y > title.box.y && box.x >= title.box.x - 4).findLast(({ text }) => text.trim().startsWith(start))
      note(start, found ? [found.box.x - title.box.x, found.box.y - title.box.y].map(Math.round) : null)
    }
    await shot("dialog")
    await side.click({ text: "Cancel" }); await wait(700)
    note("closed", (await side.texts()).some(({ text }) => text.trim().startsWith("Its report")))
  },
})
const phone = { touch: true, width: 390, height: 844 }
export const scenarios = [show("phone", null, phone), show("phone form", spec, phone), show("small tablet form", spec, { touch: true, width: 744, height: 1133 }), show("tablet form", spec, { touch: true, width: 1024, height: 768 }), show("desktop form", spec, { width: 1454, height: 841 })]
