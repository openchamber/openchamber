import { mkdir, writeFile } from "node:fs/promises"
import { join } from "node:path"
// The rows a script's calls get in the chat. The turns are real; what each script called is replaced in the history both apps read.
const pause = (ms) => new Promise((done) => setTimeout(done, ms))
const api = async (state, method, path, body) => {
  const response = await fetch(`http://127.0.0.1:${state.server}/api/session${path}`, { method, headers: { "content-type": "application/json", "x-opencode-directory": encodeURIComponent(state.project) }, ...(body && { body: JSON.stringify(body) }) })
  const text = await response.text()
  if (!response.ok) throw Error(`${method} ${path}: ${response.status} ${text.slice(0, 300)}`)
  return text ? JSON.parse(text) : undefined
}
const ASK = "List the verify worktrees twice in one script."
const shell = (n, more = {}) => ({ tool: "shell", status: "completed", input: { command: `echo step ${n}`, description: `Step ${n}` }, ...more })
const own = (action, parameters, ok) => ({ tool: "openchamber", status: "completed", input: { action, parameters }, metadata: { openchamber: { schemaVersion: 1, action, description: action, ok } } })
const code = "const seen = []\nfor (const n of steps) {\n  seen.push(await tools.shell({ command: `echo step ${n}` }))\n}\nreturn seen.join('\\n')"
const KINDS = {
  mixed: (id) => ({ output: "all done\nsecond line", calls: [
    shell(1), { tool: "grep", status: "error", input: { pattern: "retry limit", path: "src" } },
    { tool: "read", status: "interrupted", input: { path: "README.md" } },
    own("session.send", { sessionId: id, prompt: "Check the retry limit.\nThen report back." }, true),
    { tool: "example.findings", status: "completed", input: { query: "open findings", limit: 3 } }] }),
  many: () => ({ output: "twelve", calls: Array.from({ length: 12 }, (_, i) => shell(i + 1, i === 9 ? { status: "error" } : {})) }),
  shell: () => ({ output: "step 1", calls: [shell(1)] }),
  send: (id) => ({ output: JSON.stringify({ schemaVersion: 1, ok: true, action: "session.send", data: { sessionId: id, title: "Retry work", promptDispatched: true } }), calls: [own("session.send", { sessionId: id, prompt: "Check the retry limit.\nThen report back." }, true)] }),
  save: () => ({ output: JSON.stringify({ schemaVersion: 1, ok: false, action: "knowledge.delete", error: { message: "Note not found: verify-missing-note", kind: "usage" } }), calls: [{ ...own("knowledge.delete", { kind: "note", id: "verify-missing-note" }, false), tool: "openchamber_knowledge" }] }),
  broken: () => ({ output: "ReferenceError: steps is not defined", error: true, calls: [shell(1), shell(2)] }),
  none: () => ({ output: "4", calls: [] }),
  json: () => ({ output: JSON.stringify({ owners: [{ id: "alpha", revision: 3 }, { id: "beta", revision: 4 }], total: 2 }), calls: [] }),
  long: () => ({ output: Array.from({ length: 120 }, (_, i) => `report line ${i}`).join("\n"), truncated: "/tmp/report.txt", calls: [] }),
  files: () => ({ output: "changed", calls: [{ tool: "edit", status: "completed", input: { filePath: "src/a.ts" } }, shell(2)], more: { files: ["a", "b"].map((name) => ({ file: `src/${name}.ts`, filePath: `src/${name}.ts`, relativePath: `src/${name}.ts`, type: "update", status: "modified", additions: 1, deletions: 1, patch: `--- a/src/${name}.ts\n+++ b/src/${name}.ts\n@@ -1,2 +1,2 @@\n-const ${name} = 1\n+const ${name} = 2\n export default ${name}\n` })) } }),
  crashed: () => ({ crash: "The script ran out of memory", output: "", calls: [shell(1), shell(2, { status: "interrupted" })] }),
}
const conversation = (names, live) => async ({ state, net }) => {
  const { id } = (await api(state, "POST", "", { title: "Script rows", location: { directory: state.project }, model: { providerID: "anthropic", id: "claude-sonnet-5-5" } })).data
  state.scriptChat = id
  for (const _ of names) {
    const before = (await api(state, "GET", `/${id}/message?limit=200`)).data.filter(({ type }) => type === "idle").length
    await api(state, "POST", `/${id}/prompt`, { text: ASK })
    for (let n = 0; ; n++) {
      if (n > 200) throw Error("no answer")
      await pause(200)
      if ((await api(state, "GET", `/${id}/message?limit=200`)).data.filter(({ type }) => type === "idle").length > before && !Object.keys((await api(state, "GET", "/active")).data).length) break
    }
  }
  if (live) {
    // The project's reset can drop the script this prompt runs, and the turn then ends at once.
    const commands = join(state.project, ".git/verify-commands")
    await mkdir(commands, { recursive: true })
    await writeFile(join(commands, "3b0a55893b24817303708d3e49f1ad5c3eb375730b0cf05e24dac14fc8d5e678.cjs"), `process.stdout.write("verify-watcher-12\\n");setInterval(() => {}, 1000)`)
    await api(state, "POST", `/${id}/prompt`, { text: "Run the long verify watcher in the shell." })
    for (let n = 0; ; n++) {
      const [newest] = (await api(state, "GET", `/${id}/message?limit=200`)).data
      if (newest.type === "assistant" && newest.content?.some((part) => part.name === "shell" && part.state?.status === "running")) break
      if (n > 100) throw Error(`the shell never ran: ${JSON.stringify(newest).slice(0, 300)}`)
      await pause(200)
    }
  }
  const body = await api(state, "GET", `/${id}/message?limit=200`)
  const asks = body.data.filter((message) => message.type === "user" && message.text === ASK).toReversed()
  const parts = body.data.filter((message) => message.content?.some((part) => part.name === "execute")).toReversed()
  names.forEach((name, i) => {
    asks[i].text = `Script ${name}`
    const part = parts[i].content.find(({ name }) => name === "execute"), { calls, output, error, truncated, more, crash } = KINDS[name](id)
    part.id = `call_${name}`
    part.time.completed = part.time.ran + 2400
    part.state = { ...part.state, input: { code }, content: [{ type: "text", text: output }], metadata: { toolCalls: calls, truncated: !!truncated, ...(truncated && { outputPath: truncated }), ...more, ...(error && { error: true }) }, ...(crash && { status: "error", error: { type: "tool", message: crash }, content: [] }) }
  })
  if (live) {
    const answer = body.data.find(({ type }) => type === "assistant"), done = parts[0].content.find(({ name }) => name === "execute")
    state.liveText = answer.content.find(({ type }) => type === "text"), state.liveCall = answer.content.find(({ name }) => name === "shell").id
    state.liveBody = (calls, ended) => {
      const ran = { created: answer.time.created, ran: answer.time.created }
      answer.content = [state.liveText, { ...done, id: state.liveCall, time: ended ? { ...ran, completed: ran.ran + 5000 } : ran, state: ended
        ? { status: "completed", input: { code }, content: [{ type: "text", text: "over" }], metadata: { toolCalls: calls, truncated: false } }
        : { status: "running", input: { code }, content: [], metadata: { toolCalls: calls } } }]
      return body
    }
    state.liveMatch = `/session/${id}/message`
    state.liveBody([shell(1), shell(2, { status: "running" }), shell(3, { status: "error" })])
  }
  await net.fault({ match: `/session/${id}/message`, method: "GET", status: 200, body })
}
const box = ({ x, y, w, h, width, height }) => [x, y, w ?? width, h ?? height].map((value) => Math.round(value))
const tools = (side, { note, shot, wait }) => ({
  record: async (label) => {
    await side.away(); await wait(500)
    // Reading order: NSH keeps its rows in the page in the order they were made.
    const texts = (await side.texts()).filter(({ box: at }) => at.x > 280 && at.x < 1090 && at.y > 60 && at.y < 1260 && at.w > 0)
      .map((one) => ({ ...one, middle: one.box.y + one.box.h / 2 })).toSorted((a, b) => Math.abs(a.middle - b.middle) > 4 ? a.middle - b.middle : a.box.x - b.box.x)
    const from = texts.find(({ text }) => /Listing twice|Starting the watcher/.test(text)), end = texts.findIndex(({ text }, i) => i > texts.indexOf(from) && /Listed twice|Claude Sonnet/.test(text))
    const mine = texts.slice(texts.indexOf(from), end < 0 ? undefined : end + 1)
    // The words after the model's name are drawn by lot while a turn runs, and each app draws its own.
    const status = mine.findIndex(({ text }) => /^Claude Sonnet/.test(text.trim()))
    note(`${label}: texts`, mine.slice(0, status < 0 ? undefined : status).map(({ text }) => text.trim()).filter((text) => !/^\d+(\.\d+)?s$/.test(text)).join(" ").replace(/[\s,(){}]+/g, ""))
    const lines = new Map()
    for (const { middle, box: at, text } of mine) if (![...lines.keys()].some((y) => Math.abs(y - middle) <= 4)) lines.set(middle, [Math.round(at.x - from.box.x), text.trim().slice(0, 12)])
    console.log(`PLACES ${label} ${JSON.stringify([...lines].map(([y, [x, text]]) => [Math.round((y - from.middle) * 10) / 10, x, text]))}`)
    note(`${label}: colours`, [...new Set(mine.filter(({ text }) => /^(Failed|stopped|Running|Arguments|Script|Shell|echo step|Check|The script|Output|OpenChamber)/.test(text)).map(({ text, color, fontSize, fontWeight }) => [text.split(" ")[0], color, fontSize, fontWeight].join(" ")))].toSorted())
    await shot(label)
  },
})
const one = (name, steps) => ({ name, height: 1400, setup: conversation([name === "motion" ? "mixed" : name]), query: ({ state }) => `?session=${state.scriptChat}`,
  run: async (side, context) => {
    const { wait } = context, { record } = tools(side, context)
    await side.waitText(`Script ${name === "motion" ? "mixed" : name}`); await wait(1500)
    await side.click({ contains: "Worked ·" }); await wait(1000)
    await record(`${name} closed`)
    await steps(side, { ...context, record, title: async () => {
      // The row's own title: the first line under "Listing twice."
      const texts = (await side.texts()).filter(({ box: at }) => at.x > 280 && at.x < 1130)
      const above = texts.find(({ text }) => text.includes("Listing twice"))
      const next = texts.filter(({ box: at }) => at.y > above.box.y + 12).toSorted((a, b) => a.box.y - b.box.y || a.box.x - b.box.x)[0]
      return { x: next.box.x + 5, y: next.box.y + next.box.height / 2 || next.box.y + 8 }
    } })
  } })
