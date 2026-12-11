import { describe, expect, test } from "bun:test";
import * as m from "@/lib/utils";

describe("lib/utils", () => {
  test("exports", () => {
    expect(Object.keys(m).sort());
  });
  test("isRecord", () => {
    expect([{}, [], null, undefined, "x", 1, () => 1].map((v) => m.isRecord(v)));
  });
  test("cn merges classes and resolves Tailwind conflicts", () => {
    expect([
      m.cn(),
      m.cn("px-2", "px-4"),
      m.cn("text-sm", false, null, undefined, "font-bold"),
      m.cn(["p-1", { "p-3": true, hidden: false }], "m-2"),
      m.cn("bg-red-500 hover:bg-red-600", "bg-blue-500"),
    ]);
  });
  test("platform helpers under a fixed navigator", () => {
    const own = Object.getOwnPropertyDescriptor(globalThis, "navigator");
    const agents = [
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/605.1.15",
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
      "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36",
      "",
    ];
    try {
      expect(agents.map((userAgent) => {
        Object.defineProperty(globalThis, "navigator", { value: { userAgent }, configurable: true, writable: true });
        return [m.isMacOS(), m.isWindows(), m.getRevealLabelKey()];
      }));
    } finally {
      if (own) Object.defineProperty(globalThis, "navigator", own);
      else Reflect.deleteProperty(globalThis, "navigator");
    }
  });
  test("truncatePathMiddle", () => {
    const long = "/very/long/directory/structure/with/many/segments/file.tsx";
    expect([
      m.truncatePathMiddle("short/path.ts"),
      m.truncatePathMiddle(""),
      m.truncatePathMiddle(undefined),
      m.truncatePathMiddle("a".repeat(60)),
      m.truncatePathMiddle(long),
      m.truncatePathMiddle(long, { maxLength: 20 }),
      m.truncatePathMiddle(long, { maxLength: 4 }),
      m.truncatePathMiddle("/very/long/directory/structure/with/many/segments/trailing/"),
      m.truncatePathMiddle("/x//y////" + "z".repeat(40) + "/name.ts", { maxLength: 30 }),
      m.truncatePathMiddle("/dir/" + "f".repeat(50) + ".ts"),
    ]);
  });
  test("formatPathForDisplay", () => {
    expect([
      m.formatPathForDisplay(null),
      m.formatPathForDisplay(""),
      m.formatPathForDisplay("/"),
      m.formatPathForDisplay("///"),
      m.formatPathForDisplay("/home/me", "/home/me/"),
      m.formatPathForDisplay("/home/me/projects/app/", "/home/me"),
      m.formatPathForDisplay("/home/meow/app", "/home/me"),
      m.formatPathForDisplay("/srv/app", "/"),
      m.formatPathForDisplay("/srv/app/", null),
      m.formatPathForDisplay("relative/dir"),
    ]);
  });
  test("formatDirectoryName", () => {
    expect([
      m.formatDirectoryName(undefined),
      m.formatDirectoryName(""),
      m.formatDirectoryName("/"),
      m.formatDirectoryName("//"),
      m.formatDirectoryName("/home/me/", "/home/me"),
      m.formatDirectoryName("/home/me/projects/app/", "/home/me"),
      m.formatDirectoryName("/srv", "/"),
      m.formatDirectoryName("single"),
    ]);
  });
  test("fuzzyMatch", () => {
    expect([
      m.fuzzyMatch("anything", ""),
      m.fuzzyMatch("", "q"),
      m.fuzzyMatch("OpenChamber", "chamber"),
      m.fuzzyMatch("OpenChamber", "opnchmbr"),
      m.fuzzyMatch("OpenChamber", "zzzzqqq"),
      m.fuzzyMatch("settings.json", "setngs"),
    ]);
  });
});
