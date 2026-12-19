import { readFileSync } from "node:fs"

const vocabulary = JSON.parse(readFileSync(new URL("../../../scripts/verify/vocabulary.json", import.meta.url), "utf8"))
const target = (key, text) => ({
  selector: vocabulary[key].selector.replace("{surface}", "git").replace("{path}", "src/api/retry.ts"),
  text,
})

async function visible(page, key, text) {
  const query = page.query({ ...target(key, text), inView: true })
  if (!await page.poll(`${query}.length > 0`, 60_000)) throw new Error(`Missing ${key} ${text ?? ""}`)
}

async function point(page, key, text, method = "click") {
  if (!(await page[method](target(key, text), 20_000))?.hits) throw new Error(`Cannot ${method} ${key}`)
}

async function toggle(page, layout) {
  await point(page, "diff.file", "retry.ts", "hover")
  await point(page, "diff.sideBySide")
  await visible(page, `diff.${layout}`)
  await visible(page, "diff.added", "const isAbortError")
}

export async function openView(page, url, { view, measure, time, capture }) {
  await page.client.send("Page.addScriptToEvaluateOnNewDocument", {
    source: `performance.setResourceTimingBufferSize(20000); localStorage.setItem("pwa-install-toast-dismissed", "true")`,
  })
  await time("navigate", () => page.navigate(url))
  await time("chat", () => visible(page, "chat.answer", "Змінені файли"))
  await time("interactive", async () => {
    if (!(await page.point(target("composer.editor"), 20_000))?.hits) throw new Error("Composer unavailable")
    if (!measure) return
    const timing = await page.evaluate(`(async () => {
      const frame = () => new Promise(requestAnimationFrame)
      const a = await frame()
      let b = a
      for (let i=0; i<4; i++) b = await frame()
      const modules = performance.getEntriesByType('resource').filter(r => r.initiatorType === 'script')
      return { frameMs: Math.round((b-a)/4), scripts: modules.length, lastScriptMs: Math.round(Math.max(...modules.map(r=>r.responseEnd))) }
    })()`)
    if (!timing.scripts || timing.frameMs <= 0 || timing.frameMs > 250) throw new Error(`Invalid capture ${JSON.stringify(timing)}`)
    console.log(JSON.stringify(timing))
  })
  await capture("chat")
  if (view !== "chat") {
    await time("diff", async () => {
      await point(page, "panel.surface")
      await point(page, "diff.expandPanel")
      await point(page, "diff.treeRow")
      await visible(page, "diff.unified")
      await visible(page, "diff.added", "const isAbortError")
    })
    await capture("diff")
    if (measure || view === "split") {
      await time("split", () => toggle(page, "split"))
      await capture("split")
      if (view === "diff") await time("unified", () => toggle(page, "unified"))
    }
  }
  if (page.sourceUpdates.length || page.consoleErrors.length) {
    throw new Error(`Page changed or failed: ${[...page.sourceUpdates, ...page.consoleErrors].join("; ")}`)
  }
}
