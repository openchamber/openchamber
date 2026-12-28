// Settings > Chat > spellcheck turned on and off: the open message field starts and stops marking words without a reload.
const FIELD = { react: { sel: ".cm-content" }, nsh: { sel: "textarea, [data-testid=composer-input], [role=textbox][contenteditable], [contenteditable=plaintext-only]" } }
export const scenarios = [{
  name: "spellcheck setting",
  width: 1200, height: 900,
  run: async (side, { note, wait, kind, shot }) => {
    const field = FIELD[kind === "react" ? "react" : "nsh"]
    await side.wait(field, { timeoutMs: 30_000 }); await side.waitText("Issues and PRs", { timeoutMs: 30_000 })
    const checks = () => side.evaluate(`window.__kit.find(${JSON.stringify(field)}).at(-1)?.spellcheck`)
    note("message field checks spelling at first", await checks())
    await side.click({ label: "Settings" }); await wait(2000)
    await side.click({ sel: "input[placeholder='Search settings']" }); await side.type("spellcheck"); await wait(1500); await shot("found")
    const rows = async () => (await side.find({ text: "Enable spellcheck in text inputs" })).sort((a, b) => a.x - b.x)
    const [hit] = await rows(); await side.click({ x: hit.x + 20, y: hit.cy }); await wait(2000); await shot("setting")
    for (const name of ["on", "off"]) {
      const line = (await rows()).at(-1); await side.click({ x: line.x + 20, y: line.cy }); await wait(800)
      note(`message field checks spelling once the setting is ${name}`, await checks())
    }
  },
}]
