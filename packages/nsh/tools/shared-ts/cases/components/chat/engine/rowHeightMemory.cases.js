import { describe, expect, test } from "bun:test";
import { readRememberedRowHeight, rememberRowHeight } from "@/components/chat/engine/rowHeightMemory";

describe("row height memory", () => {
  test("unknown row", () => {
    expect(readRememberedRowHeight("a", "row", 600, 40));
  });
  test("remember and read", () => {
    rememberRowHeight("b", "row", 600, 40, 52.4);
    expect(readRememberedRowHeight("b", "row", 600, 40));
  });
  test("rounding", () => {
    rememberRowHeight("c", "r1", 600, 40, 10.5);
    rememberRowHeight("c", "r2", 600, 40, -0.4);
    expect(readRememberedRowHeight("c", "r1", 600, 40));
    expect(readRememberedRowHeight("c", "r2", 600, 40));
  });
  test("different estimate misses", () => {
    rememberRowHeight("d", "row", 600, 40, 80);
    expect(readRememberedRowHeight("d", "row", 600, 41));
  });
  test("different width misses", () => {
    rememberRowHeight("e", "row", 600, 40, 80);
    expect(readRememberedRowHeight("e", "row", 601, 40));
  });
  test("overwrite", () => {
    rememberRowHeight("f", "row", 600, 40, 80);
    rememberRowHeight("f", "row", 600, 50, 90);
    expect(readRememberedRowHeight("f", "row", 600, 40));
    expect(readRememberedRowHeight("f", "row", 600, 50));
  });
  test("keys do not collide across fields", () => {
    rememberRowHeight("g", "1\x002", 600, 40, 11);
    expect(readRememberedRowHeight("g\x001", "2", 600, 40));
    expect(readRememberedRowHeight("g", "1\x002", 600, 40));
  });
  test("empty and unicode keys", () => {
    rememberRowHeight("", "", 0, 0, 0);
    rememberRowHeight("\uD83D\uDE42", "рядок", 320, 1, 7);
    expect(readRememberedRowHeight("", "", 0, 0));
    expect(readRememberedRowHeight("\uD83D\uDE42", "рядок", 320, 1));
  });
  test("evicts the oldest past 4000 entries", () => {
    for (let i = 0;i <= 4000; i += 1)
      rememberRowHeight("evict", `r${i}`, 100, 1, i);
    expect(readRememberedRowHeight("evict", "r0", 100, 1));
    expect(readRememberedRowHeight("evict", "r1", 100, 1));
    expect(readRememberedRowHeight("evict", "r4000", 100, 1));
  });
});
