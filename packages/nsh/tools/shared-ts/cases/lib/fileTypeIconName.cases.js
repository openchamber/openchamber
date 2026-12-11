import { describe, expect, test } from "bun:test";
import { fileTypeIconName } from "@/lib/fileTypeIconName";

const PATHS = ["a.ts", "a.tsx", "src/a.py", "README.md", "draw.excalidraw.md", "Dockerfile", ".env.local", "a.PNG", "C:\\x\\b.rs", "bun.lock", "a.zig", "none", "", "a.unknown"];

describe("fileTypeIconName", () => {
  test("dark", () => {
    expect(PATHS.map((path) => [path, fileTypeIconName(path)]));
  });
  test("light", () => {
    expect(PATHS.map((path) => [path, fileTypeIconName(path, { themeVariant: "light" })]));
  });
  test("an extension of its own", () => {
    expect([fileTypeIconName("notes", { extension: "md" }), fileTypeIconName("notes", { extension: " " })]);
  });
});
