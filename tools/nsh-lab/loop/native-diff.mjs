// What `loop compare --native` makes of two readings of one unit: page DOM in Chrome and the app's GTK window.
// Both are brought into one form: parts, each with its box, fill, opacity and the texts that no closer part holds. A part is what has
// a test id, and in it whatever draws without one: a picture, a field, a fill. A wrapper that draws nothing may be on one side only.
// Pure functions without a browser, so tests/test_native_diff.mjs can check them.

/** GTK gives a view whole pixels and rounds its absolute edges, so less than this is the rounding. */
export const ROUNDING = 1
/** A channel of 8 bits. Chrome mixes translucent theme colors in floating point, the engine in bytes. */
export const COLOR = 1

const rgba = (hex) => [1, 3, 5, 7].map((at) => Number.parseInt(hex.slice(at, at + 2) || "ff", 16))
export const alike = (one, other) => {
  if (!one || !other) return !(one && rgba(one)[3]) && !(other && rgba(other)[3])
  const [a, b] = [rgba(one), rgba(other)]
  return a[3] === 0 && b[3] === 0 || a.every((value, at) => Math.abs(value - b[at]) <= COLOR)
}

const HIDDEN = /[\uFFFC\u2060\u200B]/g
export const plain = (text) => text.replace(HIDDEN, "").replace(/\s+/g, " ").trim()
const letters = (text) => [...text.replace(HIDDEN, "")].filter((letter) => letter.trim())
const hex = (value) => `#${(value >>> 0).toString(16).padStart(8, "0")}`

/** How far under the top of a line Chrome puts its letters. It rounds the font's ascent and descent and the space over them down to whole
 *  pixels, where GTK keeps the fractions, so by itself every text would stand up to 2 px off. */
const browserAscent = ({ height, runs: [{ ascent, descent }] }) => Math.round(ascent) + Math.floor((height - Math.round(ascent) - Math.round(descent)) / 2)

const DRAWS = { image: "picture", input: "field", scroll: "fill", view: "fill", text: "fill" }
/** The name of a part without a test id, or null if it draws nothing itself. */
export const unnamed = (holder, tag, fill, box) => {
  const kind = DRAWS[tag] ?? "fill"
  return holder && box.width > 0 && box.height > 0 && (kind !== "fill" || fill && rgba(fill)[3]) ? `${holder} › ${kind}` : null
}

/** gtk.layout.json in the common form. */
export const nativeParts = ({ nodes }) => {
  const byId = new Map(nodes.map((node) => [node.id, node]))
  const holder = (node) => {
    for (let at = byId.get(node.parent); at; at = byId.get(at.parent)) if (at.testID) return at.id
    return null
  }
  const parts = new Map(nodes.flatMap((node) => {
    const parent = holder(node), name = node.testID ?? unnamed(byId.get(parent)?.testID, node.kind.toLowerCase(), node.background, node.bounds)
    return name ? [[node.id, { id: node.id, testID: name, parent, box: node.bounds, fill: node.background, opacity: node.effectiveOpacity, texts: [] }]] : []
  }))
  const loose = []
  for (const node of nodes) {
    if (!node.text?.text.trim()) continue
    const own = node.testID ? node.id : holder(node), content = node.nativeText ?? node.text.text
    const lines = (node.textLines ?? []).map((line) => ({
      text: plain(content.slice(line.start, line.end)), x: line.x, y: line.y, width: line.width, height: line.height, baseline: line.y + browserAscent(line), foreign: !/^Noto Sans |Mono/.test(line.runs[0].font),
      cut: line.runs.some((run) => run.ellipsis),
      runs: line.runs.filter((run) => !run.ellipsis).sort((a, b) => a.text_start - b.text_start).map((run) => ({
        letters: letters(content.slice(run.text_start, run.text_end)).length, color: hex(run.color), size: Number(/(\d+(?:\.\d+)?)px/.exec(run.font)?.[1]), weight: run.weight,
      })),
    }))
    ;(parts.get(own)?.texts ?? loose).push({ text: plain(node.text.text), opacity: node.effectiveOpacity, lines })
  }
  return { parts: [...parts.values()], loose }
}

