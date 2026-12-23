// Rewinds a conversation, with and without its files, and undoes it, reading the project's files at every step.
import { createHash } from "node:crypto"
import { appendFileSync, existsSync, readFileSync, readdirSync } from "node:fs"
import { join } from "node:path"

const FIRST = "Print the verify banner in the shell.", NOTES = "Write the verify notes file.", LOCALES = "Add a locale file for each language we ship."
const ASK = "Ask a subagent about the TypeScript bump."
const FIELD = { react: { sel: ".cm-content" }, nsh: { sel: "textarea, [data-testid=composer-input], [role=textbox][contenteditable], [contenteditable=plaintext-only]" } }
const CHOICE = { files: "Rewind conversation and files", conversation: "Rewind conversation only" }
const pause = (ms) => new Promise((done) => setTimeout(done, ms))

const api = async (state, method, path, body) => {
  const response = await fetch(`http://127.0.0.1:${state.server}/api/session${path}`, {
    method, headers: { "content-type": "application/json", "x-opencode-directory": encodeURIComponent(state.project) },
    ...(body && { body: JSON.stringify(body) }),
  })
  const text = await response.text()
  if (!response.ok) throw Error(`${method} ${path}: ${response.status} ${text.slice(0, 200)}`)
  return text ? JSON.parse(text).data : undefined
}
const messages = (state, id) => api(state, "GET", `/${id}/message`)
const promptId = async (state, id, text) => (await messages(state, id)).find((message) => message.type === "user" && message.text === text).id

/** Sends a prompt and waits until no session has worked for a second and a half: a subagent reports back in a turn of its own. */
const send = async (state, id, text) => {
  const idle = async () => (await messages(state, id)).filter((message) => message.type === "idle").length
  const before = await idle(), deadline = Date.now() + 60_000
  await api(state, "POST", `/${id}/prompt`, { text })
  for (let quiet = 0; quiet < 5;) {
    if (Date.now() > deadline) throw Error(`No answer to: ${text}`)
    await pause(300)
    const active = await api(state, "GET", "/active")
    quiet = Object.keys(active).length === 0 && await idle() > before ? quiet + 1 : 0
  }
}

const setup = (subagent) => async ({ state }) => {
  const model = { providerID: "anthropic", id: "claude-sonnet-5-5" }
  const id = state.rewindSession = (await api(state, "POST", "", { title: "Rewind files", location: { directory: state.project }, model })).id
  state.rewindChild = null
  if (!subagent) { for (const text of [FIRST, NOTES, LOCALES]) await send(state, id, text); return }
  await send(state, id, ASK)
  const { data } = await (await fetch(`http://127.0.0.1:${state.server}/api/session?parentID=${id}`, { headers: { "x-opencode-directory": encodeURIComponent(state.project) } })).json()
  if (data.length !== 1) throw Error(`${data.length} subagents`)
  state.rewindChild = data[0].id
  await send(state, state.rewindChild, NOTES)
  await send(state, id, LOCALES)
}

