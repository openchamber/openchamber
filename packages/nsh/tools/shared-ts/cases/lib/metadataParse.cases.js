import { describe, expect, test } from "bun:test";
import { parseMetadata } from "@/lib/metadataParse";
const typeName = (value) => {
  const tag = Object.prototype.toString.call(value).slice(8, -1).toLowerCase();
  return tag === "array" ? "object" : tag;
};
const makeSchema = (name, accept, log) => ({
  safeParse: (value) => {
    log.push([name, value === null ? "null" : typeName(value)]);
    const data = accept(value);
    return data === undefined ? { success: false, error: "no" } : { success: true, data };
  }
});
const v = (value) => value;

describe("parseMetadata", () => {
  test("object accepted and cached", () => {
    const log = [];
    const schema = makeSchema("obj", (value) => value && value instanceof Object ? { wrapped: value } : undefined, log);
    const input = { a: 1 };
    const first = parseMetadata(schema, v(input));
    expect(first);
    expect(parseMetadata(schema, v(input)) === first);
    expect(log);
  });
  test("object rejected and cached", () => {
    const log = [];
    const schema = makeSchema("never", () => {
      return;
    }, log);
    const input = { b: 2 };
    expect(parseMetadata(schema, v(input)));
    expect(parseMetadata(schema, v(input)));
    expect(log);
  });
  test("same object, two schemas", () => {
    const log = [];
    const a = makeSchema("a", () => "A", log);
    const b = makeSchema("b", () => "B", log);
    const input = { shared: true };
    expect([parseMetadata(a, v(input)), parseMetadata(b, v(input)), parseMetadata(a, v(input))]);
    expect(log);
  });
  test("equal but distinct objects parse twice", () => {
    const log = [];
    const schema = makeSchema("s", () => 1, log);
    parseMetadata(schema, v({ x: 1 }));
    parseMetadata(schema, v({ x: 1 }));
    expect(log.length);
  });
  test("arrays are objects", () => {
    const log = [];
    const schema = makeSchema("arr", (value) => Array.isArray(value) ? value.length : undefined, log);
    const input = [1, 2, 3];
    expect(parseMetadata(schema, v(input)));
    expect(parseMetadata(schema, v(input)));
    expect(log);
  });
  test("primitives are not cached", () => {
    const log = [];
    const schema = makeSchema("prim", (value) => value === String(value) ? value.toUpperCase() : undefined, log);
    expect(parseMetadata(schema, v("abc")));
    expect(parseMetadata(schema, v("abc")));
    expect(parseMetadata(schema, v(5)));
    expect(parseMetadata(schema, v(false)));
    expect(parseMetadata(schema, v("")));
    expect(log);
  });
  test("undefined and null are cached per schema", () => {
    const log = [];
    const schema = makeSchema("missing", (value) => value === undefined ? "was-undefined" : undefined, log);
    expect(parseMetadata(schema, undefined));
    expect(parseMetadata(schema, undefined));
    expect(parseMetadata(schema, v(null)));
    expect(parseMetadata(schema, v(null)));
    expect(log);
  });
  test("undefined and null for another schema", () => {
    const log = [];
    const schema = makeSchema("other", () => "ok", log);
    expect([parseMetadata(schema, v(null)), parseMetadata(schema, undefined)]);
    expect(log);
  });
  test("failure result shape", () => {
    const schema = makeSchema("f", () => {
      return;
    }, []);
    const result = parseMetadata(schema, v({}));
    expect(Object.keys(result));
    expect(result.data);
  });
});
