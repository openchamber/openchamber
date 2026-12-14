import assert from "node:assert/strict"
import { test } from "node:test"

import { compareTrees } from "./compare.mjs"
import { cropTree, pickRegion } from "./crop.mjs"
import { cropPng, decodePng, encodePng } from "./png.mjs"

const reference = {
  format: "oc-layout/1",
  owners: [{ id: 0, component: "ChatInput", file: "packages/ui/src/components/chat/ChatInput.tsx" }],
  nodes: [
    { id: 0, parent: null, kind: "Root", bounds: [0, 0, 800, 600] },
    { id: 1, parent: 0, kind: "View", role: "button", name: "Send", bounds: [700, 540, 32, 32], corners: [16, 16, 16, 16], style: { background: "#e6e6e6ff", backgroundTokens: ["--primary"] }, owner: 0, chain: [0] },
    { id: 2, parent: 0, kind: "Text", bounds: [16, 16, 120, 20], text: { content: "Projects", box: [16, 18, 60, 16], lines: 1, font: { family: "Inter", size: 14, weight: 500, lineHeight: 20 }, color: "#9a9a9aff", colorTokens: ["--muted-foreground"] } },
  ],
}

const nsh = (changes = {}) => ({
  format: "oc-layout/1",
  nodes: [
    { id: 0, parent: null, kind: "Root", bounds: [0, 0, 800, 600] },
    { id: 5, parent: 0, kind: "View", role: "button", name: "Send", bounds: changes.sendBounds ?? [700, 540, 32, 32], corners: [16, 16, 16, 16], style: { background: "#e6e6e6ff", backgroundToken: changes.sendToken ?? "--primary" } },
    { id: 6, parent: 0, kind: "Text", bounds: [16, 18, 60, 16], text: { content: "Projects", lines: 1, font: { family: "Inter", size: changes.size ?? 14, weight: 500, lineHeight: 20 }, color: changes.color ?? "#9a9a9aff" } },
  ],
})

test("an identical tree gives no hints", () => {
  assert.deepEqual(compareTrees(reference, nsh()).hints, [])
})

test("a shifted button, a smaller font and a color off its token each give one hint", () => {
  const { hints } = compareTrees(reference, nsh({ sendBounds: [706, 540, 32, 32], size: 13, color: "#8a8a8aff" }))
  assert.deepEqual(hints.map(({ label, hint }) => `${label}: ${hint}`), [
    "text \"Projects\": font 13 instead of 14",
    "text \"Projects\": color #8a8a8aff not from token --muted-foreground, #9a9a9aff",
    "button \"Send\" [ChatInput ChatInput.tsx]: x +6 px",
  ])
})

test("geometry within a pixel and a named token that matches pass", () => {
  assert.deepEqual(compareTrees(reference, nsh({ sendBounds: [700.8, 539.4, 32, 32] })).hints, [])
  assert.equal(compareTrees(reference, nsh({ sendToken: "--muted" })).hints[0].hint, "background token --muted instead of --primary")
})

test("a missing control and an extra text are named", () => {
  const other = nsh()
  other.nodes.splice(1, 1)
  other.nodes.push({ id: 9, parent: 0, kind: "Text", bounds: [0, 100, 30, 16], text: { content: "Extra" } })
  const kinds = compareTrees(reference, other).hints.map((hint) => hint.kind).sort()
  assert.deepEqual(kinds, ["extra", "missing"])
})

test("a crop by owner keeps that owner's nodes under a root at its box", () => {
  const cropped = cropTree(reference, pickRegion(reference, "owner=ChatInput.tsx"))
  assert.deepEqual(cropped.nodes.map((node) => [node.id, node.parent, node.role ?? node.kind]), [[0, null, "Root"], [1, 0, "button"]])
  assert.deepEqual(cropped.crop.bounds, [700, 540, 32, 32])
  assert.deepEqual(compareTrees(cropped, { nodes: [{ id: 0, parent: null, bounds: [0, 0, 32, 32] }, { id: 1, parent: 0, role: "button", name: "Send", bounds: [0, 0, 32, 32], corners: [16, 16, 16, 16], style: { background: "#e6e6e6ff" } }] }).hints, [])
})