/** The style of each letter of a line. */
const styles = (runs) => runs.flatMap((run) => Array.from({ length: run.letters }, () => run))
const number = (value) => String(Math.round(value * 10) / 10)
const quoted = (text) => JSON.stringify(text.length > 60 ? `${text.slice(0, 59)}…` : text)

/** `from` and `to` are the boxes that hold the two: where a text stands counts from there, or a part that moved is told twice. */
const compareText = (page, native, add, from, to) => {
  const say = (line) => `${line.text}${line.cut ? "…" : ""}`
  if (Math.abs(page.opacity - native.opacity) > 0.005) add("text opacity", number(page.opacity * 100) + "%", number(native.opacity * 100) + "%")
  // Where a line is cut the two may show a letter more or less, and what counts is that both cut it.
  const cut = page.lines.length === native.lines.length && page.lines.every((line, at) => line.cut && native.lines[at].cut)
  if (!cut && page.lines.map(say).join("\n") !== native.lines.map(say).join("\n")) {
    const at = page.lines.findIndex((line, index) => !native.lines[index] || say(line) !== say(native.lines[index]))
    const show = (lines) => `${lines.length} ${lines.length === 1 ? "line" : "lines"}, ${lines[Math.max(at, 0)] ? quoted(say(lines[Math.max(at, 0)])) : "none"} as line ${Math.max(at, 0) + 1}`
    add("line break", show(page.lines), show(native.lines))
    return
  }
  for (const [at, line] of page.lines.entries()) {
    const other = native.lines[at], where = page.lines.length > 1 ? ` of line ${at + 1}` : ""
    if (Math.abs(line.width - other.width) >= ROUNDING && !cut) add(`text width${where}`, number(line.width), number(other.width))
    // For letters that the system font lacks, Chrome keeps the line of the system font and GTK takes that of the other font.
    for (const [what, side, axis, least] of [["text left", "x", "x", ROUNDING], ["baseline", "baseline", "y", other.foreign ? 2 * ROUNDING : ROUNDING]]) {
      if (Math.abs(line[side] - from[axis] - other[side] + to[axis]) >= least) add(`${what}${where}`, number(line[side]), number(other[side]))
    }
    const [mine, theirs] = [styles(line.runs), styles(other.runs)]
    for (const [what, same, show] of [["text color", alike, String], ["text size", (a, b) => Math.abs(a - b) <= 0.05, String], ["text weight", (a, b) => a === b, String]]) {
      const key = what.slice(5), index = mine.findIndex((style, letter) => theirs[letter] && !same(style[key], theirs[letter][key]))
      if (index >= 0) add(`${what}${where}`, show(mine[index][key]), show(theirs[index][key]))
    }
  }
}

