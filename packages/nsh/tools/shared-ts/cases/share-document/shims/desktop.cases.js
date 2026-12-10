import { describe, expect, test } from "bun:test";
import { isDesktopShell, isVSCodeRuntime } from "@/share-document/shims/desktop";

describe("desktop shim", () => {
  test("isVSCodeRuntime", () => {
    expect(isVSCodeRuntime());
  });
  test("isDesktopShell", () => {
    expect(isDesktopShell());
  });
});
