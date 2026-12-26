// Every printable ASCII character that the driver types arrives in a text field, in both apps.
const SEARCH = { sel: "input[placeholder='Search settings']" }
const ALL = Array.from({ length: 95 }, (_, at) => String.fromCharCode(32 + at)).join("")

export const scenarios = [{
  name: "every character on a keyboard",
  run: async (side, { note, wait }) => {
    await side.waitText("Issues and PRs", { timeoutMs: 30_000 })
    await side.click({ label: "Settings" }); await side.wait(SEARCH); await wait(1500)
    await side.click(SEARCH); await wait(300)
    // Between two letters: a key that moves or deletes instead shows as well.
    await side.type(`a${ALL}z`); await wait(500)
    const value = await side.evaluate(`(() => { const find = (root) => { for (const e of root.querySelectorAll("*")) { if (e.matches("input[placeholder='Search settings']")) return e; const inner = e.shadowRoot && find(e.shadowRoot); if (inner) return inner } }; return find(document)?.value })()`)
    note("typed", value)
    if (value !== `a${ALL}z`) throw Error(`the field has ${JSON.stringify(value)}`)
  },
}]
