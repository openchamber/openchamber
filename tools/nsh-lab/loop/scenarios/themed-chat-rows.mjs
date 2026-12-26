// An imported theme may colour the open chat's row and the rows of chats that work, wait for an answer or failed.
import { createServer } from "node:http"
import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"

const IMPORTED = {"metadata":{"id":"own-row-parts","name":"Own row parts","variant":"dark","description":"The OpenChamber signature - Vitesse syntax over OpenCode-deep neutrals with Flexoki accents, harmonized in OKLCH, softened for low contrast (dark variant)","version":"1.0.0","author":"OpenChamber","tags":["dark","brand","hybrid","warm","ink","low-contrast"]},"colors":{"primary":{"base":"#c7815b","hover":"#c17b56","active":"#cd8660","muted":"#b5704b80"},"surface":{"background":"#242120","foreground":"#bebab0","muted":"#211e1d","mutedForeground":"#959288","elevated":"#2b2928","subtle":"#272626"},"interactive":{"border":"#313030bf","selection":"#a5a4a32b","borderHover":"#52504e","focusRing":"#b5704b55","hover":"#ffffff0f","active":"#ffffff1a"},"status":{"error":"#d77668","warning":"#bc8748","success":"#749d5a","info":"#5a97cb"},"syntax":{"base":{"background":"#22201f","comment":"#7e8d7e","keyword":"#549855","string":"#b67a6e","number":"#49958c","function":"#6f9355","variable":"#a78358","type":"#5791a1","operator":"#c47271"},"tokens":{"commentDoc":"#7d8d7d","stringEscape":"#b4af9f","variableProperty":"#9e904e","className":"#7e86ba","punctuation":"#8e897b"},"highlights":{"diffAdded":"#639563","diffRemoved":"#cd6e68","diffModified":"#658f9b"}},"pr":{"open":"#8b984c","blocked":"#c7815b","merged":"#9389cd"},"chat":{"userMessageBackground":"#392b23","divider":"#3a3835","background":"#242120"},"markdown":{"link":"#6d98a4","linkHover":"#6d98a4","inlineCode":"#849b76","inlineCodeBackground":"#272626","blockquote":"#959287","blockquoteBorder":"#3a3835","listMarker":"#50815099","italic":"#bebab0"},"tools":{"border":"#3a383573","icon":"#959287","title":"#bebab0","description":"#959287","edit":{"addedBackground":"#50815025","removedBackground":"#bb5e5925","lineNumber":"#959287"}}},"parts":{"sessionRow":{"selectedBackground":"#203a5c","selectedForeground":"#ffe08a","selectedEdge":{"color":"#ff5fa2","width":3},"busy":{"background":"#12331f","foreground":"#8affb0"},"waiting":{"background":"#3a3210","foreground":"#ffd34d"},"failed":{"background":"#3d1515","foreground":"#ff9d9d"}}},"config":{"transitions":{"fast":"150ms ease","normal":"250ms ease","slow":"350ms ease"}}}
const ROWS = { busy: "Row working", failed: "Row failed", waiting: "Row waiting", idle: "Row resting" }
const model = () => new Promise((ready) => {
  const server = createServer(async (request, response) => {
    let body = ""
    for await (const chunk of request) body += chunk
    if (!body || body.includes("Fail now")) { response.writeHead(400, { "content-type": "application/json" }); response.end(JSON.stringify({ error: { message: "Refused", type: "invalid_request_error" } })); return }
    response.writeHead(200, { "content-type": "text/event-stream" })
    response.write(`data: ${JSON.stringify({ id: "say", object: "chat.completion.chunk", choices: [{ index: 0, delta: { role: "assistant", content: "Working" } }] })}\n\n`)
  })
  server.unref(); server.listen(0, "127.0.0.1", () => ready(server.address().port))
})
const send = async (state, method, path, body, directory = state.project) => {
  const response = await fetch(`http://127.0.0.1:${state.server}${path}`, { method, headers: { "Content-Type": "application/json", "x-opencode-directory": encodeURIComponent(directory) }, body: JSON.stringify(body) })
  const text = await response.text()
  if (!response.ok) throw Error(`${path}: ${response.status} ${text}`)
  const value = text ? JSON.parse(text) : {}
  return value.data ?? value
}
const setup = async ({ net, state }) => {
  await net.fault({ match: "/api/config/themes", status: 200, body: { themes: [IMPORTED] } })
  await send(state, "PUT", "/api/config/settings", { darkThemeId: IMPORTED.metadata.id, useSystemTheme: true })
  writeFileSync(join(state.project, "opencode.json"), JSON.stringify({ provider: { say: { npm: "@ai-sdk/openai-compatible", options: { baseURL: `http://127.0.0.1:${await model()}/v1`, apiKey: "unused" }, models: { say: { name: "Says" } } } } }))
  state.rows = {}
  for (const [kind, title] of Object.entries(ROWS)) state.rows[kind] = (await send(state, "POST", "/api/session", { title, location: { directory: state.project }, model: { providerID: "say", id: "say" } })).id
  await send(state, "POST", `/api/session/${state.rows.waiting}/form`, { title: "Pick a target", mode: "form", fields: [{ key: "target", type: "string", title: "Where to deploy" }] })
}
const look = (title) => `(()=>{const all=(n,o=[])=>{for(const e of n.querySelectorAll("*")){o.push(e);if(e.shadowRoot)all(e.shadowRoot,o)}return o};const c=document.createElement("canvas").getContext("2d");const plain=(v)=>{c.clearRect(0,0,1,1);c.fillStyle=v;c.fillRect(0,0,1,1);return [...c.getImageData(0,0,1,1).data].join(" ")};
const text=all(document).find((e)=>[...e.childNodes].some((n)=>n.nodeType===3&&n.data.includes("${title}"))&&e.getBoundingClientRect().width>0&&e.getBoundingClientRect().x<LIMIT&&e.getBoundingClientRect().y>45);
if(!text)return "null";let fill=null,edge=null,e=text;for(let i=0;e&&i<14;i++){const box=e.getBoundingClientRect?.();if(box&&box.height>60)break;if(e.nodeType===1){const s=getComputedStyle(e);if(!fill&&!/, 0\\)$|transparent/.test(s.backgroundColor))fill=plain(s.backgroundColor);if(!edge&&s.backgroundImage.includes("gradient"))edge=s.backgroundImage.replace("90deg","to right")}e=e.assignedSlot??e.parentNode??e.host;if(e?.nodeType===11)e=e.host}
return JSON.stringify({text:plain(getComputedStyle(text).color),fill,edge})})()`
const read = async (side, limit) => {
  const found = {}
  for (const [kind, title] of Object.entries(ROWS)) found[kind] = JSON.parse(await side.evaluate(look(title).replace("LIMIT", limit)))
  return found
}
const start = async (state) => {
  await send(state, "POST", `/api/session/${state.rows.failed}/prompt`, { text: "Fail now" })
  await send(state, "POST", `/api/session/${state.rows.busy}/prompt`, { text: "Work long" })
}
const note = async (side, { note, wait }, limit, label) => {
  await wait(1500)
  for (const [kind, value] of Object.entries(await read(side, limit))) note(`${label} ${kind}`, value)
}

export const scenarios = [
  { name: "wide", theme: "dark", setup, query: ({ state }) => `?session=${state.rows.idle}`, run: async (side, tools) => {
    await side.waitText(ROWS.waiting, { timeoutMs: 60_000 }); await tools.wait(4000)
    await start(tools.state); await tools.wait(6000); await side.away()
    await note(side, tools, 285, "resting open"); await tools.shot("resting")
    for (const kind of ["busy", "failed"]) {
      await side.click({ text: ROWS[kind] }); await tools.wait(2500); await side.away()
      await note(side, tools, 285, `${kind} open`); await tools.shot(`${kind}-open`)
    }
  } },
  { name: "phone", theme: "dark", touch: true, width: 390, height: 844, setup, query: ({ state }) => `?session=${state.rows.idle}`, run: async (side, tools) => {
    await side.wait({ label: "Open sessions and projects" }, { timeoutMs: 60_000 }); await tools.wait(4000)
    await start(tools.state); await tools.wait(5000)
    await side.click({ label: "Open sessions and projects" }); await tools.wait(2000)
    await side.wheel({ contains: ROWS.waiting }, { y: -900 }); await tools.wait(800)
    await note(side, tools, 390, "resting open"); await tools.shot("list")
  } },
]
