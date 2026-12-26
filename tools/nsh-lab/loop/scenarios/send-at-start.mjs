// Return right after the app opens, while agents and models are still loading: a chat on another model than the default shows it and sends with it.
const FIELD = { react: { sel: ".cm-content" }, nsh: { sel: "textarea, [data-testid=composer-input], [role=textbox][contenteditable], [contenteditable=plaintext-only]" } }
const SAID = "Select a provider and model before sending."
const PAUSES = [0, 200, 400, 600, 800, 1000, 1300, 1600, 2000, 3000]
// The browser holds six requests to a server at a time, so the prompt can leave only after a slowed list answers.
const DELAY = 7000
const ask = async (state, method, path, body) => {
  const response = await fetch(`http://127.0.0.1:${state.server}/api${path}`, { method, headers: { "content-type": "application/json", "x-opencode-directory": encodeURIComponent(state.project) }, ...(body && { body: JSON.stringify(body) }) })
  const text = await response.text()
  if (!response.ok) throw Error(`${method} ${path}: ${response.status} ${text.slice(0, 300)}`)
  return text ? JSON.parse(text).data : undefined
}
const query = ({ state }) => `?session=${state.sessions.main}`
export const scenarios = PAUSES.map((pause) => ({ name: `after ${pause} ms`, query,
  expectedConsole: (message) => /Failed to load providers: LocationPluginsNotReadyError/.test(message),
  setup: async ({ net, state }) => {
    const chat = state.sessions.main
    for (let tries = 0; !state.other && tries < 40; tries++, await new Promise((done) => setTimeout(done, 500))) {
      state.other = (await ask(state, "GET", "/model")).find(({ id, providerID }) => providerID === "anthropic" && id !== "claude-sonnet-5-5")
    }
    if (!state.other) throw Error("The project has one model only.")
    await ask(state, "POST", `/session/${chat}/model`, { model: { providerID: state.other.providerID, id: state.other.id } })
    for (const match of ["/api/agent", "/api/model", "/api/provider"]) await net.fault({ match, delay: DELAY })
  },
  run: async (side, { note, wait, kind, net, shot, state }) => {
    const field = FIELD[kind === "react" ? "react" : "nsh"], chat = state.sessions.main
    const footer = () => side.evaluate(`(()=>{const f=window.__kit.find(${JSON.stringify(field)}).at(-1);if(!f)return "";const top=(f.getBoundingClientRect?.()??f).y;const out=[];const walk=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);while(walk.nextNode()){const node=walk.currentNode;const range=document.createRange();range.selectNodeContents(node);const box=range.getBoundingClientRect();if(box.width&&box.x>330&&box.y>top+12)out.push(node.data.trim())}return out.join("|")})()`)
    await side.wait(field, { timeoutMs: 60_000 })
    const start = Date.now()
    const box = (await side.find(field)).at(-1)
    await side.click({ x: box.x + 60, y: box.y + 10 }); await side.type("send me now"); await wait(pause)
    // The chat's own record names the model; until it is read there is nothing to show.
    if (kind !== "react") for (const end = Date.now() + 5000; !(await footer()).includes(state.other.name) && Date.now() < end;) await wait(20)
    // Text typed in the first moment can go with the field that the chat's own field replaces. That is a loss of its own, counted here and typed again, so that Return is judged on a filled field.
    const typed = () => side.evaluate(`(()=>{const e=window.__kit.find(${JSON.stringify(field)}).at(-1);const v=e?.cmView?.view??e?.cmTile?.view;return v?v.state.doc.toString():(e?.value??e?.innerText??"")})()`)
    let retyped = 0
    for (; (await typed()).trim() !== "send me now" && retyped < 3; retyped++) {
      const at = (await side.find(field)).at(-1)
      await side.click({ x: at.x + 60, y: at.y + 10 }); await side.press("a", ["ctrl"]); await side.type("send me now"); await wait(100)
    }
    const shown = await footer(), before = (await net.log()).length
    await side.press("Enter")
    const early = Date.now() - start < DELAY - 1000, pressed = Date.now()
    let sent = false, said = false
    for (const end = Date.now() + 45_000; !sent && !said && Date.now() < end; await wait(100)) {
      sent = (await net.log()).slice(before).some(([, method, path]) => method === "POST" && /\/prompt/.test(path))
      said = (await side.texts()).some(({ text }) => text.trim() === SAID)
    }
    const took = Date.now() - pressed
    if (pause === 0) await shot("sent")
    await wait(1500)
    const { model } = await ask(state, "GET", `/session/${chat}`)
    console.log(kind, pause, JSON.stringify({ shown, said, sent, early, took, retyped, model: model.id }))
    if (kind !== "react" && !(shown.includes(state.other.name) && sent && early)) throw Error(`Return after ${pause} ms: ${JSON.stringify({ shown, said, sent, early })}`)
    note("sent, or said why", sent !== said); note("the chat is on its own model", model.id === state.other.id)
  } }))
