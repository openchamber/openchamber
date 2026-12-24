// Settings search brings one shortcut into view on the long Shortcuts page and marks its row.
export const scenarios = [{
  name: "shortcut search", run: async (side, { note, shot, state, wait }) => {
    await side.open(state, `?session=${state.sessions.main}&settings=shortcuts`)
    const search = { sel: "input[placeholder='Search settings']" }
    await side.wait(search); await wait(2500)
    const [field] = await side.find(search), right = field.x + field.w + 14
    const label = "Copy session ID"
    const inPage = async () => (await side.texts()).filter(({ text, box }) => text === label && box.x > right && box.y > field.y && box.y < 1000)
    note("in view before the search", (await inPage()).length)
    await side.click(search); await side.type(label); await wait(1000)
    const found = (await side.texts()).find(({ text, box }) => text === label && box.x < right && box.y > field.y + 30)
    if (!found) throw Error(`the search does not list ${label}`)
    await side.click({ x: Math.round(found.box.x + 10), y: Math.round(found.box.y + found.box.h / 2) }); await wait(1500)
    const [row] = await inPage()
    await shot("row")
    if (!row && side.kind === "react") throw Error(`React did not bring ${label} into view`)
    note("in view after choosing it", Boolean(row))
    note("near the middle", Boolean(row) && row.box.y > 250 && row.box.y < 600)
  },
}]