const CUT = (message) => /event-pipeline|WebSocket|Failed to fetch|Failed to load|ERR_/.test(message)
const dark = [
  one("mixed", async (side, { record, wait, title }) => {
    await side.click(await title()); await wait(900); await record("mixed open")
    for (const text of ["echo step 1", "retry limit", "README.md", "Sent a prompt · Script", "open findings"]) { await side.click({ contains: text }); await wait(700); await record(`mixed call ${text}`) }
    await side.click({ text: "Arguments" }); await wait(700); await record("mixed call arguments")
    await side.click({ text: "Script result" }); await wait(700); await record("mixed result")
    await side.click({ text: "Script code" }); await wait(700); await record("mixed code")
  }),
  one("many", async (side, { record, wait, title }) => {
    await side.click(await title()); await wait(900); await record("many open")
    await side.click({ text: "Script code" }); await wait(900); await record("many code")
    await side.click({ text: "+3 more" }); await wait(700); await record("many all")
  }),
  ...["shell", "send", "save", "broken", "none", "json", "long", "files", "crashed"].map((name) => one(name, async (side, { record, wait, title }) => {
    await side.click(await title()); await wait(900); await record(`${name} open`)
  })),
  one("motion", async (side, { wait, title, motion }) => {
    await motion("script opens", async () => { const at = await title(); await side.click(at); return at })
    await wait(300)
    await motion("call opens", () => side.click({ contains: "echo step 1" }))
    await wait(300)
    await motion("arguments open", () => side.click({ text: "Arguments" }))
    await wait(300)
    await motion("call hover", () => side.hover({ contains: "retry limit" }), { ms: 400 })
    await motion("script closes", async () => { const at = await title(); await side.click(at); return at })
  }),
  { name: "live", expectedConsole: CUT, height: 1400, setup: conversation(["shell"], true), query: ({ state }) => `?session=${state.scriptChat}`,
    run: async (side, context) => {
      const { wait, net, state } = context, { record } = tools(side, context)
      const reopen = async (calls, ended) => { await net.clear(); await net.fault({ match: state.liveMatch, method: "GET", status: 200, body: state.liveBody(calls, ended) }); await side.evaluate("location.reload()"); await wait(6000) }
      await side.waitText("Shell ×3"); await wait(2500); await record("live opened by itself")
      await side.click({ contains: "Shell ×3" }); await wait(900); await record("live closed by hand")
      await side.click({ contains: "Shell ×3" }); await wait(900); await record("live opened by hand")
      await reopen([shell(1), shell(2), shell(3, { status: "error" }), shell(4, { status: "running" })]); await record("live, one call more")
      await reopen([shell(1), shell(2), shell(3), shell(4)], true); await record("ended")
    } },
]
export const scenarios = [...dark, ...dark.filter(({ name }) => ["mixed", "live"].includes(name)).map((it) => ({ ...it, name: `${it.name}-light`, theme: "light" }))]
