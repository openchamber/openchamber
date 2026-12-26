// Return while the model list loads or is empty: with a remembered model the message goes out, without one the app says so and keeps the text.
const FIELD = { react: { sel: ".cm-content" }, nsh: { sel: "textarea, [data-testid=composer-input], [role=textbox][contenteditable], [contenteditable=plaintext-only]" } }
const SAID = "Select a provider and model before sending."
const LIST = [{ match: "/api/model?types" }]
const cases = [
  { name: "loading remembered chat", warm: true, fault: { delay: 300_000 } },
  { name: "loading remembered new chat", warm: true, draft: true, fault: { delay: 300_000 } },
  { name: "loading settings model chat", fault: { delay: 300_000 } },
  { name: "loading settings model new chat", draft: true, fault: { delay: 300_000 } },
  { name: "loading none chat", none: true, fault: { delay: 300_000 } },
  { name: "loading none new chat", none: true, draft: true, fault: { delay: 300_000 } },
  { name: "empty chat", none: true, empty: true },
  { name: "empty new chat", none: true, empty: true, draft: true },
]
export const scenarios = cases.map(({ name, warm, draft, none, empty, fault }) => ({ name,
  setup: async ({ net, state }) => {
    const server = `http://127.0.0.1:${state.server}`
    if (none) {
      const answer = await fetch(`${server}/api/config/settings`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ defaultModel: "", chatsDefaultModel: "" }) })
      const saved = await fetch(`${server}/api/config/settings`).then((response) => response.json())
      console.log("settings", answer.status, saved.defaultModel, saved.chatsDefaultModel)
    }
    if (empty) for (const { match } of LIST) {
      const real = await fetch(`${server}/api/model?${new URLSearchParams({ "location[directory]": state.project })}`)
      const body = await real.json()
      console.log(match, real.status, Object.keys(body).join(), JSON.stringify(body.location ?? null).slice(0, 200))
      await net.fault({ match, status: 200, body: { ...body, data: [] } })
    }
    else if (!warm) for (const list of LIST) await net.fault({ ...list, ...fault })
  },
  run: async (side, { note, wait, kind, net, state, shot }) => {
    const field = FIELD[kind === "react" ? "react" : "nsh"]
    const at = draft ? "?draft=1" : `?session=${state.sessions.main}`
    if (warm) {
      await side.wait({ label: "Start dictation" }, { timeoutMs: 40_000 }); await wait(6000)
      for (const list of LIST) await net.fault({ ...list, ...fault })
    }
    if (none) {
      await side.wait({ label: "Start dictation" }, { timeoutMs: 40_000 }); await wait(3000)
      // React keeps the list of an earlier visit in IndexedDB; these cases are a first visit.
      await side.evaluate(`(async()=>{Storage.prototype.setItem=()=>{};IDBObjectStore.prototype.put=function(){return this.count()};for(const {name} of await indexedDB.databases()){const db=await new Promise((done)=>{const ask=indexedDB.open(name);ask.onsuccess=()=>done(ask.result);ask.onerror=()=>done(null)});if(!db)continue;const stores=[...db.objectStoreNames];if(stores.length)await new Promise((done)=>{const work=db.transaction(stores,"readwrite");for(const store of stores)work.objectStore(store).clear();work.oncomplete=work.onerror=done});db.close()}localStorage.clear();sessionStorage.clear();return true})()`)
    }
    await side.open(state, at)
    await side.wait(field, { timeoutMs: 60_000 }); await wait(5000)
    if (draft) { await side.press("n", ["ctrl"]); await wait(1500) }
    const box = (await side.find(field)).at(-1)
    await side.click({ x: box.x + 60, y: box.y + 10 }); await wait(300)
    await side.type("send me now"); await wait(300); await shot("typed")
    const shown = (await side.texts()).map(({ text }) => text.trim())
    const noModel = shown.includes("Loading...") || shown.includes("Loading…") || shown.includes("Select model")
    const before = (await net.log()).length
    await side.press("Enter"); await wait(2500); await shot("after")
    const texts = (await side.texts()).map(({ text }) => text.trim())
    const requests = (await net.log()).slice(before).map(([, method, path]) => `${method} ${path}`)
    const left = await side.evaluate(`(()=>{const e=window.__kit.find(${JSON.stringify(field)}).at(-1);const v=e?.cmView?.view??e?.cmTile?.view;return v?v.state.doc.toString():(e?.value??e?.innerText??"")})()`)
    const prompts = requests.filter((line) => line.startsWith("POST") && /\/prompt/.test(line))
    console.log(kind, name, JSON.stringify({ noModel, lists: (await net.log()).filter(([, , path]) => /\/api\/(model|provider)\b/.test(path)).map((entry) => entry.slice(1).join(" ")).slice(0, 5), posts: requests.filter((line) => line.startsWith("POST")).slice(0, 8), left }).slice(0, 700))
    // React may still find the list of an earlier visit, so without a model the rule is compared: sent with a model on the button, a reason without one.
    if (none) note("sent, or said why", noModel ? left.trim() === "send me now" && texts.includes(SAID) : left.trim() === "" && !texts.includes(SAID))
    else { note("prompts sent", prompts.length); note("says why", texts.includes(SAID)) }
  } }))