const scenario = (name, play, { subagent = false } = {}) => ({
  name, ...(subagent && { height: 1100 }), setup: setup(subagent), query: ({ state }) => `?session=${state.rewindSession}`,
  run: async (side, context) => {
    const { state, kind, note, shot, wait } = context, id = state.rewindSession
    const files = () => {
      const notes = join(state.project, "notes/verify-notes.md"), locales = join(state.project, "src/locales")
      const names = existsSync(locales) ? readdirSync(locales).sort() : [], hash = createHash("sha256")
      for (const file of names) hash.update(file).update(readFileSync(join(locales, file)))
      return { notes: existsSync(notes) ? readFileSync(notes, "utf8") : null, locales: names.length, hash: hash.digest("hex").slice(0, 12) }
    }
    const staged = async (session = id) => {
      const { revert } = await api(state, "GET", `/${session}`)
      if (!revert) return null
      const at = (await messages(state, session)).find((message) => message.id === revert.messageID)
      return { at: at?.text ?? "another message", conversationOnly: revert.partID === "openchamber:conversation-revert:v1" }
    }
    const field = FIELD[kind === "react" ? "react" : "nsh"]
    const composer = () => side.evaluate(`(()=>{const e=window.__kit.find(${JSON.stringify(field)}).at(-1);const v=e?.cmView?.view??e?.cmTile?.view;return v?v.state.doc.toString():(e?.value??e?.innerText??"").replace(/\\u200b/g,"")})()`)
    const steps = {
      ...context, side, files, staged, id, composer,
      record: async (label) => {
        note(`${label}: files`, files())
        note(`${label}: staged`, await staged())
        if (subagent) note(`${label}: subagent staged`, await staged(state.rewindChild))
        await shot(label)
      },
      until: async (done) => { for (let i = 0; i < 60 && !done(await staged()); i++) await wait(200); await wait(1000) },
      command: async (text) => {
        const spot = (await side.find(field)).at(-1)
        await side.click({ x: spot.x + 60, y: spot.y + 10 }); await wait(300)
        await side.press("a", ["ctrl"]); await side.press("Backspace"); await wait(300)
        await side.type(text); await wait(800)
        await side.press("Enter"); await wait(600)
        if ((await composer()).trim().startsWith(text)) await side.press("Enter")
      },
      rewind: async (text, choice) => {
        // NSH rebuilds what answers to hover when the pointer first arrives, so move until the actions show.
        let at, buttons = []
        for (let i = 0; i < 20 && !buttons.length; i++) {
          at = await side.point({ contains: text })
          await side.page.mouse("mouseMoved", { x: at.cx - (i % 2) * 6, y: at.cy })
          await wait(300)
          buttons = await side.find({ label: "Revert to this message" })
        }
        const button = buttons.toSorted((a, b) => Math.abs(a.cy - at.cy) - Math.abs(b.cy - at.cy))[0]
        if (!button) throw Error("no rewind button")
        await side.click({ x: button.cx, y: button.cy }); await wait(500)
        await shot("choices")
        await side.click({ text: CHOICE[choice] })
      },
    }
    await side.waitText(LOCALES)
    await wait(1000)
    await steps.record("before")
    await play(steps)
  },
})

const fromPrompt = (choice, redo) => async ({ state, side, note, files, composer, record, until, command, rewind }) => {
  await rewind(NOTES, choice)
  await until(Boolean)
  await record("rewound")
  if (choice === "conversation") { appendFileSync(join(state.project, "notes/verify-notes.md"), "line added by hand\n"); note("edited by hand: files", files()) }
  if (redo) {
    note("rewound: composer", (await composer()).trim())
    await command("/redo")
    await until((revert) => revert?.at !== NOTES)
    await record("redone")
  }
  await side.click({ text: redo ? "Restore" : "Restore all" })
  await until((revert) => !revert)
  await record("restored")
}

const fromTimeline = (choice) => async ({ side, note, shot, wait, record, until, command }) => {
  await command("/timeline")
  await side.waitText("Conversation Timeline")
  await wait(700)
  note("timeline: choices", [await side.count({ text: CHOICE.conversation }), await side.count({ text: CHOICE.files })])
  await shot("timeline")
  await side.click({ text: CHOICE[choice] }, { index: 1 })
  await side.waitText("Conversation Timeline", { gone: true })
  note("timeline: closed", true)
  await until(Boolean)
  await record("rewound")
  await side.click({ text: "Restore all" })
  await until((revert) => !revert)
  await record("restored")
}

export const scenarios = [
  scenario("conversation-only", fromPrompt("conversation", true)),
  scenario("conversation-only-restore", fromPrompt("conversation", false)),
  scenario("with-files", fromPrompt("files", true)),
  scenario("timeline-conversation-only", fromTimeline("conversation")),
  scenario("timeline-with-files", fromTimeline("files")),
  scenario("subagent-refused", async ({ side, note, wait, record, rewind }) => {
    await rewind(ASK, "conversation")
    await side.waitText("This rewind affects subagents")
    note("refusal shown", true)
    await wait(500)
    await record("refused")
  }, { subagent: true }),
  scenario("subagent-with-files", async ({ side, record, until, rewind }) => {
    await rewind(ASK, "files")
    await until(Boolean)
    await record("rewound")
    await side.click({ contains: "Restore" })
    await until((revert) => !revert)
    await record("restored")
  }, { subagent: true }),
  // The subagent's own file rewind is not part of the parent's conversation-only one, so undoing that leaves it staged.
  scenario("subagent-own-rewind", async ({ state, side, record, until, rewind }) => {
    await api(state, "POST", `/${state.rewindChild}/revert/stage`, { messageID: await promptId(state, state.rewindChild, NOTES) })
    await record("subagent rewound")
    await rewind(LOCALES, "conversation")
    await until(Boolean)
    await record("rewound")
    await side.click({ text: "Restore" })
    await until((revert) => !revert)
    await record("restored")
  }, { subagent: true }),
]
