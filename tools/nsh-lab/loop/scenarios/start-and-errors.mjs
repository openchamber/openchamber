const PASSWORD = { sel: "input[type=password]" }
const ANSWER = "пауза між повторами"
const MISSING = "?session=ses_doesnotexist0000000000001"
const main = ({ sessions }) => `?session=${sessions.main}`
const lock = async ({ net }) => {
  await net.fault({ match: "/auth/session", method: "GET", status: 401, body: { authenticated: false, locked: true } })
  await net.fault({ match: "/api/", status: 401, body: { error: "UI authentication required" } })
}
const shows = async (side, text) => (await side.text()).includes(text)
const opensNewChat = async (side, { note, wait, shot }) => {
  await wait(8000)
  await shot("new chat")
  note("new chat opens", await shows(side, "What are we working on?"))
  note("no load error", !(await shows(side, "could not be loaded")))
}

export const scenarios = [
  { name: "link to a missing chat", expectedConsole: () => true, query: () => MISSING, run: opensNewChat },
  { name: "link to a missing chat on a phone", expectedConsole: () => true, touch: true, width: 390, height: 844, query: () => MISSING, run: opensNewChat },
  {
    name: "text typed before the server says the chat is missing",
    expectedConsole: () => true,
    query: () => MISSING,
    setup: async ({ net }) => net.fault({ match: "/api/session/ses_doesnotexist", method: "GET", delay: 5000 }),
    run: async (side, { note, wait, shot }) => {
      await side.waitText("What are we working on?", { timeoutMs: 40_000 })
      const field = (await side.find({ sel: ".cm-content, textarea, [data-testid=composer-input], [contenteditable=plaintext-only]" })).at(-1)
      await side.click({ x: field.x + 60, y: field.y + 10 })
      await side.type("typed early")
      await wait(9000)
      await shot("typed")
      note("new chat opens", await shows(side, "What are we working on?"))
      note("text kept", await side.evaluate(`(()=>{let found=false;const walk=(root)=>{for(const node of root.querySelectorAll("*")){if((node.value??"").includes?.("typed early")||(node.childElementCount===0&&node.textContent.includes("typed early")))found=true;if(node.shadowRoot)walk(node.shadowRoot)}};walk(document);return found})()`))
    },
  },
  {
    name: "new chat panels",
    query: () => "",
    run: async (side, { note, wait, shot }) => {
      await side.waitText("What are we working on?", { timeoutMs: 40_000 })
      await wait(6000)
      note("tab title", await side.evaluate("document.title"))
      await side.click({ label: "Git" })
      await wait(3000)
      note("Git reads the new chat's own folder", await shows(side, "This directory is not a Git repository"))
      await side.click({ label: "Terminal" })
      await wait(3000)
      await shot("terminal")
      await side.click({ text: "Issues and PRs" })
      await wait(3000)
      await shot("issues")
      note("project button", (await side.find({ label: "Project" })).map(({ y }) => Math.round(y)))
    },
  },
  {
    name: "settings link behind the sign-in",
    expectedConsole: () => true,
    setup: lock,
    query: ({ sessions }) => `?session=${sessions.main}&settings=appearance`,
    run: async (side, { note, wait, shot, net }) => {
      await side.wait(PASSWORD)
      await wait(1500)
      await shot("locked")
      await net.clear()
      await net.fault({ match: "/auth/session", method: "POST", status: 200, body: { authenticated: true } })
      await side.click(PASSWORD)
      await side.type("ok")
      const field = (await side.find(PASSWORD))[0]
      await side.click({ x: 871, y: field.cy })
      await wait(8000)
      await shot("settings")
      note("settings open", await shows(side, "Color mode"))
    },
  },
  {
    name: "history fails, then loads",
    expectedConsole: () => true,
    query: main,
    run: async (side, { note, wait, shot, net }) => {
      await side.waitText(ANSWER, { timeoutMs: 40_000 })
      await wait(4000)
      await net.fault({ match: "/message", method: "GET", status: 500, body: { error: "broken" } })
      await side.click({ contains: "Sidebar: keep" })
      await wait(6000)
      note("error shows", await shows(side, "Session could not be loaded"))
      await net.clear()
      await side.click({ text: "Try again" })
      await wait(5000)
      await shot("loaded")
      note("Context has its numbers", (await side.texts()).filter(({ text, box }) => box.x > 1000 && /^\$|%/.test(text)).length > 0)
    },
  },
]