test("a PNG crop keeps the pixels of its rectangle", () => {
  const width = 4
  const height = 3
  const pixels = Buffer.alloc(width * height * 4)
  for (let index = 0; index < width * height; index += 1) pixels.writeUInt32BE(index * 0x01020300 + 0xff, index * 4)
  const cropped = decodePng(cropPng(encodePng({ width, height, channels: 4, pixels }), [1, 1, 2, 2]))
  assert.equal(cropped.width, 2)
  assert.equal(cropped.height, 2)
  assert.equal(cropped.pixels.readUInt32BE(0), pixels.readUInt32BE((1 * width + 1) * 4))
  assert.equal(cropped.pixels.readUInt32BE(12), pixels.readUInt32BE((2 * width + 2) * 4))
})

test("the unit dumps of packages/nsh compare as they are", () => {
  const react = {
    source: "react", unit: "button", scheme: "light", scale: 2, root: { width: 200, height: 60, background: "#fdfcfaff", color: "#262521ff" },
    nodes: [{ testID: "default-default", effectiveOpacity: 1, kind: "view", bounds: { x: 16, y: 18, width: 68.83, height: 32 }, background: "#f6ebe3ff", color: "#934113ff", border: { width: 1, color: "#b552191f" }, radius: 7, padding: { left: 12, right: 12 }, text: "Button", textBounds: { x: 29, y: 26, width: 42.83, height: 16 }, font: { size: 13.5, weight: 500, lineHeight: 20, family: "-apple-system, system-ui" } }],
  }
  const nsh = (x) => ({
    source: "nsh", unit: "button", scheme: "light",
    nodes: [
      { id: 6, parent: 4, kind: "View", testID: "fixture", bounds: { x: 100, y: 50, width: 200, height: 60 }, background: "#fdfcfaff", effectiveOpacity: 1, hidden: false, radius: 0 },
      { id: 10, parent: 6, kind: "View", testID: "default-default", bounds: { x: 100 + x, y: 68, width: 69, height: 32 }, background: "#f6ebe3ff", effectiveOpacity: 1, hidden: false, radius: 7 },
      { id: 12, parent: 10, kind: "Text", testID: null, bounds: { x: 129, y: 74, width: 43, height: 20 }, effectiveOpacity: 1, hidden: false, radius: 0, text: { text: "Button", color: "#934113ff", fontSize: 13.5, fontWeight: 500, lineHeight: 20 } },
    ],
  })
  // No border in the NSH dump is unknown, and a text's line box and glyph extent share their middle.
  assert.deepEqual(compareTrees(react, nsh(16)).hints, [])
  assert.deepEqual(compareTrees(react, nsh(19)).hints.map(({ label, hint }) => `${label}: ${hint}`), ["#default-default: x +3 px"])
})

test("a repeated text pairs with the one under the same test id, whatever order the trees made them in", () => {
  const react = {
    source: "react", root: { width: 300, height: 100 },
    nodes: ["a", "b"].map((id, index) => ({ testID: `${id}-row`, effectiveOpacity: 1, kind: "view", bounds: { x: index * 150, y: 0, width: 100, height: 20 }, radius: 0, text: "Line 1", textBounds: { x: index * 150 + 8, y: 2, width: 40, height: 16 }, font: { size: 12.5, weight: 400, lineHeight: 18 } })),
  }
  const row = (id, x, at) => [
    { id: at, parent: 1, kind: "View", testID: `${id}-row`, bounds: { x, y: 0, width: 100, height: 20 }, effectiveOpacity: 1, radius: 0 },
    { id: at + 1, parent: at, kind: "Text", bounds: { x: x + 8, y: 1, width: 92, height: 18 }, textBounds: { x: x + 8, y: 1, width: 40, height: 18 }, effectiveOpacity: 1, radius: 0, text: { text: "Line 1", fontSize: 12.5, fontWeight: 400, lineHeight: 18 } },
  ]
  const nsh = { source: "nsh", nodes: [{ id: 1, parent: null, kind: "View", testID: "fixture", bounds: { x: 0, y: 0, width: 300, height: 100 } }, ...row("b", 150, 20), ...row("a", 0, 10)] }
  assert.deepEqual(compareTrees(react, nsh).hints, [])
})

