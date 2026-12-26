// Phone: files picked from the closed composer, with and without typed words, through sending and a reload.
// Only the composer and the sent message are noted: the reply streams meanwhile, so its words change with every run.
import { mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
const NAME = "attached-photo.png"
const PHOTO = join(mkdtempSync(join(tmpdir(), "phone-attach-")), NAME)
writeFileSync(PHOTO, Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64"))
const FIELD = { x: 230, y: 768 }
const run = async (side, { note, shot, wait }) => {
  const { client } = side.page
  let chooser = null
  client.on("Page.fileChooserOpened", (event) => { chooser = event })
  await client.send("Page.enable"); await client.send("Page.setInterceptFileChooserDialog", { enabled: true })
  const ready = async () => { await side.wait({ label: "Open sessions and projects" }, { timeoutMs: 45_000 }); await wait(3500) }
  const tap = async ({ x, y }, ms = 900) => {
    await client.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] }); await wait(50)
    await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); await wait(ms)
  }
  const tapOn = async (spec, ms) => {
    await side.wait(spec)
    const [at] = (await side.find(spec)).filter(({ cx, cy }) => cx > 0 && cx < 390 && cy > 0 && cy < 844)
    if (!at) throw Error(`nothing on screen for ${JSON.stringify(spec)}`)
    await tap({ x: Math.round(at.cx), y: Math.round(at.cy) }, ms)
  }
  const attach = async (choice) => {
    chooser = null
    await tapOn({ label: "Add attachment" }); await tapOn({ text: choice })
    for (let i = 0; i < 30 && !chooser; i++) await wait(100)
    if (!chooser) throw Error("no file chooser opened")
    await client.send("DOM.setFileInputFiles", { files: [PHOTO], backendNodeId: chooser.backendNodeId }); await wait(1800)
  }
  const open = async () => { if (!(await side.find({ label: "Start a goal with the next message" })).length) await tap(FIELD, 1200) }
  const files = (texts, inside) => texts.filter(({ text, box }) => inside(box) && text.includes(NAME)).length
  // React keeps a file as an element inside the field, NSH as its name in the field's text.
  const fields = () => side.evaluate(`(() => { const out = []; const walk = (n) => { for (const e of n.querySelectorAll("*")) { if (e.shadowRoot) walk(e.shadowRoot); if (e.matches("textarea") || e.isContentEditable && !e.parentElement?.isContentEditable) out.push(e.value ?? e.textContent) } }; walk(document); return out })()`)
  const composer = async (name, words) => {
    await shot(name); await open()
    const held = await fields()
    note(`${name}: files`, Math.max(...held.map((text) => text.split(NAME).length - 1)))
    if (words) note(`${name}: words kept`, held.some((text) => text.includes(words)))
    await shot(`${name}, open`)
  }
  await ready()
  await attach("Take photo"); await composer("photo")
  await side.evaluate("location.reload()"); await wait(2500); await ready(); await composer("photo after a reload")
  await attach("Attach files"); await composer("second file")
  await side.type("look at it"); await wait(700); await composer("typed beside files", "look at it")
  await tapOn({ label: "Send message" }, 3000)
  const sent = await side.texts()
  note("sent: files", files(sent, ({ y }) => y < 470)); note("sent: words", sent.some(({ text, box }) => box.y < 470 && text.includes("look at it"))); await shot("sent")
  await composer("composer after sending")
  await side.type("Keep these words"); await wait(700); await attach("Take photo"); await composer("photo beside words", "Keep these words")
  await side.evaluate("location.reload()"); await wait(2500); await ready(); await composer("both after a reload", "Keep these words")
}
export const scenarios = [{ name: "attach", touch: true, width: 390, height: 844, run }]
