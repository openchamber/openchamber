import { describe, expect, test } from "bun:test";
import * as device from "@/lib/device";

// why: every export reads the window itself. getDeviceInfo and readTabletLayout read
// innerWidth, matchMedia, navigator and document; the hooks read them in their state
// initializers. Bun has no window here, NSH's host layer has one sized to its window,
// so any call records a different device on each side. Only the export list is shared.
describe("lib/device", () => {
  test("exports", () => {
    expect(Object.keys(device).sort());
  });
});
