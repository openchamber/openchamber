import { expect, test } from "nsh/test";

import { createFrameAnnotation } from "../../../../src/ported/components/browser/useFrameAnnotation";

function fixture(writable: boolean) {
  const calls: unknown[] = [];
  let resolveProbe = (_ready: boolean) => {};
  const pending = new Promise<boolean>((resolve) => { resolveProbe = resolve; });
  const actions = createFrameAnnotation(() => ({
    pageKey: "page",
    directory: "/repo",
    intro: "",
    describePage: (payload) => payload,
    hasFrame: () => true,
    canAnnotate: () => writable,
    createSession: () => {
      calls.push("create");
      return {
        probe: (timeout) => { calls.push(timeout); return pending; },
        focus: () => { calls.push("focus"); },
        run: async () => { calls.push("run"); return null; },
        cancel: () => { calls.push("cancel"); },
        dispose: () => { calls.push("dispose"); },
      };
    },
    attachAnnotation: async () => { calls.push("attach"); },
  }), (active) => calls.push(active), (error) => calls.push(error));
  return { ...actions, calls, resolveProbe };
}

test("a pinned page without a writable composer refuses annotation before creating a session", async () => {
  const page = fixture(false);
  await page.toggle();
  expect(page.calls).toEqual(["readOnly"]);
  expect(page.handleEscape(false)).toBe(false);
});

test("Escape cancels the active page and a late bridge reply does not focus it", async () => {
  const page = fixture(true);
  const opening = page.toggle();
  expect(page.handleEscape(true)).toBe(false);
  expect(page.handleEscape(false)).toBe(true);
  page.resolveProbe(true);
  await opening;
  expect(page.calls).toEqual(["create", true, 1500, false, "cancel", "dispose"]);
});