/** [{ part, what, page, native }] of one theme. */
export const differences = (page, native) => {
  const rows = [], pairs = [], moved = new Map()
  const listed = (parts) => {
    const names = new Map()
    for (const part of parts) names.set(part.testID, [...names.get(part.testID) ?? [], part])
    return names
  }
  const [ours, theirs] = [listed(page.parts), listed(native.parts)]
  for (const [name, found] of theirs) if (!ours.has(name)) rows.push({ part: name, what: "part", page: "not drawn", native: size(found[0].box) })
  const partner = new Map()
  for (const [name, found] of ours) {
    const other = theirs.get(name) ?? []
    if (!other.length) rows.push({ part: name, what: "part", page: size(found[0].box), native: "not drawn" })
    else if (other.length === found.length) for (const [at, part] of found.entries()) partner.set(part.id, other[at])
    else {
      rows.push({ part: name, what: "part", page: `${found.length} of them`, native: `${other.length} of them` })
      const near = found.flatMap((part) => other.map((two) => [Math.abs(part.box.x - two.box.x) + Math.abs(part.box.y - two.box.y), part, two])).sort((a, b) => a[0] - b[0])
      const taken = new Set()
      for (const [, part, two] of near) if (!partner.has(part.id) && !taken.has(two)) taken.add(partner.set(part.id, two) && two)
    }
  }
  for (const part of page.parts) {
    const other = partner.get(part.id)
    if (!other) continue
    pairs.push([part, other])
    const add = (what, one, two) => rows.push({ part: part.testID, what, page: one, native: two })
    if (part.engine) add("drawn by", "the engine, beside the page", "the app")
    // A part that only moves with the one around it, or with the part before it there, is not named again.
    const around = moved.get(part.parent) ?? { x: 0, y: 0 }, shift = { ...around }
    for (const [axis, side, what] of [["x", "width", "left"], ["y", "height", "top"]]) {
      const off = part.box[axis] - other.box[axis], before = around[`next ${axis}`] ?? around[axis]
      if (Math.abs(off - before) >= ROUNDING && Math.abs(off - around[axis]) >= ROUNDING) add(what, number(part.box[axis]), number(other.box[axis]))
      if (Math.abs(off) >= ROUNDING || Math.abs(around[axis]) >= ROUNDING) {
        shift[axis] = off
        around[`next ${axis}`] = off
      } else shift[axis] = 0
      delete shift[`next ${axis}`]
      if (Math.abs(part.box[side] - other.box[side]) >= ROUNDING) add(side, number(part.box[side]), number(other.box[side]))
    }
    moved.set(part.parent, around)
    moved.set(part.id, shift)
    const area = part.box.width * part.box.height
    if (area && !alike(part.fill, other.fill)) add("fill", part.fill ?? "none", other.fill ?? "none")
    if (Math.abs(part.opacity - other.opacity) > 0.005) add("opacity", number(part.opacity * 100) + "%", number(other.opacity * 100) + "%")
    texts(part.texts, other.texts, add, part.box, other.box)
  }
  texts(page.loose, native.loose, (what, one, two) => rows.push({ part: "(no part)", what, page: one, native: two }), { x: 0, y: 0 }, { x: 0, y: 0 })
  return { rows, pairs }
}

const size = (box) => `${number(box.width)} × ${number(box.height)}`

const texts = (page, native, add, from, to) => {
  const left = [...native]
  for (const text of page) {
    const at = left.findIndex((other) => other.text === text.text)
    if (at < 0) add("text", quoted(text.text), "not drawn")
    else compareText(text, left.splice(at, 1)[0], add, from, to)
  }
  for (const text of left) add("text", "not drawn", quoted(text.text))
}

const at = (image, x, y) => x < 0 || y < 0 || x >= image.width || y >= image.height ? -1 : (y * image.width + x) * image.channels
/** How far the pixel is from the nearest shade that the other picture has within one pixel of the same place, and how much that place varies. */
const near = (one, from, two, x, y) => {
  let most = 0, contrast = 0
  for (let channel = 0; channel < 3; channel += 1) {
    let low = 255, high = 0
    for (let dy = -1; dy <= 1; dy += 1) for (let dx = -1; dx <= 1; dx += 1) {
      const to = at(two, x + dx, y + dy)
      if (to >= 0) low = Math.min(low, two.pixels[to + channel]), high = Math.max(high, two.pixels[to + channel])
    }
    const value = one.pixels[from + channel]
    most = Math.max(most, low - value, value - high)
    contrast = Math.max(contrast, high - low)
  }
  return [most, contrast]
}

/** For each pair the share of its pixels that differ by more than SHADE, apart for its letters and all others. The two smooth
 *  edges differently and may round a letter's place differently, so a shade counts as found when it is within a pixel of its place, and
 *  the share is that of the pixels at an edge or off: of the whole field a missing word would be next to nothing.
 *  Every pixel counts for the last part over it, so a wrong icon is not blamed on all that holds it. Each part is laid on its
 *  partner, so a shift that is named already does not come again as pixels. */
