import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"

const setup = async ({ net, state }) => {
  mkdirSync(join(state.project, "loop"), { recursive: true })
  for (const name of ["pets.ts", "trees.ts", "a-file-with-a-rather-long-name-for-a-narrow-panel.ts"]) writeFileSync(join(state.project, "loop", name), "export const one = 1\n")
  await net.fault({ match: "/api/git/stage", method: "POST", status: 500, body: { error: "The index is locked" } })
}
const show = (name, options) => ({
  name, theme: "dark", ...options, setup,
  run: async (side, { note, shot, wait }) => {
    await side.still({ quiet: 1500, limit: 15000 })
    const open = (await side.controls()).map(({ label }) => label).find((label) => label?.startsWith("Open workspace panel"))
    if (open) await side.click({ label: open })
    await wait(2000)
    const git = (await side.controls()).map(({ label }) => label).find((label) => /^Git(,|$)/.test(label ?? ""))
    if (!git) throw Error("No Git button")
    await side.click({ label: git }); await wait(4000)
    const texts = await side.texts()
    for (const start of ["Changes", "pets.ts", "trees.ts", "a-file-with"]) {
      const found = texts.findLast(({ text }) => text.trim().startsWith(start))
      note(start, found ? [found.box.x, found.box.y].map(Math.round) : null)
    }
    await shot("rows")
    const stage = (await side.controls()).filter(({ label }) => /^Stage /.test(label ?? "")).map(({ label, box }) => [label, ...[box.x, box.y, box.width ?? box.w, box.height ?? box.h].map(Math.round)])
    note("stage buttons", stage)
    const first = stage.find(([label]) => label.includes("pets.ts"))
    if (!first) return
    await side.click({ x: first[1] + first[3] / 2, y: first[2] + first[4] / 2 }); await wait(1200)
    const toast = (await side.texts()).filter(({ text }) => text.startsWith("The index")).filter(({ box }) => box.x > 0).map(({ text, box }) => [text.trim(), Math.round(box.x), Math.round(box.y)])
    note("toast", toast); await shot("toast")
    if (name !== "tablet") return
    await wait(6000)
    const wide = (await side.controls()).filter(({ label, box }) => /expand|full|maximi/i.test(label ?? "") && box.y < 100).map(({ label }) => label)
    note("wide button", wide); if (!wide.length) return
    await side.click({ label: wide.at(-1) }); await wait(3000)
    for (const start of ["Changes", "pets.ts", "retry.ts", "loop"]) {
      const found = (await side.texts()).filter(({ box }) => box.x > 20 && box.y > 100).findLast(({ text }) => text.trim().startsWith(start))
      note(`wide: ${start}`, found ? [found.box.x, found.box.y].map(Math.round) : null)
    }
    await shot("wide")
  },
})
export const scenarios = [show("tablet", { touch: true, width: 1024, height: 768 }), show("phone", { touch: true, width: 390, height: 844 }), show("desktop", { width: 1454, height: 841 })]
