const status = (provider) => ({ provider, connected: false, status: "disconnected", user: null, accounts: [] })
// Titles, statuses and hints stand up to one pixel lower in NSH, so for them only the order and the left edge count.
const PLACED = /^(Save|Add |Use |Cancel|SSH|Other addr|Personal|Create|ghe-|gitlab)/
const texts = async (side, minX) => (await side.texts()).filter((t) => t.box && t.box.x > minX && /^(Save key|Save changes|API key|ghe-|gitlab\.com|Not connected|SSH|Other addr|Personal access|Create|Token|Scopes|Username|Cancel|Instance|Add |GitHub$|GitLab$|Use |Key|OpenRouter)/.test(t.text)).map((t) => [t.text.slice(0, 30), Math.round(t.box.x), PLACED.test(t.text) ? Math.round(t.box.y) : null])
const inputs = (side) => side.evaluate(`(()=>{const out=[];const walk=(n)=>{for(const e of n.querySelectorAll("*")){if(e.shadowRoot)walk(e.shadowRoot);if(e.matches("input")&&window.__kit.shown(e)&&!/^Search/.test(e.placeholder)){let b=e,g=0;while(b&&g++<6&&getComputedStyle(b).borderTopLeftRadius==="0px")b=b.parentElement??b.getRootNode().host;const r=(b??e).getBoundingClientRect();out.push([(e.placeholder||e.getAttribute("aria-label")||"").slice(0,30),Math.round(r.x),Math.round(r.y),Math.round(r.width),Math.round(r.height*10)/10])}}};walk(document);return out})()`)
const size = async (side, width, wait) => { await side.page.client.send("Emulation.setDeviceMetricsOverride", { width, height: 1500, deviceScaleFactor: 1, mobile: false }); await wait(1200) }
const openSettings = async (side, wait) => {
  await side.waitText("Issues and PRs", { timeoutMs: 30_000 }); await wait(1500)
  await side.click({ label: "Settings" })
  await side.wait({ sel: "input[placeholder='Search settings']" }); await wait(900)
}
const record = async (side, note, shot, tag) => { note(tag + " inputs", await inputs(side)); note(tag + " texts", await texts(side, 330)); await shot(tag) }
export const scenarios = [
  { name: "key", run: async (side, { note, shot, wait }) => {
    await openSettings(side, wait)
    await side.click({ x: 205, y: 771 }); await wait(1200)
    await side.click({ text: "Connect provider" }); await wait(1000)
    await side.click({ text: "OpenRouter" }); await wait(1500)
    await size(side, 1454, wait); await record(side, note, shot, "wide")
    await size(side, 860, wait); await record(side, note, shot, "narrow")
  } },
  { name: "instances", setup: async ({ net }) => {
    await net.fault({ match: "/api/source-control/instances", status: 200, body: { instances: [{ provider: "github", instance: "https://ghe-one.example.com" }, { provider: "github", instance: "https://ghe-two.example.com" }, { provider: "github", instance: "https://ghe-three.example.com" }] } })
    await net.fault({ match: "/api/source-control/github/auth/status", status: 200, body: status("github") })
    await net.fault({ match: "/api/source-control/gitlab/auth/status", status: 200, body: status("gitlab") })
  }, run: async (side, { note, shot, wait }) => {
    await openSettings(side, wait)
    const nav = (await side.find({ text: "Integrations" })).filter(({ x }) => x > 100)[0]
    await side.click({ x: nav.cx, y: nav.cy })
    await side.wait({ contains: "Connect a GitHub account for pull requests and issues." }); await wait(700)
    await size(side, 1454, wait)
    for (const name of ["GitLab", "GitHub"]) {
      const card = (await side.find({ text: name }))[0]
      await side.click({ x: card.cx, y: card.cy }); await wait(1800)
      await record(side, note, shot, name + " wide")
      await size(side, 860, wait); await record(side, note, shot, name + " narrow"); await size(side, 1454, wait)
      if (name === "GitLab") { await side.click({ text: "Add instance" }); await wait(800); await record(side, note, shot, "add form wide"); await size(side, 860, wait); await record(side, note, shot, "add form narrow"); await size(side, 1454, wait) }
      const again = (await side.find({ text: name }))[0]
      await side.click({ x: again.cx, y: again.cy }); await wait(900)
    }
  } },
]
