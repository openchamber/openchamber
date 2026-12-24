// A lead's chat: Chat shows the user's exchange with it, Activity everything. Switches both ways, reloads, opens a link to a hidden message, runs a background turn.
const ASK = "Print the verify banner in the shell.", NOTES = "Write the verify notes file.", LOCALES = "Add a locale file for each language we ship."
const pause = (ms) => new Promise((done) => setTimeout(done, ms))

const api = async (state, method, path, body, root = "/api/session") => {
  const response = await fetch(`http://127.0.0.1:${state.server}${root}${path}`, {
    method, headers: { "content-type": "application/json", "x-opencode-directory": encodeURIComponent(state.project) },
    ...(body && { body: JSON.stringify(body) }),
  })
  const text = await response.text()
  if (!response.ok) throw Error(`${method} ${path}: ${response.status} ${text.slice(0, 300)}`)
  return text ? JSON.parse(text).data : undefined
}
/** Oldest first; the server lists the newest first. */
const messages = async (state, id) => (await api(state, "GET", `/${id}/message?limit=200`)).toSorted((a, b) => (a.id < b.id ? -1 : 1))

/** Sends a prompt or a wake and waits until its turn has ended. */
const send = async (state, id, kind, body) => {
  const idle = async () => (await messages(state, id)).filter((message) => message.type === "idle").length
  const before = await idle(), deadline = Date.now() + 60_000
  await api(state, "POST", `/${id}/${kind}`, body)
  for (let quiet = 0; quiet < 4;) {
    if (Date.now() > deadline) throw Error(`No answer to: ${body.text}`)
    await pause(300)
    quiet = Object.keys(await api(state, "GET", "/active")).length === 0 && await idle() > before ? quiet + 1 : 0
  }
}
const wake = (subject, text, resume = true) => ({
  text: `${subject} is done. ${text}`, description: subject, delivery: "steer", resume,
  metadata: { source: "openchamber-wait", extension: "builds", type: "build", subject, outcome: "completed", summary: `${subject} is done` },
})
const mark = (state, id, patch) => api(state, "POST", `/${id}/metadata`, { patch: { openchamber: patch } }, "/api/openchamber/sessions")
const create = async (state, title) => (await api(state, "POST", "", { title, location: { directory: state.project }, model: { providerID: "anthropic", id: "claude-sonnet-5-5" } })).id

const conversation = async ({ state }) => {
  const id = state.leadChat = await create(state, "Release lead")
  await send(state, id, "prompt", { text: ASK })
  await send(state, id, "synthetic", wake("The parser build", NOTES))
  const hidden = (await messages(state, id)).findLast((message) => message.type === "assistant")
  state.hiddenMessage = hidden.id
  await send(state, id, "synthetic", wake("The nightly build", ASK))
  const answer = (await messages(state, id)).findLast((message) => message.type === "assistant")
  state.publishedMessage = answer.id
  const at = Date.now()
  await mark(state, id, { lead: { at, digest: { updatedAt: at, summary: "The release is on track.", tracks: [], questions: [], suggestions: [] } }, leadPublished: { [answer.id]: true } })
  await send(state, id, "prompt", { text: LOCALES })
}

const SHOWN = [ASK, NOTES, LOCALES, "The parser build", "The nightly build"]
const toolbox = ({ side, note, shot, wait }) => {
  const strip = async (label) => note(`${label}: strip`, (await side.texts()).filter(({ text, box }) => box.y < 120 && ["Chat", "Activity", "/", "Open overview"].includes(text?.trim())).map(({ text, box }) => [text.trim(), Math.round(box.x), Math.round(box.y)]))
  return {
    // Until the session's record is read, neither app knows it is a lead and both show the whole history.
    opened: async () => {
      for (let i = 0; !(await side.find({ text: "Activity" })).some(({ y }) => y < 120); i++) {
        if (i > 100) throw Error("no switch in the strip")
        await wait(100)
      }
    },
    record: async (label) => {
      await wait(1200)
      const texts = (await side.texts()).filter(({ box }) => box.x > 280).map(({ text }) => text)
      note(`${label}: shows`, Object.fromEntries(SHOWN.map((text) => [text, texts.some((shown) => shown.includes(text))])))
      note(`${label}: Worked folds`, texts.filter((text) => /^Worked/.test(text)).length)
      await strip(label)
      await shot(label)
    },
    press: async (text) => {
      await toolbox({ side, note, shot, wait }).opened()
      const spots = (await side.find({ text })).filter(({ y }) => y < 120).toSorted((a, b) => b.x - a.x)
      if (!spots[0]) throw Error(`no ${text} in the strip`)
      await side.click({ x: spots[0].cx, y: spots[0].cy }); await wait(400)
    },
  }
}