test("a dump that measures the glyphs compares their extent, not the text view's box", () => {
  const react = { source: "react", root: { width: 400, height: 40 }, nodes: [{ testID: "label", effectiveOpacity: 1, kind: "view", bounds: { x: 0, y: 0, width: 400, height: 18 }, radius: 0, text: "Model unavailable", textBounds: { x: 22, y: 0, width: 107, height: 17 }, font: { size: 12.5, weight: 400, lineHeight: 18 } }] }
  const nsh = (textBounds) => ({ source: "nsh", nodes: [
    { id: 1, parent: null, kind: "View", testID: "fixture", bounds: { x: 0, y: 0, width: 400, height: 40 } },
    { id: 2, parent: 1, kind: "View", testID: "label", bounds: { x: 0, y: 0, width: 400, height: 18 }, effectiveOpacity: 1, radius: 0 },
    { id: 3, parent: 2, kind: "Text", bounds: { x: 22, y: 0, width: 378, height: 18 }, textBounds, effectiveOpacity: 1, radius: 0, text: { text: "Model unavailable", fontSize: 12.5, fontWeight: 400, lineHeight: 18 } },
  ] })
  assert.deepEqual(compareTrees(react, nsh({ x: 22, y: 0, width: 107.4, height: 18 })).hints, [])
  assert.equal(compareTrees(react, nsh()).hints[0].hint, "w +271 px")
})

test("a translucent color compares as the reference's canvas stores it", async () => {
  const { asCanvasStores } = await import("./compare.mjs")
  // NSH's bg-muted/30 against Chromium's read of the same color, light and dark.
  assert.equal(asCanvasStores("#f7f6f44d"), "#f8f5f54d")
  assert.equal(asCanvasStores("#0e0c0b4d"), "#0d0d0a4d")
  assert.equal(asCanvasStores("#f8f5f54d"), "#f8f5f54d")
  assert.equal(asCanvasStores("#F7F6F4"), "#f7f6f4ff")
  const tree = (background) => ({ format: "oc-layout/1", nodes: [{ id: 0, parent: null, bounds: [0, 0, 10, 10] }, { id: 1, parent: 0, testID: "frame", bounds: [0, 0, 10, 10], style: { background } }] })
  assert.deepEqual(compareTrees(tree("#f8f5f54d"), tree("#f7f6f44d")).hints, [])
  assert.equal(compareTrees(tree("#f8f5f54d"), tree("#f7f6f44e")).hints[0].hint, "background #f7f6f44e instead of #f8f5f54d")
})

test("runs compare as they show: whitespace joins its neighbours, same-styled neighbours are one run", async () => {
  const { visibleRuns } = await import("./compare.mjs")
  const font = { weight: 400 }
  assert.deepEqual(visibleRuns([
    { content: " return ", color: "#15764eff", font },
    { content: "response", color: "#bb782aff", font },
  ]).map((run) => run.content), [" return ", "response"])
  assert.deepEqual(visibleRuns([
    { content: "    ", color: "#262521ff", font },
    { content: "return", color: "#15764eff", font },
    { content: " ", color: "#262521ff", font },
    { content: "response", color: "#bb782aff", font },
  ]).map((run) => run.content), ["return", "response"])
  assert.deepEqual(visibleRuns([
    { content: "a", color: "#000000ff", font },
    { content: "b", color: "#000000ff", font },
    { content: "c", color: "#000000ff", font: { weight: 700 } },
  ]).map((run) => run.content), ["ab", "c"])
})