export const pixels = (page, native, pairs, mark = null) => {
  const owner = new Int32Array(page.width * page.height).fill(-1), letters = new Uint8Array(page.width * page.height)
  const fill = (box, grow, put) => {
    for (let y = Math.max(0, Math.floor(box.y - grow)); y < Math.min(page.height, Math.ceil(box.y + box.height + grow)); y += 1) {
      for (let x = Math.max(0, Math.floor(box.x - grow)); x < Math.min(page.width, Math.ceil(box.x + box.width + grow)); x += 1) put(y * page.width + x)
    }
  }
  for (const [index, [part]] of pairs.entries()) {
    const field = Number(part.tag === "input")
    fill(part.box, 0, (pixel) => { owner[pixel] = index; letters[pixel] = field })
    for (const { lines } of part.texts) for (const line of lines) fill(line, 1, (pixel) => { owner[pixel] = index; letters[pixel] = 1 })
  }
  const found = pairs.map(() => ({ text: [0, 0], rest: [0, 0] }))
  for (let pixel = 0; pixel < owner.length; pixel += 1) {
    if (owner[pixel] < 0) continue
    const [part, other] = pairs[owner[pixel]], x = pixel % page.width, y = (pixel - x) / page.width
    const toX = x + Math.round(other.box.x) - Math.round(part.box.x), toY = y + Math.round(other.box.y) - Math.round(part.box.y)
    const kind = letters[pixel] ? "text" : "rest", shade = SHADE[kind]
    const from = pixel * page.channels, to = at(native, toX, toY), count = found[owner[pixel]][kind]
    let off = 255, contrast = 0
    if (to >= 0) {
      const [one, two] = [near(page, from, native, toX, toY), near(native, to, page, x, y)]
      off = Math.max(one[0], two[0])
      contrast = Math.max(one[1], two[1])
    }
    if (Math.max(off, contrast) > shade) count[1] += 1
    if (off <= shade) continue
    count[0] += 1
    mark?.(x, y)
  }
  return found
}

/** Of 255. Letters are smoothed differently. At all other edges no part of `button` and `card`, which agree in every box, is off by
 *  more than 6, and a faint border on the page's own color is only some 15 away from it. */
export const SHADE = { text: 24, rest: 6 }
/** The largest share a correct part had: 18% at the letters of `input-value`, 10% at those of `button`, 13% in an icon. */
export const LETTERS = 0.25, REST = 0.15
/** Corners and the ends of a stroke, on parts that have next to no edges. */
const SPECKS = 8

/** Rows for the parts whose pixels are off in one of the themes by more than smoothing explains. */
export const wrongPixels = (found, pairs) => found.flatMap(({ text, rest }, index) => [["letters", text, LETTERS], ["picture", rest, REST]]
  .filter(([, [off, all], most]) => off > SPECKS && off / all > most)
  .map(([what, [off, all]]) => ({ part: pairs[index][0].testID, what: `pixels of the ${what}`, page: `${Math.round(off / all * 100)}% differ`, native: `${off} of ${all}` })))

/** The table of a unit. Rows that say the same in both themes stand once, and pixels with the share of the first. */
export const table = (unit, themes, everything) => {
  const rows = new Map()
  for (const [theme, found] of Object.entries(themes)) {
    const seen = new Map()
    for (const row of found) {
      const said = JSON.stringify(row.what.startsWith("pixels") ? [row.part, row.what] : [row.part, row.what, row.page, row.native])
      // Two parts of one name can say the same in one theme, and each is a row.
      seen.set(said, (seen.get(said) ?? 0) + 1)
      const key = `${said} ${seen.get(said)}`
      rows.set(key, { ...rows.get(key) ?? row, theme: rows.has(key) ? "" : theme })
    }
  }
  const all = [...rows.values()], shown = everything ? all : all.slice(0, 100)
  const cells = [["part", "property", "page DOM", "native", "theme"], ...shown.map((row) => [row.part, row.what, row.page, row.native, row.theme])]
  const widths = cells[0].map((_, column) => Math.min(70, Math.max(...cells.map((row) => row[column].length))))
  return {
    count: all.length,
    lines: [`# ${unit}: ${all.length} differences between page DOM and native`, ...(all.length ? cells.map((row) => row.map((cell, at) => cell.padEnd(widths[at])).join("  ").trimEnd()) : []),
      ...(all.length > shown.length ? [`${all.length - shown.length} more lines, all of them with: loop compare --native ${unit} --all`] : [])],
  }
}
