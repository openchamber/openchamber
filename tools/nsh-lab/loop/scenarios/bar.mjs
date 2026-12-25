// What a user waits for most, for `loop pair --timing --release`: a click on a chat, a section of Settings, typing, and the context panel.
// Each comes several times in one play, so few plays show how much the times vary.
const SEARCH = { sel: "input[placeholder='Search settings']" }
const FIELD = { react: { sel: ".cm-content" }, nsh: { sel: "textarea, [data-testid=composer-input], [role=textbox][contenteditable], [contenteditable=plaintext-only]" } }
const LINE = "a line of plain words typed at once"
const inside = (left, right, top, bottom) => ({ box }) => box.x > left && box.x < right && box.y > top && box.y < bottom

export const scenarios = [{
  name: "bar", height: 1100, expectedConsole: () => true,
  run: async (side, { state, sessions, note, wait, kind }) => {
    const until = async (what, seen) => { for (const last = Date.now() + 20_000; !await seen(); await wait(20)) if (Date.now() > last) throw Error(`not seen: ${what}`) }
    const texts = async (...area) => (await side.texts()).filter(inside(...area)).map(({ text }) => text)
    const read = async (path) => {
      const response = await fetch(`http://127.0.0.1:${state.server}/api${path}`)
      if (!response.ok) throw Error(`${path}: ${response.status}`)
      return (await response.json()).data
    }
    await side.waitText("пауза між повторами", { timeoutMs: 60_000 }); await wait(5000)

    const ids = Object.values(state.sessions), rows = []
    for (const { id, title } of (await read("/session?limit=50")).filter((session) => ids.includes(session.id))) {
      const [row] = (await side.find({ contains: title.slice(0, 16) })).filter(({ cx }) => cx < 270)
      const said = (await read(`/session/${id}/message?limit=200`)).filter((m) => m.type === "user" && m.text).map((m) => m.text.replace(/[`*_]/g, "").trim().split("\n")[0].slice(0, 22))
      if (row && said.length) rows.push({ id, row, said })
    }
    const main = rows.find(({ id }) => id === sessions.main), others = rows.filter(({ id }) => id !== sessions.main).slice(0, 2)
    if (!main || others.length < 2) throw Error(`only ${rows.length} chats to switch between`)
    const open = async (label, { row, said }) => {
      await side.timed(label, async () => {
        await side.click({ x: row.x + 30, y: row.cy })
        await until("the chat's text", async () => (await texts(285, 1090, 50, 960)).some((text) => said.some((line) => text.includes(line))))
      })
      await wait(1500)
    }
    for (const chat of others) await open("chat click, first time", chat)
    for (const chat of [main, ...others, main]) await open("chat click, seen before", chat)

    const field = FIELD[kind === "react" ? "react" : "nsh"]
    await side.wait(field)
    for (let turn = 0; turn < 3; turn++) {
      const at = (await side.find(field)).at(-1)
      await side.click({ x: at.x + 60, y: at.y + 10 }); await wait(400)
      await side.timed("typing 35 letters", async () => { await side.type(LINE); await until("the typed line", async () => (await side.texts()).some(({ text }) => text.includes(LINE))) })
      await side.press("a", ["ctrl"]); await side.press("Backspace"); await wait(500)
    }

    await side.click({ label: "Settings" }); await side.wait(SEARCH); await wait(2000)
    const [search] = await side.find(SEARCH), right = search.x + search.w
    const section = async (name) => {
      const { box } = (await side.texts()).find(({ text, box }) => text === name && box.x > search.x - 40 && box.x < right - 26 && box.y > search.y + search.h)
      await side.click({ x: Math.round(box.x + 10), y: Math.round(box.y + box.h / 2) })
    }
    for (let turn = 0; turn < 3; turn++) {
      await section("Notifications"); await wait(1200)
      await side.timed(turn ? "Settings, Shortcuts, seen before" : "Settings, Shortcuts, first time", async () => { await section("Shortcuts"); await until("its rows", async () => (await texts(right + 20, 1600, 60, 1050)).filter((text) => text === "Edit").length > 3) })
      await wait(1200)
    }
    await side.press("Escape"); await side.wait(SEARCH, { gone: true }); await wait(1000)
    const [button] = (await side.find({ labelPrefix: "Files" })).sort((a, b) => b.x - a.x)
    const press = () => side.click({ x: button.x + button.w / 2, y: button.y + button.h / 2 })
    const files = async () => (await side.find({ text: "tsconfig.json" })).length > 0
    for (let turn = 0; turn < 4; turn++) {
      await side.timed(turn ? "context panel, opened again" : "context panel, first time", async () => { await press(); await until("the files", files) })
      await wait(1500); await press(); await until("no files", async () => !await files()); await wait(1000)
    }
    note("chats", rows.length)
  },
}]
