// A page the agent left for a later answer: it can be answered, and it shows an answer another window gave while this one was away.
import assert from "node:assert/strict"

const CALL = "call_later_page"
const page = async (net, state) => {
  const match = `/session/${state.sessions.main}/message`
  const answer = await fetch(`http://127.0.0.1:${state.server}/api${match}`)
  const body = await answer.json()
  const message = body.data.find((item) => item.type === "assistant" && item.content?.some(({ type }) => type === "tool"))
  assert(message, "a reply with a tool call")
  const tool = message.content.find(({ type }) => type === "tool")
  message.content.push({ ...tool, id: CALL, name: "openchamber_render", state: {
    status: "completed", content: [{ type: "text", text: "Shown" }], metadata: { openchamber: { ok: true } },
    input: { action: "render.page", parameters: { title: "Release day", answerLater: true, html: "<p>Which day should the release go out?</p>" } },
  } })
  await net.fault({ match, method: "GET", status: 200, body })
}
const later = (net, state, revision, rest) => net.fault({ match: "/api/openchamber/render/later", status: 200, body: { revision, pages: [{ sessionID: state.sessions.main, callID: CALL, ...rest }] } })
const shown = (side, text) => side.waitText(text, { timeoutMs: 15_000 }).then(() => true, () => false)

export const scenarios = [{
  name: "page answered later",
  expectedConsole: (message) => /stream failed|Failed to (load|fetch)|transport failure|couldn't reach the server|network error/.test(message),
  setup: async ({ net, state }) => { await page(net, state); await later(net, state, 1, { status: "open" }) },
  run: async (side, { state, net, note, shot, wait }) => {
    await side.waitText("виправ у retry.ts")
    note("can be answered", await shown(side, "Add a note"))
    await wait(1500)
    await shot("open")
    await net.clear()
    await page(net, state)
    await later(net, state, 2, { status: "answered", summary: "Friday it is" })
    await net.cut(2)
    note("answer from another window", await shown(side, "Friday it is"))
    await shot("answered")
  },
}]
