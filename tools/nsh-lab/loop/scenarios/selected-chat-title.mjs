// A theme may give the open chat's title its own colour, in the sidebar, on a phone and in the tab strip.
const LOW_CONTRAST = "openchamber-low-contrast-dark"
const IMPORTED = {"metadata":{"id":"own-row-colour","name":"Own row colour","variant":"dark","description":"The OpenChamber signature - Vitesse syntax over OpenCode-deep neutrals with Flexoki accents, harmonized in OKLCH, softened for low contrast (dark variant)","version":"1.0.0","author":"OpenChamber","tags":["dark","brand","hybrid","warm","ink","low-contrast"]},"colors":{"primary":{"base":"#c7815b","hover":"#c17b56","active":"#cd8660","muted":"#b5704b80"},"surface":{"background":"#242120","foreground":"#bebab0","muted":"#211e1d","mutedForeground":"#959288","elevated":"#2b2928","subtle":"#272626"},"interactive":{"border":"#313030bf","selection":"#a5a4a32b","borderHover":"#52504e","focusRing":"#b5704b55","hover":"#ffffff0f","active":"#ffffff1a"},"status":{"error":"#d77668","warning":"#bc8748","success":"#749d5a","info":"#5a97cb"},"syntax":{"base":{"background":"#22201f","comment":"#7e8d7e","keyword":"#549855","string":"#b67a6e","number":"#49958c","function":"#6f9355","variable":"#a78358","type":"#5791a1","operator":"#c47271"},"tokens":{"commentDoc":"#7d8d7d","stringEscape":"#b4af9f","variableProperty":"#9e904e","className":"#7e86ba","punctuation":"#8e897b"},"highlights":{"diffAdded":"#639563","diffRemoved":"#cd6e68","diffModified":"#658f9b"}},"pr":{"open":"#8b984c","blocked":"#c7815b","merged":"#9389cd"},"chat":{"userMessageBackground":"#392b23","divider":"#3a3835","background":"#242120"},"markdown":{"link":"#6d98a4","linkHover":"#6d98a4","inlineCode":"#849b76","inlineCodeBackground":"#272626","blockquote":"#959287","blockquoteBorder":"#3a3835","listMarker":"#50815099","italic":"#bebab0"},"tools":{"border":"#3a383573","icon":"#959287","title":"#bebab0","description":"#959287","edit":{"addedBackground":"#50815025","removedBackground":"#bb5e5925","lineNumber":"#959287"}}},"parts":{"sessionRow":{"selectedForeground":"rgb(216, 100, 202)"}},"config":{"transitions":{"fast":"150ms ease","normal":"250ms ease","slow":"350ms ease"}}}
const OPEN = "Повтор запиту", MARKED = "Міграція налаштувань"
const colors = (title, tab) => `(()=>{const all=(n,o=[])=>{for(const e of n.querySelectorAll("*")){o.push(e);if(e.shadowRoot)all(e.shadowRoot,o)}return o};const c=document.createElement("canvas").getContext("2d");
return JSON.stringify(all(document).filter((e)=>[...e.childNodes].some((c)=>c.nodeType===3&&c.data.includes("${title}"))).map((e)=>[e.getBoundingClientRect(),getComputedStyle(e).color]).filter(([b])=>b.width>0&&(${tab}?b.x>285&&b.y<45:b.x<285&&b.y>45)).map(([,v])=>{c.fillStyle=v;return c.fillStyle}))})()`
const read = async (side, title, tab = false) => {
  const found = JSON.parse(await side.evaluate(colors(title, tab)))
  if (!found.length) throw Error(`"${title}" is not in the ${tab ? "tab strip" : "list"}`)
  return found
}
const send = async (state, method, path, body) => {
  const response = await fetch(`http://127.0.0.1:${state.server}${path}`, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
  if (!response.ok) throw Error(`${path}: ${response.status} ${await response.text()}`)
}
const settings = (theme, themeId) => ({ state }) => send(state, "PUT", "/api/config/settings", { [`${theme}ThemeId`]: themeId, useSystemTheme: true, sessionTabsEnabled: true })
const wide = async (side, { note, shot, wait }) => {
  await side.waitText("relay-desk", { timeoutMs: 60_000 }); await wait(6000)
  note("sidebar", await read(side, OPEN)); note("tab", await read(side, OPEN, true))
  await shot("chosen")
}
const scenario = (name, theme, themeId) => ({ name, theme, setup: settings(theme, themeId), run: wide })

export const scenarios = [
  scenario("low contrast", "dark", LOW_CONTRAST),
  scenario("linear light", "light", "linear-light"),
  scenario("no own colour", "light", "openchamber-low-contrast-light"),
  { name: "imported", theme: "dark", run: wide, setup: async (context) => {
    await context.net.fault({ match: "/api/config/themes", status: 200, body: { themes: [IMPORTED] } })
    await settings("dark", IMPORTED.metadata.id)(context)
  } },
  { name: "marked", theme: "dark", setup: settings("dark", LOW_CONTRAST), run: async (side, { note, shot, wait }) => {
    await side.waitText("relay-desk", { timeoutMs: 60_000 }); await wait(5000)
    await side.click({ label: "Display mode" }); await wait(600)
    await side.click({ text: "Select sessions" }); await wait(600)
    const row = (await side.find({ contains: MARKED })).filter(({ cx }) => cx < 285)[0]
    await side.click({ x: row.cx, y: row.cy }); await wait(800)
    note("marked", await read(side, MARKED)); note("open", await read(side, OPEN)); await shot("marked")
  } },
  { name: "phone", theme: "dark", touch: true, width: 390, height: 844, setup: settings("dark", LOW_CONTRAST), run: async (side, { note, shot, wait }) => {
    await side.wait({ label: "Open sessions and projects" }, { timeoutMs: 60_000 }); await wait(4000)
    await side.click({ label: "Open sessions and projects" }); await wait(2000)
    note("list", await read(side, OPEN)); await shot("list")
  } },
]
