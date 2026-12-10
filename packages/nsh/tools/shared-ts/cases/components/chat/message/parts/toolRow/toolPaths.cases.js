import { describe, expect, test } from "bun:test";
import { getRelativePath, normalizeDisplayPath } from "@/components/chat/message/parts/toolRow/toolPaths";

describe("normalizeDisplayPath", () => {
  for (const value of ["", "   ", "/", "//", "/a/b/", "/a//b///c//", "  /a/b  ", "C:\\Users\\me\\", "\\\\server\\share", "relative/path/", "a", "/папка/файл \uD83D\uDE42/"]) {
    test(JSON.stringify(value), () => {
      expect(normalizeDisplayPath(value));
    });
  }
});

describe("getRelativePath", () => {
  const cases = [
    ["", "/a"],
    ["/a/b/c.ts", ""],
    ["/a/b", "/a/b"],
    ["/a/b/", "/a/b"],
    ["/a/b/c.ts", "/a/b"],
    ["/a/b/c.ts", "/a/b/"],
    ["/a/bc/d.ts", "/a/b"],
    ["/x/y.ts", "/a/b"],
    ["C:\\proj\\src\\a.ts", "C:\\proj"],
    ["C:\\proj", "c:\\proj"],
    ["/a/b/c", "/"],
    ["/", "/"],
    ["  /a/b/c  ", " /a "],
    ["/a//b//c", "/a/b"]
  ];
  for (const [absolute, current] of cases) {
    test(`${JSON.stringify(absolute)} in ${JSON.stringify(current)}`, () => {
      expect(getRelativePath(absolute, current));
    });
  }
});
