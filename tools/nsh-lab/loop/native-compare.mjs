// Draws units on page DOM in Chrome and in the app's own GTK window, and prints in what they differ. `loop compare --native` runs it.
//   node native-compare.mjs HOST SITE OUT [--all] UNIT...
// SITE holds the bundle of tests/native_entry.py on the base's engine, `.nsh/layout-dump` the same entry as bytecode for HOST.
import { spawn } from "node:child_process"
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import process from "node:process"
import { differences, nativeParts, pixels, table, unnamed, wrongPixels } from "./native-diff.mjs"
import { serve } from "./proxy.mjs"

const [host, site, out, ...rest] = process.argv.slice(2)
const everything = rest.includes("--all"), units = rest.filter((unit) => unit !== "--all")
const REPO = process.env.LOOP_REPO, NSH = join(REPO, "packages/nsh")
const { startBrowser } = await import(join(REPO, "scripts/verify/browser.mjs"))
const { reservePort } = await import(join(REPO, "scripts/perf/cdp.mjs"))
const { decodePng, encodePng } = await import(join(REPO, "scripts/reference/png.mjs"))

const WIDTH = 1280, HEIGHT = 800, HIGHEST = 16000, THEMES = ["light", "dark"]
const DIFFERENT = 10, NO_READING = 11
// GTK draws the system font in the weight that was asked for, so Chrome gets every weight of the same family here. Hebrew and Arabic,
// which that family lacks, come from the family that GTK takes for them.
const WEIGHTS = ["Thin", "ExtraLight", "Light", "Regular", "Medium", "SemiBold", "Bold", "ExtraBold", "Black"]
const face = (family, file, weight, more) => `@font-face{font-family:"${family}";src:local("${file}");font-weight:${weight};${more}}`
const FACES = ["-apple-system", "BlinkMacSystemFont"].flatMap((family) => WEIGHTS.flatMap((name, at) => [
  face(family, `Noto Sans ${name}`, (at + 1) * 100, "font-style:normal"),
  face(family, `Noto Sans ${name === "Regular" ? "" : `${name} `}Italic`, (at + 1) * 100, "font-style:italic"),
  face(family, `DejaVu Sans${at > 4 ? " Bold" : ""}`, (at + 1) * 100, "font-style:normal;unicode-range:U+590-6FF,U+FB1D-FDFF,U+FE70-FEFC"),
])).join("")
const wait = (ms) => new Promise((done) => setTimeout(done, ms))