test("texts the reference draws as pseudo-elements are listed apart, not as hints", async () => {
  const { compareTrees, formatHints } = await import("./compare.mjs")
  const reference = { format: "oc-layout/1", nodes: [
    { id: 0, parent: null, kind: "Root", bounds: [0, 0, 100, 100] },
    { id: 1, parent: 0, kind: "Text", bounds: [20, 0, 80, 20], text: { content: "Item", box: [20, 0, 30, 20], font: { size: 14 } } },
  ] }
  const nsh = { format: "oc-layout/1", nodes: [
    { id: 0, parent: null, kind: "Root", bounds: [0, 0, 100, 100] },
    { id: 1, parent: 0, kind: "Text", bounds: [0, 0, 20, 20], text: { content: "1.", box: [0, 0, 12, 20], font: { size: 14 } } },
    { id: 2, parent: 0, kind: "Text", bounds: [20, 0, 80, 20], text: { content: "Item", box: [20, 0, 30, 20], font: { size: 14 } } },
    { id: 3, parent: 0, kind: "Text", bounds: [0, 40, 20, 20], text: { content: "Extra", box: [0, 40, 30, 20], font: { size: 14 } } },
  ] }
  const plain = compareTrees(reference, nsh)
  assert.equal(plain.hints.filter((h) => h.kind === "extra").length, 2)
  const result = compareTrees(reference, nsh, { pseudo: /^(\d+\.|•)$/ })
  assert.deepEqual(result.hints.map((h) => h.label), ['text "Extra"'])
  assert.equal(result.pseudo.length, 1)
  assert.match(formatHints(result), /1 NSH texts the reference draws as pseudo-elements/)
})

const codeLine = (id, content, box, extra = {}) => {
  const node = {
    id, parent: 0, kind: "Text", bounds: box,
    text: { content, box, lines: extra.lines ?? 1, font: { family: "ui-monospace", size: 12, weight: 400, lineHeight: 20 }, color: "#262521ff", runs: extra.runs },
  }
  if (extra.clipped) node.clipped = true
  return node
}
const tree = (...nodes) => ({ format: "oc-layout/1", nodes: [{ id: 0, parent: null, kind: "Root", bounds: [0, 0, 800, 600] }, ...nodes] })
const advance = 12 * 0.602

test("a monospaced line measured with and without its indent gives no hint, a real shift still does", () => {
  const reference = tree(codeLine(1, "return x", [61, 91, 10 * advance, 14], { runs: [{ content: "  return x", color: "#262521ff", font: { weight: 400 } }] }))
  const indented = tree(codeLine(2, "return x", [61 + 2 * advance, 91, 8 * advance, 14]))
  assert.deepEqual(compareTrees(reference, indented).hints, [])
  const shifted = tree(codeLine(2, "return x", [61 + 5, 91, 10 * advance, 14]))
  assert.deepEqual(compareTrees(reference, shifted).hints.map(({ hint }) => hint), ["x +5 px"])
  // Trailing spaces do not stand for an indent: the glyphs moved.
  const trailing = tree(codeLine(1, "return x  ", [61, 91, 10 * advance, 14]))
  assert.deepEqual(compareTrees(trailing, indented).hints.map(({ hint }) => hint), ["x +14.45 px", "w -14.45 px"])
  // Glyphs narrower than their text's advances are not spaces.
  const exact = tree(codeLine(1, "returnx", [61, 91, 7 * advance, 14]))
  const squeezed = tree(codeLine(2, "returnx", [61 + advance, 91, 5 * advance, 14]))
  assert.deepEqual(compareTrees(exact, squeezed).hints.map(({ hint }) => hint), ["x +7.22 px", "w -14.45 px"])
})

