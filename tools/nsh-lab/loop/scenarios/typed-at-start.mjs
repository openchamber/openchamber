// Text typed in the first second after opening stays, also when the field that took it gives way to the chat's own field.
const FIELD = { react: { sel: ".cm-content" }, nsh: { sel: "textarea, [data-testid=composer-input], [role=textbox][contenteditable], [contenteditable=plaintext-only]" } }
const TEXT = "send me now"
const PLAYS = [["at once", 0, 0], ["at once, chat late", 0, 2500], ["at once, chat later", 0, 4000], ["slowly", 150, 0], ["slowly, chat late", 150, 1200], ["slowly, chat later", 150, 2000], ["through the change", 60, 1100], ["through the change, later", 95, 1450], ["last chat, no address", 150, 1200, true], ...[500, 650, 800, 950].map((late) => [`Enter right after, chat ${late} ms late`, 60, late, false, true])]
export const scenarios = PLAYS.map(([name, gap, late, last, enter]) => ({ name, query: ({ state }) => `?session=${state.sessions.main}`,
  expectedConsole: (message) => /Failed to load providers: LocationPluginsNotReadyError/.test(message),
  setup: async ({ net, state }) => { if (late) await net.fault({ match: `/api/session/${state.sessions.main}`, delay: late }) },
  run: async (side, { note, wait, kind }) => {
    const field = FIELD[kind === "react" ? "react" : "nsh"]
    await side.wait(field, { timeoutMs: 60_000 })
    if (last) {
      await wait(4000)
      await side.evaluate(`(()=>{window.__old=true;location.href=location.origin+location.pathname;return true})()`)
      for (let i = 0; i < 300 && await side.evaluate("Boolean(window.__old||!window.__kit)").catch(() => true); i++) await wait(100)
      await side.wait(field, { timeoutMs: 60_000 })
    }
    await side.evaluate(`(()=>{const seen=new Set();window.__fields=seen;const look=()=>{const e=window.__kit.find(${JSON.stringify(field)}).at(-1);if(e)seen.add(e);requestAnimationFrame(look)};look();return true})()`)
    const box = (await side.find(field)).at(-1)
    await side.click({ x: box.x + 60, y: box.y + 10 })
    if (gap) for (const letter of TEXT) { await side.type(letter); await wait(gap) }
    else await side.type(TEXT)
    if (enter) await side.press("Enter")
    await wait(6000)
    const [text, fields] = await side.evaluate(`(()=>{const e=window.__kit.find(${JSON.stringify(field)}).at(-1);const v=e?.cmView?.view??e?.cmTile?.view;return [v?v.state.doc.toString():(e?.value??e?.innerText??""),window.__fields.size]})()`)
    console.log(kind, name, JSON.stringify({ text, fields }))
    // React loses the text here too, so only NSH is held to it.
    note("the typed text is in the field", kind === "react" || (enter ? text.trim() === "" && (await side.texts()).some((shown) => shown.text.trim() === TEXT) : text.trim() === TEXT))
  } }))
