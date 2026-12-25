const agent = { key: "a", label: "Agent a", phase: "Review", state: "completed", startedAt: 1000, endedAt: 5000, model: "lab/model-a", usage: { cost: 0.12, input: 1200, output: 300, reasoning: 0, cacheRead: 0, cacheWrite: 0 } }
const webhook = {
  provider: "github", relayUrl: "https://relay.example.com/hooks/abc", directPath: "/api/openchamber/webhooks/abc", secret: "0123456789abcdef", secretFromService: false, readOnly: true, github: null, blocked: false, relayError: null,
  log: [{ at: 1700000000000, outcome: "started", event: "pull_request.opened", deliveryId: "d1", runId: "one" }],
}
const flow = {
  name: "review", description: "Reviews the change and reports what to fix", phases: ["Read", "Review"], path: ".openchamber/workflows/review.js",
  args: { path: { type: "string", required: true, description: "The file to review" } },
  triggers: [{ cron: "0 9 * * 1-5", timezone: "Europe/Kyiv", nextFireAt: null }, { webhook: "github", events: ["pull_request.opened"], readOnly: true }],
  approval: "outdated", fingerprint: "f1", webhook,
}
const run = (id, state, directory, session) => ({ id, version: 2, parentSessionId: session, directory, name: "review", description: "Reviews the change", state, attempt: 1, createdAt: 1700000000000, startedAt: 1700000000000, endedAt: 1700000004000, currentPhase: null, phases: ["Review"], agents: [agent], steps: [], questions: [], logs: [], ...(state === "failed" && { error: "The model did not answer" }) })
const setup = async ({ net, state }) => {
  const response = await fetch(`http://127.0.0.1:${state.server}/api/config/settings`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ agentWorkflowToolEnabled: true }) })
  if (!response.ok) throw Error(`settings: ${response.status}`)
  await net.fault({ match: "/api/openchamber/workflows?", method: "GET", status: 200, body: { runs: [run("one", "completed", state.project, state.sessions.main), run("two", "failed", state.project, state.sessions.main)] } })
  await net.fault({ match: "/api/openchamber/workflows/saved?", method: "GET", status: 200, body: { workflows: [flow] } })
}
const READ = `(() => { const out = []; const up = (n) => n.assignedSlot ?? n.parentNode ?? n.host
  const walk = (root) => { for (const el of root.querySelectorAll("*")) { if (el.shadowRoot) walk(el.shadowRoot)
    if (["STYLE", "SCRIPT", "TITLE"].includes(el.tagName)) continue
    for (const node of el.childNodes) { if (node.nodeType !== 3 || !node.data.trim()) continue
      const range = document.createRange(); range.selectNodeContents(node); const r = range.getBoundingClientRect()
      if (r.width < 2 || r.height < 2) continue
      let hidden = false; for (let n = el; n; n = up(n)) if (n.nodeType === 1 && (getComputedStyle(n).opacity === "0" || getComputedStyle(n).visibility === "hidden")) hidden = true
      if (!hidden) out.push({ text: node.data.trim(), size: getComputedStyle(el).fontSize, x: Math.round(r.x), mid: Math.round(r.y + r.height / 2) }) } } }
  walk(document); return out })()`
const WANT = {
  saved: ["Reviews the", "Starts by", "Off", "The workflow", "Runs", "Failed", "Script", ".openchamber", "Phases", "Address", "Secret", "https://relay", "Every"],
  form: ["What should", "How it", "Start", "Manually", "On a", "Who", "Written"],
}
const tell = async (side, note, name) => {
  const rows = await side.evaluate(READ)
  for (const start of WANT[name]) {
    const row = rows.findLast(({ text }) => text.startsWith(start))
    note(`${name}: ${start}`, row ? [row.size, row.x, row.mid] : null)
  }
}
const FIELDS = `(() => { const out = []; const walk = (root) => { for (const el of root.querySelectorAll("*")) { if (el.shadowRoot) walk(el.shadowRoot)
  if (el.tagName === "TEXTAREA" || el.isContentEditable) { const text = (el.value ?? el.textContent).trim(); if (text) out.push(text) } } }; walk(document); return [...new Set(out)] })()`
const show = (name, options) => ({
  name, theme: "dark", ...options, setup,
  run: async (side, { note, shot, wait }) => {
    await side.still({ quiet: 1500, limit: 15000 })
    const open = (await side.controls()).map(({ label }) => label).find((label) => label?.startsWith("Open workspace panel"))
    if (open) await side.click({ label: open })
    await wait(2000)
    await side.wait({ label: "Workflows" }, { timeoutMs: 20_000 })
    const { box } = (await side.controls()).filter(({ label }) => label === "Workflows").sort((a, b) => b.box.x - a.box.x)[0]
    await side.click({ x: box.x + box.w / 2, y: box.y + box.h / 2 }); await wait(3500); await shot("run")
    const back = async () => {
      const label = (await side.controls()).map((control) => control.label).findLast((name) => /back|all workflows/i.test(name ?? ""))
      if (label) { await side.click({ label }); await wait(1500) }
    }
    await back(); await shot("list")
    const row = (await side.texts()).findLast(({ text }) => text.trim().startsWith("Reviews the change and"))
    if (!row) throw Error("The saved workflow is not in the list")
    await side.click({ x: row.box.x + 20, y: row.box.y + 8 }); await wait(2000); await tell(side, note, "saved"); await shot("saved")
    await back()
    await side.click({ text: "New" }); await wait(1500); await tell(side, note, "form"); await shot("form")
    await side.type("task"); await wait(500)
    note("form: typed without a press", (await side.evaluate(FIELDS)).includes("task"))
    if (options.touch) return
    const chat = (await side.texts()).find(({ text, box }) => box.x < 200 && text.startsWith("Flaky test"))
    if (!chat) throw Error("The other chat is not in the sidebar")
    await side.click({ x: chat.box.x + 20, y: chat.box.y + 8 }); await wait(3000)
    await side.type("more"); await wait(500)
    note("form: after another chat", await side.evaluate(FIELDS)); await shot("switched")
  },
})
export const scenarios = [show("phone", { touch: true, width: 390, height: 844 }), show("tablet", { touch: true, width: 1024, height: 768 }), show("desktop", { width: 1454, height: 841 })]
