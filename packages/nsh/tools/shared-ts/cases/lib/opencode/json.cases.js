import { describe, expect, test } from "bun:test";
import { toJsonRecord } from "@/lib/opencode/json";
const run = (value) => toJsonRecord(value);

describe("toJsonRecord", () => {
  test("plain record", () => {
    expect(run({ a: 1, b: "x", c: true, d: null, e: [1, 2], f: { g: "h" } }));
  });
  test("drops undefined and functions", () => {
    expect(run({ a: undefined, b: () => 1, c: 2, d: [undefined, () => 1] }));
  });
  test("non-finite numbers become null", () => {
    expect(run({ a: Number.NaN, b: Number.POSITIVE_INFINITY, c: -0 }));
  });
  test("dates become strings", () => {
    expect(run({ when: new Date(0) }));
  });
  test("toJSON is used", () => {
    expect(run({ custom: { toJSON: () => ({ replaced: true }) } }));
  });
  test("empty object", () => {
    expect(run({}));
  });
  test("unicode keys and values", () => {
    expect(run({ "ключ \uD83D\uDD11": "значення", "\u2028": "\u2029" }));
  });
  test("returns a fresh copy", () => {
    const input = { nested: { x: 1 } };
    const output = run(input);
    expect(output === input);
    expect(output.nested === input.nested);
  });
  test("cycle throws", () => {
    const cyclic = {};
    cyclic.self = cyclic;
    expect(() => run(cyclic)).toThrow();
  });
});
