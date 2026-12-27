import { expect, test } from "nsh/test";

import { ownServerFailed } from "../../src/testbuild/startup-failure";

test("a slow OpenCode start is not shown as a failed one", () => {
  for (const state of ["down", "connecting"] as const) {
    const waiting = { state, error: "GET /api/event: timeout" };
    expect(ownServerFailed(waiting, true)).toBe(false);
    expect(ownServerFailed(waiting, false)).toBe(true);
  }
  expect(ownServerFailed({ state: "connecting", error: "" }, false)).toBe(false);
});

test("a refused sign-in is a failure at once", () => {
  expect(ownServerFailed({ state: "down", error: "GET /api/event: 401" }, true)).toBe(true);
  expect(ownServerFailed({ state: "error", error: "no" }, true)).toBe(true);
});
