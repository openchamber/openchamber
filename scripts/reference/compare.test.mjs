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