/** Runs in the page. The parts with a test id in the order of the page, in the form of native-diff.mjs. */
const read = () => {
  const roots = [document]
  for (const root of roots) for (const element of root.querySelectorAll("*")) if (element.shadowRoot) roots.push(element.shadowRoot)
  const all = (selector) => roots.flatMap((root) => [...root.querySelectorAll(selector)])
  const up = (element) => element.parentElement ?? element.getRootNode().host ?? null
  const probe = document.createElement("i")
  document.head.append(probe)
  const color = (css) => {
    probe.style.color = ""
    probe.style.color = `color(from ${css} srgb r g b / alpha)`
    const found = /^color\(srgb (\S+) (\S+) (\S+)(?: \/ (\S+))?\)$/.exec(getComputedStyle(probe).color)
    return `#${found.slice(1).map((value) => Math.round(Math.min(1, Math.max(0, value === undefined ? 1 : Number(value) || 0)) * 255).toString(16).padStart(2, "0")).join("")}`
  }
  const opacity = (element) => { let product = 1; for (let at = element; at; at = up(at)) product *= Number(getComputedStyle(at).opacity); return product }
  const box = ({ x, y, width, height }) => ({ x, y, width, height })
  const seen = (element) => element.checkVisibility({ visibilityProperty: true })
  const elements = all("*").filter((element) => (element.$page || element.dataset?.testid) && seen(element)), ids = new Map(elements.map((element, at) => [element, at]))
  const holder = (element) => { for (let at = element; at; at = up(at)) if (at.dataset?.testid && ids.has(at)) return ids.get(at); return null }
  const parts = elements.map((element, id) => ({
    id, testID: element.dataset.testid ?? null, tag: element.$page?.tag, parent: up(element) ? holder(up(element)) : null, box: box(element.getBoundingClientRect()),
    fill: color(getComputedStyle(element).backgroundColor), opacity: opacity(element), engine: !element.$page, texts: [],
  }))
  // A text is what one block holds: spans in it are runs of the same text.
  const blocks = new Map()
  for (const root of all(".pg")) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!node.data || !seen(node.parentElement)) continue
      let block = node.parentElement
      while (getComputedStyle(block).display === "inline") block = block.parentElement
      blocks.set(block, [...blocks.get(block) ?? [], node])
    }
  }
  const loose = [], range = document.createRange(), pen = document.createElement("canvas").getContext("2d"), ascents = new Map()
  const ascent = (style) => {
    const font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`
    if (!ascents.has(font)) ascents.set(font, (pen.font = font, Math.round(pen.measureText("x").fontBoundingBoxAscent)))
    return ascents.get(font)
  }
  for (const [block, nodes] of blocks) {
    if (!nodes.some((node) => node.data.trim())) continue
    const lines = []
    for (const node of nodes) {
      const style = getComputedStyle(node.parentElement)
      const run = { color: color(style.color), size: Number.parseFloat(style.fontSize), weight: Number(style.fontWeight) }
      let at = 0
      for (const letter of node.data) {
        range.setStart(node, at)
        range.setEnd(node, at += letter.length)
        const rect = [...range.getClientRects()].findLast(({ width }) => width > 0)
        if (!rect) { if (lines.length) lines.at(-1).text += letter; continue }
        const middle = rect.y + rect.height / 2
        let line = lines.at(-1)
        if (!line || Math.abs(middle - line.middle) > rect.height / 2) lines.push(line = { text: "", middle, left: Infinity, right: -Infinity, top: rect.top, bottom: rect.bottom, baseline: rect.top + ascent(style), runs: [] })
        line.text += letter
        if (!letter.trim()) continue
        Object.assign(line, { left: Math.min(line.left, rect.left), right: Math.max(line.right, rect.right) })
        const last = line.runs.at(-1)
        if (last?.run === run) last.letters += 1
        else line.runs.push({ run, letters: 1 })
      }
    }
    const style = getComputedStyle(block), clipped = block.scrollWidth > block.clientWidth && style.textOverflow === "ellipsis"
    const lineBox = block.getBoundingClientRect()
    const text = {
      text: nodes.map((node) => node.data).join("").replace(/\s+/g, " ").trim(), opacity: opacity(block),
      lines: lines.filter((line) => line.text.trim()).map((line) => ({
        text: line.text.replace(/\s+/g, " ").trim(), x: Math.max(line.left, clipped ? lineBox.left : -Infinity), y: line.top, height: line.bottom - line.top, baseline: line.baseline,
        width: Math.min(line.right, clipped ? lineBox.right : Infinity) - Math.max(line.left, clipped ? lineBox.left : -Infinity), cut: clipped, runs: line.runs.map(({ run, letters }) => ({ ...run, letters })),
      })),
    }
    ;(parts[holder(block)]?.texts ?? loose).push(text)
  }
  probe.remove()
  const windows = [window, ...Array.from(window.frames)]
  const lacks = windows.flatMap((each) => { try { return [...each.__pageLacks ?? []] } catch { return [] } })
  return { parts, loose, lacks: [...new Set(lacks)], roots: all(".pg").length, end: Math.max(0, ...parts.map((part) => part.box.y + part.box.height)) }
}

const settled = async (page, unit) => {
  let last = "", same = 0, reading = null
  for (const end = Date.now() + 40_000; Date.now() < end;) {
    reading = await page.evaluate(`(${read})()`)
    const now = JSON.stringify(reading)
    same = now === last && reading.parts.length ? same + 1 : 0
    // Icons are fetched after their element stands.
    if (same >= 4) return reading
    last = now
    await wait(150)
  }
  const errors = page.consoleErrors.map((error) => `\n    ${error.slice(0, 400)}`).join("")
  throw new Error(reading?.parts.length ? "the page still moves after 40 s" : `page DOM drew nothing of ${unit}${errors}`)
}

const drawPage = async (browser, port, unit, theme, file, least) => {
  const page = await browser.newPage()
  try {
    const { client } = page
    const metrics = (height) => client.send("Emulation.setDeviceMetricsOverride", { width: WIDTH, height, deviceScaleFactor: 1, mobile: false })
    await client.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: theme }, { name: "prefers-reduced-motion", value: "reduce" }] })
    await metrics(least)
    await page.navigate(`http://127.0.0.1:${port}/?page-dom=settings&unit=${unit}`)
    let reading = await settled(page, unit), height = least
    if (reading.end > least) {
      height = Math.ceil(reading.end) + 16
      if (height > HIGHEST) throw new Error(`it is ${height} px high, and more than ${HIGHEST} are not drawn`)
      await metrics(height)
      reading = await settled(page, unit)
    }
    if (!reading.roots) throw new Error("no page root on the page, so the engine drew it")
    if (page.consoleErrors.length) throw new Error(`the page reported errors:${page.consoleErrors.map((error) => `\n    ${error.slice(0, 400)}`).join("")}`)
    await page.screenshot(file)
    const named = new Map(reading.parts.map((part) => [part.id, part.testID]))
    const parts = reading.parts.flatMap((part) => {
      const testID = part.testID ?? unnamed(named.get(part.parent), part.tag, part.fill, part.box)
      return testID ? [{ ...part, testID }] : []
    })
    return { ...reading, parts, height }
  } finally {
    await page.dispose()
  }
}

