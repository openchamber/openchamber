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
