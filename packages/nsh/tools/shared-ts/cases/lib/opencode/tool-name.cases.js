import { describe, expect, test } from "bun:test";
import { normalizeToolName } from "@/lib/opencode/tool-name";
const run = (names) => names.map((name) => [name, normalizeToolName(name)]);

describe("normalizeToolName", () => {
  test("undefined, empty, blank", () => {
    expect(run([undefined, "", "  \t"]));
  });
  test("plain names lowercased and trimmed", () => {
    expect(run(["Read", "  BASH ", "web_fetch"]));
  });
  test("call index suffix removed", () => {
    expect(run(["read:0", "read:12", "read:x", "read:1:2", ":5"]));
  });
  test("dotted names keep last segment", () => {
    expect(run(["mcp.github.create_issue", "a.b", "opencode.session.rename:3"]));
  });
  test("empty segments", () => {
    expect(run(["a.", ".b", "a..b", ".", "...", "a.b."]));
  });
  test("unicode", () => {
    expect(run(["Інструмент.ДІЯ", "TOOL.ß"]));
  });
});
