// A finished subagent in the Work panel, its model's name longer than the row.
import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"

const TITLE = "Check the notes", MODEL = "Muse Spark 1.3 Contributor With A Name Longer Than The Row"

const call = async (state, path, body) => {
  const answer = await fetch(`http://127.0.0.1:${state.server}${path}`, {
    method: body ? "POST" : "GET",
    body: body && JSON.stringify(body),
    headers: { "content-type": "application/json", "x-opencode-directory": encodeURIComponent(state.project) },
  })
  const text = await answer.text()
  if (!answer.ok) throw new Error(`${path}: ${answer.status} ${text}`)
  return text ? JSON.parse(text).data : null
}

const setup = async ({ state }) => {
  const file = join(state.project, "opencode.json"), config = JSON.parse(readFileSync(file, "utf8"))
  config.provider.anthropic.models = { ...config.provider.anthropic.models, spark: { name: MODEL, tool_call: true } }
  writeFileSync(file, JSON.stringify(config))
  await call(state, "/api/config/reload", {})
  const { id } = await call(state, "/api/session", { parentID: state.sessions.main, title: TITLE, agent: "build", model: { providerID: "anthropic", id: "spark" }, location: { directory: state.project } })
  await call(state, `/api/session/${id}/prompt`, { text: "Write the verify notes file." })
  const finished = async () => (await call(state, `/api/session/${id}/message`)).some(({ type }) => type === "idle")
  for (const end = Date.now() + 60_000; !(await finished()); await new Promise((done) => setTimeout(done, 200))) if (Date.now() > end) throw new Error("The subagent did not finish")
}

export const scenarios = [{ name: "long model", width: 1500, setup, run: async (side, { note, shot, wait }) => {
  await side.waitText(TITLE, { timeoutMs: 30_000 })
  await wait(2_000)
  await side.away()
  const texts = (await side.texts()).filter(({ text, box }) => text.trim() && box.x > 840)
  const title = texts.find(({ text }) => text.trim() === TITLE).box
  const row = texts.filter(({ box }) => box.y > title.y - 4 && box.y < title.y + 40)
  const detail = (start) => row.find(({ text }) => start.test(text.trim())).box
  const agent = detail(/^build$/), model = detail(/Muse Spark/), elapsed = detail(/^\d+s$/)
  note("on one line", Math.abs(model.y - agent.y) < 1 && Math.abs(elapsed.y - agent.y) < 1)
  note("the model ends before the duration", model.x + model.w <= elapsed.x)
  await shot("row")
} }]
