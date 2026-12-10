import { describe, expect, test } from "bun:test";
import { beginDiffRead, dropIdleDiffReads, inFlightDiffReads } from "@/stores/gitDiffReads";

describe("git diff reads", () => {
  test("new directory starts empty and is reused", () => {
    const first = inFlightDiffReads("/a");
    expect(first);
    expect(first === inFlightDiffReads("/a"));
  });
  test("begin and end a read", () => {
    const end = beginDiffRead("/b", "src/x.ts");
    expect(inFlightDiffReads("/b"));
    end();
    expect(inFlightDiffReads("/b"));
  });
  test("duplicate begin gets a no-op end", () => {
    const endFirst = beginDiffRead("/c", "f.ts");
    const endSecond = beginDiffRead("/c", "f.ts");
    endSecond();
    expect(inFlightDiffReads("/c"));
    endFirst();
    expect(inFlightDiffReads("/c"));
  });
  test("ending twice", () => {
    const end = beginDiffRead("/d", "a");
    end();
    end();
    expect(inFlightDiffReads("/d"));
  });
  test("several files and directories", () => {
    beginDiffRead("/e", "1");
    const end2 = beginDiffRead("/e", "2");
    beginDiffRead("C:\\repo", "src\\file.ts");
    beginDiffRead("/e", "файл \uD83C\uDF89.md");
    end2();
    expect([inFlightDiffReads("/e"), inFlightDiffReads("C:\\repo")]);
  });
  test("drop idle keeps busy directories", () => {
    const idle = inFlightDiffReads("/idle");
    const end = beginDiffRead("/busy", "x");
    dropIdleDiffReads();
    expect(idle === inFlightDiffReads("/idle"));
    const busy = inFlightDiffReads("/busy");
    expect(busy);
    end();
    dropIdleDiffReads();
    expect(busy === inFlightDiffReads("/busy"));
  });
  test("empty keys", () => {
    const end = beginDiffRead("", "");
    expect(inFlightDiffReads(""));
    end();
    expect(inFlightDiffReads(""));
  });
});