export const scenarios = [
  { name: "lead-chat", setup: conversation, query: ({ state }) => `?session=${state.leadChat}`,
    run: async (side, context) => {
      const { wait } = context, { opened, record, press } = toolbox({ ...context, side })
      await opened(); await side.waitText(LOCALES)
      await record("opened")
      await press("Activity"); await record("activity")
      await press("Activity"); await record("activity again")
      await press("Chat"); await record("chat")
      await press("Activity")
      await side.evaluate("location.reload()"); await wait(3000); await opened(); await side.waitText(LOCALES)
      await record("reloaded")
    } },
  { name: "lead-chat-link", setup: conversation,
    query: ({ state }) => `?session=${state.leadChat}&message=${state.hiddenMessage}`,
    run: async (side, context) => {
      const { note, wait } = context, { opened, record, press } = toolbox({ ...context, side })
      let told = 0
      for (let i = 0; i < 80 && !told; i++) { told = await side.count({ contains: "The linked message is not in this session" }); await wait(50) }
      note("says the message is not here", told > 0)
      await opened(); await record("link to a hidden message")
      await press("Activity"); await record("its activity")
    } },
  { name: "lead-chat-link-shown", setup: conversation,
    query: ({ state }) => `?session=${state.leadChat}&message=${state.publishedMessage}`,
    run: async (side, context) => {
      const { note, wait } = context, { opened, record, press } = toolbox({ ...context, side })
      let told = 0
      for (let i = 0; i < 80 && !told; i++) { told = await side.count({ contains: "The linked message is not in this session" }); await wait(50) }
      note("says the message is not here", told > 0)
      await opened(); await record("link to the published answer")
      await press("Activity"); await record("its activity")
    } },
  { name: "lead-chat-older", setup: async ({ state }) => {
      const id = state.leadChat = await create(state, "Quiet lead")
      await send(state, id, "prompt", { text: ASK })
      await mark(state, id, { lead: { at: Date.now() } })
      for (let i = 0; i < 230; i++) await api(state, "POST", `/${id}/synthetic`, wake(`Build ${i}`, "", false))
    }, query: ({ state }) => `?session=${state.leadChat}`,
    run: async (side, context) => {
      const { opened, record, press } = toolbox({ ...context, side })
      await opened(); await side.waitText(ASK)
      await record("found the user's message")
      await press("Activity"); await record("activity")
    } },
  { name: "lead-chat-background", setup: conversation, query: ({ state }) => `?session=${state.leadChat}`,
    run: async (side, context) => {
      const { state, note, wait } = context, { opened, record, press } = toolbox({ ...context, side })
      await opened(); await side.waitText(LOCALES); await wait(1000)
      await api(state, "POST", `/${state.leadChat}/model`, { model: { providerID: "perf", id: "wait-for-stop" } })
      await api(state, "POST", `/${state.leadChat}/synthetic`, wake("The live build", ""))
      await wait(2500)
      await record("background works")
      note("live wake shown", await side.count({ contains: "The live build" }))
      await press("Activity"); await record("activity works")
      note("live wake shown in activity", await side.count({ contains: "The live build" }) > 0)
      await press("Chat"); await record("chat works")
      const stops = async () => (await side.controls()).filter(({ label, disabled }) => !disabled && /^Stop/.test(label ?? "")).length > 0
      note("can be stopped while it works", await stops())
      await api(state, "POST", `/${state.leadChat}/interrupt`, {})
      await wait(2500)
      note("can be stopped after it ended", await stops())
      await record("background ended")
    } },
]
