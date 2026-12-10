import { describe, expect, test } from "bun:test";
import { isToolExpandedInCache, readExpandedToolsCache, writeExpandedToolsCache } from "@/components/chat/message/expandedToolsCache";

describe("expanded tools cache", () => {
  test("unknown message", () => {
    expect(readExpandedToolsCache("none"));
    expect(isToolExpandedInCache("none", "t1"));
  });
  test("write and read", () => {
    writeExpandedToolsCache("m1", new Set(["t1", "t2"]));
    expect(readExpandedToolsCache("m1"));
    expect(isToolExpandedInCache("m1", "t1"));
    expect(isToolExpandedInCache("m1", "t3"));
  });
  test("stored set is a copy both ways", () => {
    const value = new Set(["a"]);
    writeExpandedToolsCache("m2", value);
    value.add("b");
    expect(readExpandedToolsCache("m2"));
    const read = readExpandedToolsCache("m2");
    read.add("c");
    expect(isToolExpandedInCache("m2", "c"));
  });
  test("overwrite with empty", () => {
    writeExpandedToolsCache("m3", new Set(["x"]));
    writeExpandedToolsCache("m3", new Set);
    expect(readExpandedToolsCache("m3"));
    expect(isToolExpandedInCache("m3", "x"));
  });
  test("empty and unicode ids", () => {
    writeExpandedToolsCache("", new Set([""]));
    writeExpandedToolsCache("повідомлення", new Set(["\uD83D\uDD27"]));
    expect(isToolExpandedInCache("", ""));
    expect(isToolExpandedInCache("повідомлення", "\uD83D\uDD27"));
  });
  test("evicts the oldest past 4000 messages", () => {
    for (let i = 0;i < 4001; i += 1)
      writeExpandedToolsCache(`evict-${i}`, new Set([`t${i}`]));
    expect(isToolExpandedInCache("evict-0", "t0"));
    expect(isToolExpandedInCache("evict-1", "t1"));
    expect(isToolExpandedInCache("evict-4000", "t4000"));
    writeExpandedToolsCache("evict-4000", new Set(["again"]));
    expect(isToolExpandedInCache("evict-1", "t1"));
    expect(readExpandedToolsCache("evict-4000"));
  });
});
