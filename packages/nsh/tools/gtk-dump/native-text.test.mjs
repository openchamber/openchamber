import assert from "node:assert/strict";
import test from "node:test";
import { displayOffsets, displayText, nativeRange, spanSelector } from "./native-text.mjs";
import { pieceText } from "./runs.mjs";

test("padded inline code retains its native UTF-16 offsets and style", () => {
  const nativeText = "😀 \uFFFCretry\uFFFC then \uFFFCstop\uFFFC";
  const text = displayText(nativeText);
  assert.equal(text, "😀 retry then stop");
  const offsets = displayOffsets(nativeText);
  assert.deepEqual(nativeRange(offsets, 0, text.length), [0, nativeText.length - 1]);
  const [start, end] = nativeRange(offsets, 3, 8);
  assert.equal(nativeText.slice(start, end), "retry");
  assert.deepEqual(nativeRange(displayOffsets("plain"), 1, 4), [1, 4]);
  const joined = "a \uFFFCsrc/\u2060api\uFFFC b";
  assert.equal(displayText(joined), "a src/api b");
  const [from, to] = nativeRange(displayOffsets(joined), 2, 9);
  assert.equal(joined.slice(from, to), "src/\u2060api");
  const piece = pieceText({
    nativeText,
    text: { text, color: "#000000ff", fontSize: 14, fontWeight: 400 },
    textLines: [{ runs: [{ text_start: start, text_end: end, font: "Mono 12px", color: 0x32613cff, weight: 400 }] }],
  }, 3, 8, "retry", false);
  assert.equal(piece.color, "#32613cff");
  assert.equal(piece.fontSize, 12);
});

test("a multiline shell redirect stays inside one selector scope", () => {
  const script = "printf '%s\\n' \"$file\" >> \"$CACHE_DIR/index.txt\"\nfi";
  const parts = spanSelector(51, script).split(" >> ");
  assert.deepEqual(parts, [
    "view:51",
    String.raw`text:/^printf '%s\\n' "\$file" \x{3e}\x{3e} "\$CACHE_DIR\x{2f}index\.txt"\x{a}fi$/`,
  ]);
});
