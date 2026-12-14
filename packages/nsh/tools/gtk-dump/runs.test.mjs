import assert from "node:assert/strict";
import test from "node:test";
import { nestedSpan, ownSpan, pieceText, runSize } from "./runs.mjs";

const run = (start, end, color, font, weight = 400) => ({ text_start: start, text_end: end, color, font, weight, italic: false });
const node = {
  text: { text: "call withRetry now", color: "#2d2d28ff", fontSize: 14, fontWeight: 400, lineHeight: 23 },
  textLines: [{ runs: [
    run(0, 5, 0x2d2d28ff, "Noto Sans 14px\n/x.ttf"),
    run(5, 14, 0x32613cff, "DejaVu Sans Mono 12px\n/y.ttf"),
    run(14, 18, 0x2d2d28ff, "Noto Sans 14px\n/x.ttf"),
  ] }],
};

test("a piece takes the style of the run it covers, size from the run's font", () => {
  const text = pieceText(node, 5, 14, "withRetry", false);
  assert.equal(text.color, "#32613cff");
  assert.equal(text.fontSize, 12);
  assert.equal(text.runs, undefined);
});

test("a partial piece takes the style most of its characters have", () => {
  const text = pieceText({ ...node, textLines: [{ runs: [run(0, 5, 0x32613cff, "Mono 12px"), run(5, 18, 0x2d2d28ff, "Sans 14px")] }] }, 0, 18, "call now", true);
  assert.equal(text.color, "#2d2d28ff");
  assert.equal(text.fontSize, 14);
  assert.equal(text.partial, true);
});

test("run size falls back when the description has no pixel size", () => {
  assert.equal(runSize({ font: "Sans" }, 14), 14);
});

test("a partial text spans from its first own character to its last, chips at either end left out", () => {
  const text = "src/api/client.ts без змін: він уже передає init.signal у withRetry.";
  const [from, to] = ownSpan(text, ["src/api/client.ts", "init.signal", "withRetry"]);
  assert.equal(text.slice(from, to), " без змін: він уже передає init.signal у withRetry.");
  assert.deepEqual(ownSpan("abc", ["abc"]), null);
  assert.deepEqual(ownSpan("x code y", ["code"]), [0, 8]);
});

test("a partial text inside a longer one is found with its inner pieces between its words", () => {
  const text = "компонент скасовує свій запит, і withRetry викликає run() ще раз, бо не відрізняє";
  const [from, to] = nestedSpan(text, "викликає ще раз", ["run()"]);
  assert.equal(text.slice(from, to), "викликає run() ще раз");
  assert.equal(nestedSpan("abc", "викликає ще раз", ["run()"]), null);
});