test("a line in several styles compares its runs, not the element's own color", () => {
  const runs = (keyword) => [{ content: "const ", color: keyword, font: { weight: 400 } }, { content: "a = 1", color: "#262521ff", font: { weight: 400 } }]
  const reference = tree(codeLine(1, "const a = 1", [61, 91, 11 * advance, 14], { runs: runs("#15764eff") }))
  const same = tree({ ...codeLine(2, "const a = 1", [61, 91, 11 * advance, 14], { runs: runs("#15764eff") }), text: { ...codeLine(2, "const a = 1", [61, 91, 11 * advance, 14], { runs: runs("#15764eff") }).text, color: "#15764eff" } })
  assert.deepEqual(compareTrees(reference, same).hints, [])
  const wrong = tree(codeLine(2, "const a = 1", [61, 91, 11 * advance, 14], { runs: runs("#ff0000ff") }))
  assert.deepEqual(compareTrees(reference, wrong).hints.map(({ hint }) => hint), ['run "const": color #ff0000ff instead of #15764eff'])
})

test("a wrapped reference text pairs with the lines that spell it; rows past a viewport are listed apart", () => {
  const reference = tree(codeLine(1, "alpha beta gamma", [61, 151, 300, 34], { lines: 2 }))
  const lines = tree(codeLine(2, "alpha beta", [61, 148, 300, 20]), codeLine(3, "gamma", [61, 168, 40, 20]), codeLine(4, "below", [61, 900, 40, 20], { clipped: true }))
  const result = compareTrees(reference, lines)
  assert.deepEqual(result.hints, [])
  assert.deepEqual(result.clipped.map(({ label }) => label), ['text "below"'])
  const joined = tree(codeLine(2, "alphabeta", [61, 148, 300, 20]), codeLine(3, "gamma", [61, 168, 40, 20]))
  assert.equal(compareTrees(reference, joined).hints.some(({ hint }) => hint.startsWith("missing in NSH")), true)
})

test("a text that repeats pairs with the nearest one, whatever order the trees list them in", () => {
  const brace = (id, y) => ({ id, parent: 0, kind: "Text", bounds: [16, y, 8, 14], text: { content: "}", box: [16, y, 8, 14], lines: 1, font: { family: "Mono", size: 12, weight: 400, lineHeight: 20 }, color: "#262521ff" } })
  const left = { format: "oc-layout/1", nodes: [{ id: 0, parent: null, kind: "Root", bounds: [0, 0, 800, 600] }, brace(1, 20), brace(2, 200), brace(3, 400)] }
  const right = { format: "oc-layout/1", nodes: [{ id: 0, parent: null, kind: "Root", bounds: [0, 0, 800, 600] }, brace(7, 400), brace(8, 20), brace(9, 200)] }
  assert.deepEqual(compareTrees(left, right).hints, [])
  const moved = { format: "oc-layout/1", nodes: [{ id: 0, parent: null, kind: "Root", bounds: [0, 0, 800, 600] }, brace(7, 400), brace(8, 20), brace(9, 230)] }
  assert.deepEqual(compareTrees(left, moved).hints.map(({ hint }) => hint), ["middle y +30 px"])
})

test("a text whose one visible run has its own color is compared by that run's color", () => {
  const root = { id: 0, parent: null, kind: "Root", bounds: [0, 0, 800, 600] }
  const font = { family: "Mono", size: 12, weight: 400, lineHeight: 20 }
  const left = { format: "oc-layout/1", nodes: [root, { id: 1, parent: 0, kind: "Text", bounds: [16, 20, 120, 14], text: { content: "// arrival order", box: [16, 20, 120, 14], lines: 1, font, color: "#262521ff", runs: [{ content: " ", font, color: "#6b6b61ff" }, { content: "// arrival order", font, color: "#6c826cff" }] } }] }
  const right = (color) => ({ format: "oc-layout/1", nodes: [root, { id: 2, parent: 0, kind: "Text", bounds: [16, 20, 120, 14], text: { content: "// arrival order", lines: 1, font, color } }] })
  assert.deepEqual(compareTrees(left, right("#6c826cff")).hints, [])
  assert.deepEqual(compareTrees(left, right("#262521ff")).hints.map(({ hint }) => hint), ["color #262521ff instead of #6c826cff"])
})
