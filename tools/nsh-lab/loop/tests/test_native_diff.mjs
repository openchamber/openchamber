// node --test tools/nsh-lab/loop/tests/test_native_diff.mjs
import assert from "node:assert/strict"
import { test } from "node:test"
import { differences, nativeParts, pixels, table, wrongPixels } from "../native-diff.mjs"

const box = (x, y, width, height) => ({ x, y, width, height })
const line = (text, more = {}) => ({ text, x: 10, baseline: 20, width: 50, height: 15, y: 9, cut: false, runs: [{ letters: text.replaceAll(" ", "").length, color: "#000000ff", size: 12, weight: 400 }], ...more })
const words = (...lines) => ({ text: lines.map(({ text }) => text).join(" "), opacity: 1, lines })
let ids = 0
const part = (testID, at, more = {}) => ({ id: ids += 1, testID, parent: null, box: at, fill: null, opacity: 1, texts: [], ...more })
const side = (...parts) => ({ parts, loose: [] })
const rows = (page, native) => differences(page, native).rows.map(({ part, what, page, native }) => [part, what, page, native])

test("rounding to whole pixels is no difference, a pixel is one", () => {
  assert.deepEqual(rows(side(part("a", box(0.4, 0, 99.6, 20))), side(part("a", box(0, 0, 100, 20)))), [])
  assert.deepEqual(rows(side(part("a", box(0, 1, 98, 20))), side(part("a", box(0, 0, 100, 20)))), [["a", "width", "98", "100"], ["a", "top", "1", "0"]])
})

test("a part on one side only is always named", () => {
  assert.deepEqual(rows(side(part("a", box(0, 0, 9, 9))), side(part("b", box(0, 0, 8, 8)))), [["b", "part", "not drawn", "8 × 8"], ["a", "part", "9 × 9", "not drawn"]])
  const icons = side(part("a › picture", box(0, 0, 9, 9)), part("a › picture", box(20, 0, 9, 9)))
  assert.deepEqual(rows(icons, side(part("a › picture", box(20, 0, 9, 9)))), [["a › picture", "part", "2 of them", "1 of them"]])
})

test("what only moves with the part around it is not named again", () => {
  const [one, two] = [part("a", box(0, 0, 90, 90)), part("a", box(0, 9, 90, 90))]
  assert.deepEqual(rows(side(one, part("b", box(5, 5, 9, 9), { parent: one.id })), side(two, part("b", box(5, 14, 9, 9), { parent: two.id }))), [["a", "top", "0", "9"]])
})

test("colors, line breaks and the place of a text", () => {
  const at = box(0, 0, 90, 90), compare = (page, native) => rows(side(part("a", at, { texts: [page] })), side(part("a", at, { texts: [native] })))
  assert.deepEqual(rows(side(part("a", at, { fill: "#101010ff" })), side(part("a", at, { fill: "#111010ff" }))), [])
  assert.deepEqual(rows(side(part("a", at, { fill: "#101010ff" })), side(part("a", at, { fill: "#131010ff" }))), [["a", "fill", "#101010ff", "#131010ff"]])
  assert.deepEqual(compare(words(line("one two")), words(line("one"), line("two"))), [["a", "line break", '1 line, "one two" as line 1', '2 lines, "one" as line 1']])
  assert.deepEqual(compare(words(line("one", { baseline: 21.5 })), words(line("one"))), [["a", "baseline", "21.5", "20"]])
  assert.deepEqual(compare(words(line("one", { runs: [{ letters: 1, color: "#000000ff", size: 12, weight: 400 }, { letters: 2, color: "#ff0000ff", size: 12, weight: 700 }] })), words(line("one"))),
    [["a", "text color", "#ff0000ff", "#000000ff"], ["a", "text weight", "700", "400"]])
  assert.deepEqual(rows(side(part("a", at, { texts: [words(line("one"))] })), side(part("a", at))), [["a", "text", '"one"', "not drawn"]])
})

test("GTK's reading: pictures and fills without an id count, wrappers do not, and a line stands where Chrome puts it", () => {
  const node = (id, parent, kind, more) => ({ id, parent, kind, testID: null, bounds: box(0, 0, 50, 18), background: null, effectiveOpacity: 1, ...more })
  const run = { text_start: 0, text_end: 2, color: 0x112233ff, font: "Noto Sans Medium 13.5px\n/a.ttf", weight: 500, ellipsis: false, ascent: 14.43, descent: 3.96 }
  const { parts } = nativeParts({ nodes: [node(1, 0, "View", { testID: "a" }), node(2, 1, "View", {}), node(3, 2, "Image", {}), node(4, 2, "View", { background: "#fff" + "fffff" }),
    node(5, 2, "Text", { text: { text: "Hi" }, textLines: [{ start: 0, end: 2, x: 3, y: 24, width: 9, height: 20, runs: [run] }] })] })
  assert.deepEqual(parts.map(({ testID }) => testID), ["a", "a › picture", "a › fill"])
  const [found] = parts[0].texts[0].lines
  assert.deepEqual([found.text, found.baseline, found.runs], ["Hi", 39, [{ letters: 2, color: "#112233ff", size: 13.5, weight: 500 }]])
})

test("smoothing and one pixel of rounding pass, a missing border and a missing word do not", () => {
  const picture = (paint) => {
    const image = { width: 40, height: 40, channels: 3, pixels: Buffer.alloc(40 * 40 * 3, 250) }
    paint((x, y, value) => image.pixels.fill(value, (y * 40 + x) * 3, (y * 40 + x) * 3 + 3))
    return image
  }
  const stroke = (y, value = 0) => (put) => { for (let x = 5; x < 35; x += 1) put(x, y, value) }
  const one = part("a", box(0, 0, 40, 40)), pairs = [[one, one]], wrong = (a, b, of = pairs) => wrongPixels(pixels(picture(a), picture(b), of), of).map(({ what }) => what)
  assert.deepEqual(wrong(stroke(10), stroke(11, 5)), [])
  assert.deepEqual(wrong(stroke(10), () => {}), ["pixels of the picture"])
  assert.deepEqual(wrong(stroke(10, 238), () => {}), ["pixels of the picture"])
  const field = part("a", box(0, 0, 40, 40), { tag: "input" })
  assert.deepEqual(wrong(() => {}, stroke(10), [[field, field]]), ["pixels of the letters"])
})

test("a row that is the same in both themes stands once", () => {
  const row = { part: "a", what: "left", page: "1", native: "3" }
  const { count, lines } = table("unit", { light: [row], dark: [row, { ...row, what: "top" }] }, true)
  assert.equal(count, 2)
  assert.match(lines[0], /^# unit: 2 differences/)
  assert.match(lines.at(-1), /top .* dark$/)
})

test("two parts of one name with the same difference are two rows of their theme", () => {
  const row = { part: "a › picture", what: "width", page: "1", native: "3" }
  const { count, lines } = table("unit", { light: [row, row], dark: [row] }, true)
  assert.equal(count, 2)
  assert.match(lines.at(-1), / light$/)
})
