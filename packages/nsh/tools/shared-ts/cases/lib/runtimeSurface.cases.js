import { describe, expect, test } from "bun:test";
import * as surface from "@/lib/runtimeSurface";

// why: resolveHostedSurface, isMobileSurfaceRuntime and watchHostedSurfaceViewport read
// window.__OPENCHAMBER_SURFACE__, location.search, screen, matchMedia and navigator
// themselves. Bun has no window, so it always answers "desktop" through the early
// return; NSH's host window answers from the host's idiom and size, which on a phone
// host is "mobile". Neither is the module's logic, so only the constant is recorded.
describe("lib/runtimeSurface", () => {
  test("exports", () => {
    expect(Object.keys(surface).sort());
  });
  test("the short side from which the tablet layout applies", () => {
    expect(surface.TABLET_LAYOUT_MIN_SHORT_SIDE_PX);
  });
});
