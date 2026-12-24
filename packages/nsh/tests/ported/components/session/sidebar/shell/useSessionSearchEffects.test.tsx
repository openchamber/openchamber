import { expect, open, test } from "nsh/test";

import { headless } from "../../../../../helpers/open-unit";

const fixture = "./useSessionSearchEffects-app.tsx";

test("a search request focuses the native input and replaces its selected query", async () => {
  const app = await open(fixture);
  await app.type("id:elsewhere", "other");
  await app.keyboard.press("f6");
  expect(app.texts()).toContain("0:5");
  await app.keyboard.press("x");
  if (!headless(app)) expect(app.value("id:search")).toBe("x");
  expect(app.value("id:elsewhere")).toBe("other");
});

test("a hidden or unmounted sidebar stops listening to search requests", async () => {
  const app = await open(fixture);
  const waitForListeners = (count: number) =>
    app.waitUntil(() => app.accessibility("id:subscriptions")?.name === String(count));
  await waitForListeners(1);
  await app.press("id:hide");
  await waitForListeners(0);
  await app.type("id:elsewhere", "other");
  await app.keyboard.press("f6");
  await app.keyboard.press("x");
  expect(app.value("id:elsewhere")).toBe("otherx");
  expect(app.value("id:search")).toBe("token");

  await app.press("id:show");
  await waitForListeners(1);
  await app.press("id:unmount");
  await waitForListeners(0);
  await app.keyboard.press("f6");
  expect(app.shows("id:search")).toBe(false);
});