/** The GTK window under an X server of its own. */
const drawNative = async (unit, theme, height) => {
  const folder = join(out, "gtk", unit), started = []
  const child = spawn("xvfb-run", ["-a", "-s", `-screen 0 ${WIDTH}x${height}x24`, "dbus-run-session", "bun", "tools/gtk-dump/dump.mjs", "--unit", unit, "--app", NSH, "--host", host, "--out", folder,
    "--scheme", theme, "--width", String(WIDTH), "--height", String(height)], { cwd: NSH, env: { ...process.env, GDK_BACKEND: "x11", GSK_RENDERER: "cairo" }, stdio: ["ignore", "pipe", "pipe"], detached: true })
  for (const stream of [child.stdout, child.stderr]) stream.setEncoding("utf8").on("data", (text) => started.push(text))
  const late = setTimeout(() => process.kill(-child.pid, "SIGKILL"), 180_000)
  const code = await new Promise((done) => child.once("close", done))
  clearTimeout(late)
  if (code !== 0) {
    // Without what the desktop's services say when there is no desktop, and Bun's excerpt of dump.mjs.
    const said = started.join("").split("\n").filter((line) => line.trim() && !/portal|dbus|XIO|X connection|after \d+ requests|libEGL|fuse|SpiRegistry|pw\.conf|^ INFO |^\d+ \| |^\s*\^$/.test(line))
    throw new Error(`the native window did not draw it (${code ?? "stopped after 180 s"}):\n${said.slice(0, 12).join("\n")}`)
  }
  const failed = readFileSync(join(folder, theme, "console.log"), "utf8").split("\n").filter((line) => /"level":"error"|image failed/.test(line)).map((line) => JSON.parse(line).message)
  if (failed.length) throw new Error(`the native window reported errors:\n${[...new Set(failed)].slice(0, 8).join("\n")}`)
  const reading = nativeParts(JSON.parse(readFileSync(join(folder, theme, "gtk.layout.json"), "utf8")))
  if (!reading.parts.length) throw new Error("the native window drew no part of it")
  return { ...reading, end: Math.max(...reading.parts.map(({ box }) => box.y + box.height)), picture: readFileSync(join(folder, theme, "gtk.png")) }
}

const compare = async (browser, port, unit) => {
  const themes = {}, counts = { parts: 0, lines: 0 }, most = { text: 0, rest: 0 }
  const missing = new Set()
  let height = HEIGHT
  for (const theme of THEMES) {
    const file = (kind) => join(out, `${unit}.${theme}.${kind}.png`)
    let page = await drawPage(browser, port, unit, theme, file("page"), height), native = await drawNative(unit, theme, page.height)
    // The window leaves out what is below its edge, and the unit can be longer there than on the page.
    for (height = page.height; native.end > height && height < HIGHEST; native = await drawNative(unit, theme, height)) {
      height = Math.min(HIGHEST, Math.ceil(native.end) + 16)
      page = await drawPage(browser, port, unit, theme, file("page"), height)
    }
    writeFileSync(file("native"), native.picture)
    writeFileSync(join(out, `${unit}.${theme}.json`), JSON.stringify({ page, native: { parts: native.parts, loose: native.loose } }))
    for (const what of page.lacks) missing.add(what)
    const { rows, pairs } = differences(page, native)
    const [one, two] = [decodePng(readFileSync(file("page"))), decodePng(native.picture)]
    if (one.width !== two.width || one.height !== two.height) throw new Error(`the pictures have different sizes: ${one.width}×${one.height} and ${two.width}×${two.height}`)
    const diff = { width: one.width, height: one.height, channels: 3, pixels: Buffer.alloc(one.width * one.height * 3, 255) }
    const found = pixels(one, two, pairs, (x, y) => { diff.pixels.set([220, 0, 0], (y * one.width + x) * 3) })
    writeFileSync(file("diff"), encodePng(diff))
    const wrong = wrongPixels(found, pairs)
    themes[theme] = [...rows, ...wrong]
    counts.parts += pairs.length
    counts.lines += page.parts.reduce((sum, part) => sum + part.texts.reduce((lines, text) => lines + text.lines.length, 0), 0)
    for (const share of found) for (const kind of ["text", "rest"]) most[kind] = Math.max(most[kind], share[kind][0] / (share[kind][1] || 1))
  }
  for (const theme of THEMES) for (const what of missing) themes[theme].push({ part: "(the page)", what: "cannot draw", page: what, native: "" })
  const { lines, count } = table(unit, themes, everything)
  console.log(lines.join("\n"))
  console.log(`  Compared in light and dark: ${counts.parts / 2} parts, ${counts.lines / 2} lines of text. At most ${Math.round(most.text * 100)}% of a part's letters and ${Math.round(most.rest * 100)}% of its other edges differ.`)
  return count
}

mkdirSync(out, { recursive: true })
const port = await reservePort()
await serve({ port, server: () => 9, site, faces: FACES })
// With hinting Chrome gives every letter a whole number of pixels, and GTK the font's own width.
const chrome = join(out, "chrome")
writeFileSync(chrome, `#!/bin/sh\nexec "${process.env.CHROME_BINARY}" --font-render-hinting=none "$@"\n`)
chmodSync(chrome, 0o755)
const browser = await startBrowser({ chrome })
let code = 0
try {
  for (const unit of units) {
    try {
      if (await compare(browser, port, unit)) code ||= DIFFERENT
    } catch (error) {
      console.log(`# ${unit}: NOT COMPARED, which is a failure and no pass\n${error.message}`)
      code = NO_READING
    }
  }
} finally {
  await browser.stop()
}
process.exit(code)
