// Where the lines of a reply stand: quotes and alerts at its start, in its middle and at its end, and disclosures.
// The room between two lines is compared in steps of 3 px: NSH and React round a line to different pixels.
import { createServer } from "node:http"
import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"

const REPLIES = {
  quotes: "> opening quote\n\nafter opening\n\n> middle quote\n\nafter middle\n\n> outer quote\n>\n> > inner quote\n>\n> back outside\n\nbefore closing\n\n> closing quote",
  alerts: "> [!NOTE]\n> opening alert\n\nafter opening\n\n> [!WARNING]\n> middle alert\n>\n> second line\n\nagain line\n\n> [!WARNING]\n> outer line\n>\n> > inner line\n\nbefore closing\n\n> [!TIP]\n> closing alert",
  disclosures: "before closed\n\n<details><summary>closed words</summary>\n\nhidden words\n\n</details>\n\nafter closed\n\n<details open>\n<summary>open words</summary>\n\nshown words\n\n- item line\n\n</details>\n\n<details><summary>more words</summary>\n\nhidden too\n\n</details>\n\nlast line",
}
const TAGS = {
  "tags in lines": "Line one<br>line two\n\nPress <kbd>Ctrl</kbd> and <b>bold **md** words</b> with H<sub>2</sub>O\n\n- item <i>one</i>\n\n| a | b |\n|---|---|\n| x<br>y | <b>z</b> |\n\n<!-- note --> tail <!-- c --> end\n\nlast line",
  "tags as blocks": "before\n\n<div align=\"center\">\n\nmiddle **strong**\n\n</div>\n\nbetween\n\n<p>\nraw line\nsecond raw\n</p>\n\nafter raw\n\n<!-- hidden note -->\n\nafter note\n\n<img src=\"x.png\" alt=\"pic\">\n\nlast line",
  "tags in disclosures": "before\n\n<details open><summary>sum **b** <b>t</b></summary>\nbody **tight** <b>raw</b>\n</details>\n\n<details open>\n<summary>outer</summary>\n\nshown <kbd>K</kbd>\n\n<details open><summary>inner</summary>\n\n- deep\n\n</details>\n\n</details>\n\n> quoted\n>\n> <details open><summary>in quote</summary>\n>\n> inside **q**\n>\n> </details>\n\n- list\n\n  <details open><summary>in list</summary>\n\n  inside l\n\n  </details>\n\nplain\n\n<details><p>no summary</p></details>\n\n<details open><summary><h3>Title</h3></summary>\n\nfirst fold\n\n</details>\n<details open><summary>second</summary>\n\nsecond fold\n\n</details>\n\nStep <details open><summary>more</summary>same line</details>\n\nlast line",
}
const model = () => new Promise((ready) => {
  const server = createServer(async (request, response) => {
    let body = ""
    for await (const chunk of request) body += chunk
    if (!body) { response.writeHead(404); response.end(); return }
    const asked = JSON.parse(body).messages.filter(({ role }) => role === "user").map(({ content }) => JSON.stringify(content)).at(-1)?.match(/Show ([\w ]+)/)?.[1]
    const send = (choice) => response.write(`data: ${JSON.stringify({ id: "say", object: "chat.completion.chunk", choices: [{ index: 0, ...choice }] })}\n\n`)
    response.writeHead(200, { "content-type": "text/event-stream" })
    send({ delta: { role: "assistant", content: REPLIES[asked] ?? TAGS[asked] ?? "Title" } }); send({ delta: {}, finish_reason: "stop" }); response.end("data: [DONE]\n\n")
  })
  server.unref(); server.listen(0, "127.0.0.1", () => ready(server.address().port))
})
const api = async (state, path, body, directory) => {
  const response = await fetch(`http://127.0.0.1:${state.server}${path}`, { method: "POST", headers: { "Content-Type": "application/json", "x-opencode-directory": directory }, body: JSON.stringify(body) })
  const text = await response.text(); if (!response.ok) throw Error(`${path}: ${response.status} ${text}`)
  const value = text ? JSON.parse(text) : {}; return value.data ?? value
}
const setup = (name) => async ({ state }) => {
  const directory = join(state.project, "spacing"); mkdirSync(directory, { recursive: true })
  writeFileSync(join(directory, "opencode.json"), JSON.stringify({ provider: { say: { npm: "@ai-sdk/openai-compatible", options: { baseURL: `http://127.0.0.1:${await model()}/v1`, apiKey: "unused" }, models: { say: { name: "Says" } } } } }))
  const { id } = await api(state, "/api/session", { title: `Spacing ${name}`, location: { directory }, model: { providerID: "say", id: "say" } }, directory)
  state.spacingChat = id
  for (const text of [`Show ${name}`, "Next question"]) { await api(state, `/api/session/${id}/prompt`, { text }, directory); await new Promise((done) => setTimeout(done, 3000)) }
}
const MARKS = /opening|middle|quote|outside|closing|closed|words|item|line|Note|Warning|Tip|Next question/
const lines = async (side) => {
  const texts = (await side.texts()).filter(({ text, box }) => box.x > 290 && box.y > 45 && box.h > 4 && !text.includes("hidden") && MARKS.test(text)).map(({ text, box }) => ({ text: text.trim(), x: Math.round(box.x), y: box.y + box.h / 2 })).sort((a, b) => a.y - b.y)
  const last = texts.findLast(({ text }) => text === "Next question"), start = texts.findIndex(({ text }) => /opening|before closed/.test(text))
  const shown = texts.slice(start, texts.indexOf(last) + 1)
  return shown.map(({ text, x, y }, i) => `${text === "Next question" ? text : `${text} at ${x}`}, ${i ? Math.round((y - shown[i - 1].y) / 3) : 0} down`)
}
const words = async (side) => {
  const rows = []
  const texts = (await side.texts()).filter(({ box }) => box.x > 290 && box.x < 1000 && box.y > 45 && box.h > 4).sort((a, b) => a.box.y + a.box.h / 2 - b.box.y - b.box.h / 2)
  for (const { text, box } of texts) {
    const y = box.y + box.h / 2, row = rows.at(-1)
    if (row && y - row.y < 5) row.texts.push({ text, x: box.x }); else rows.push({ y, texts: [{ text, x: box.x }] })
  }
  const lines = rows.map(({ texts }) => texts.sort((a, b) => a.x - b.x).map(({ text }) => text).join("").replace(/[\s•]/g, ""))
  return lines.slice(lines.findIndex((line) => /^(Lineone|before)/.test(line)), lines.indexOf("lastline") + 1)
}
const tags = Object.keys(TAGS).map((name) => ({ name, theme: "dark", height: 1500, setup: setup(name), query: ({ state }) => `?session=${state.spacingChat}`, run: async (side, { note, shot, wait }) => {
  await side.waitText("Next question", { timeoutMs: 60_000 }); await wait(4000)
  note("words", await words(side)); await shot(name)
} }))
export const scenarios = Object.keys(REPLIES).map((name) => ({ name, theme: name === "alerts" ? "light" : "dark", height: 1100, setup: setup(name), query: ({ state }) => `?session=${state.spacingChat}`, run: async (side, { note, shot, wait }) => {
  await side.waitText("Next question", { timeoutMs: 60_000 }); await wait(4000)
  note("lines", await lines(side)); await shot(name)
  if (name !== "disclosures") return
  const place = async (words) => (await side.texts()).find(({ text, box }) => text.trim() === words && box.y > 45 && box.h > 4)?.box
  const summary = await place("closed words")
  await side.click({ x: summary.x + 5, y: summary.y + 5 }); await wait(700)
  const open = await place("closed words"), body = await place("hidden words")
  note("opened", Math.round((body.y - open.y) / 3)); await shot("opened")
} })).concat(tags)
