import { describe, expect, test } from "nsh/test";

import { flattenTree, getAllExpandableIds, getExpandableIdsAboveDepth, parseJsonToTree } from "../../src/ui/json-tree/json-tree-utils";
import type { FlatJsonNode } from "../../src/ui/json-tree/json-tree-utils";
import { stripJsonComments } from "../../src/ui/json-tree/strip-json-comments";

const rows = (json: string, collapsed: string[] = []) =>
  flattenTree(parseJsonToTree(json), new Set(collapsed)).map(
    (row: FlatJsonNode) => `${row.kind === "close" ? "/" : ""}${row.node.id}@${row.node.depth}`,
  );

describe("flattenTree closing rows", () => {
  test("closes every expanded container after its last child, at the container depth", () => {
    expect(rows('{"a":{"b":[1,2]},"c":3}')).toEqual([
      "root@0",
      "root.a@1",
      "root.a.b@2",
      "root.a.b[0]@3",
      "root.a.b[1]@3",
      "/root.a.b@2",
      "/root.a@1",
      "root.c@1",
      "/root@0",
    ]);
  });

  test("a collapsed container keeps a single row and no closing row", () => {
    expect(rows('{"a":{"b":1},"c":2}', ["root.a"])).toEqual(["root@0", "root.a@1", "root.c@1", "/root@0"]);
  });

  test("empty containers get no closing row", () => {
    expect(rows('{"o":{},"l":[]}')).toEqual(["root@0", "root.o@1", "root.l@1", "/root@0"]);
    expect(rows("[]")).toEqual(["root@0"]);
  });

  test("containers past maxDepth have no children and no closing row", () => {
    const root = parseJsonToTree(JSON.stringify({ a: { b: { c: 1 } } }), { maxDepth: 1 });
    expect(flattenTree(root, new Set()).map((row) => `${row.kind}:${row.node.id}`)).toEqual([
      "node:root",
      "node:root.a",
      "close:root",
    ]);
  });

  test("a closing row key never collides with a node id, even for a key that looks like one", () => {
    const keys = flattenTree(parseJsonToTree(JSON.stringify({ "close:root": { x: 1 } })), new Set()).map((row) => row.key);
    expect(new Set(keys).size).toBe(keys.length);
  });

  test("the expandable ids: all of them, and those at or below a depth", () => {
    const root = parseJsonToTree('{"a":{"b":{"c":[1]}},"d":[]}');
    expect(getAllExpandableIds(root)).toEqual(["root", "root.a", "root.a.b", "root.a.b.c", "root.d"]);
    expect(getExpandableIdsAboveDepth(root, 2)).toEqual(["root.a.b", "root.a.b.c"]);
  });

  test("invalid or empty text gives no tree", () => {
    expect(parseJsonToTree("   ")).toBe(null);
    expect(parseJsonToTree("{")).toBe(null);
  });
});

describe("stripJsonComments", () => {
  test("blanks line and block comments, keeping line breaks and positions", () => {
    const source = '{ // note\n  "a": /* x */ 1\n}';
    const stripped = stripJsonComments(source);
    expect(stripped).toHaveLength(source.length);
    expect(stripped.split("\n")).toHaveLength(3);
    expect(JSON.parse(stripped)).toEqual({ a: 1 });
  });

  test("leaves comment markers, commas and escaped quotes inside strings alone", () => {
    const literal = 'https://example.com /* text */ ,} ,] "quoted"';
    const source = `{"value": ${JSON.stringify(literal)}, "path": "a\\\\", "next": 1,}`;
    expect(JSON.parse(stripJsonComments(source, { trailingCommas: true }))).toEqual({ value: literal, path: "a\\", next: 1 });
  });

  test("drops trailing commas only when asked, across whitespace and comments", () => {
    const source = '{"items": [1, 2, /* last */\n], "ok": true, // end\n}';
    expect(JSON.parse(stripJsonComments(source, { trailingCommas: true }))).toEqual({ items: [1, 2], ok: true });
    expect(() => JSON.parse(stripJsonComments(source))).toThrow();
  });

  test("an unclosed block comment runs to the end", () => {
    expect(stripJsonComments("1 /* open").trim()).toBe("1");
  });
});
