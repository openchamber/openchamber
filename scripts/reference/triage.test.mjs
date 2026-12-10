import assert from "node:assert/strict"
import { test } from "node:test"

import { subVisible } from "./triage.mjs"

const text = (hint, reference, nsh) => ({ kind: "text", hint, reference, nsh })

test("a box within one point of React's is class B, anything the comparer reports beyond it is not", () => {
  assert.match(subVisible({ kind: "control", hint: "y -1 px" }), /^B: y -1 px/)
  assert.equal(subVisible({ kind: "control", hint: "y -1.08 px" }), null)
  assert.equal(subVisible({ kind: "control", hint: "x +1.5 px" }), null)
  assert.equal(subVisible({ kind: "control", hint: "y -2 px" }), null)
  assert.equal(subVisible({ kind: "control", hint: "h +4 px" }), null)
})

test("an end-anchored text whose x moved only by its advance difference is class B", () => {
  // The Arabic label of tool-block-line: right edges equal, 2.6 % wider.
  assert.match(subVisible(text("x -2.79 px", [137.06, 170, 106.94, 17], [134.27, 170, 109.73, 18])), /^B: end-anchored/)
  // The same x hint on a left-anchored text that moved: its right edge moved too.
  assert.equal(subVisible(text("x -2.79 px", [137.06, 170, 106.94, 17], [134.27, 170, 106.94, 18])), null)
  // An end-anchored text whose right edge moved more than a point is a shift, not an advance difference.
  assert.equal(subVisible(text("x -2.79 px", [137.06, 170, 106.94, 17], [134.27, 170, 108.23, 18])), null)
  // Wider than the comparer's text tolerance: not an advance difference.
  assert.equal(subVisible(text("x -9 px", [137.06, 170, 106.94, 17], [128.06, 170, 115.94, 18])), null)
})

test("a color within three levels per channel is class B", () => {
  assert.match(subVisible({ kind: "control", hint: "background #f7f6f44d instead of #f8f5f54e" }), /^B: background differs by 1 levels/)
  assert.equal(subVisible({ kind: "control", hint: "background #f7f6f44d instead of #f8f5f551" }), null)
  assert.equal(subVisible({ kind: "text", hint: "color #8a8a8aff not from token --foreground, #8e8a8aff" }), null)
  assert.match(subVisible({ kind: "text", hint: "color #8a8a8aff not from token --foreground, #8c8a8aff" }), /^B: color/)
})

test("missing and extra nodes are never class B", () => {
  assert.equal(subVisible({ kind: "missing", hint: "missing in NSH (reference at 32,302, 91.58×17)" }), null)
  assert.equal(subVisible({ kind: "extra", hint: "not in the reference (NSH at 1,2)" }), null)
})
