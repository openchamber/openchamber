import { expectReactBox } from "../helpers/react-box";
import { expect, test } from "nsh/test";

import { placeholderInput, sessionPlaceholderStates, stoppedSpace } from "../../src/ui/session-placeholder.states";
import { resolveSessionPlaceholder } from "../../src/ui/session-placeholder";
import reactDark from "../../units/session-placeholder/react.dark.layout.json";
import reactLight from "../../units/session-placeholder/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const part = (id: string, suffix: string) => `id:session-placeholder-${id}-${suffix}`;

for (const [scheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`each placeholder and its frame match React in ${scheme}`, async () => {
    const app = await openUnit("session-placeholder", { colorScheme: scheme, height: 1120 });
    for (const { id, branch } of sessionPlaceholderStates) {
      const unitId = `session-placeholder-${id}-${branch}`;
      const frameId = `session-placeholder-${id}-frame`;
      const frame = reference.nodes.find((node: { testID: string | null }) => node.testID === frameId);
      expect(frame).toBeDefined();
      expectReactBox({ id: frameId, height: app.layout(`id:${frameId}`)?.height }, { id: frameId, height: frame?.bounds.height });
      expectReactBox({ id: frameId, fill: app.viewStyle(`id:${frameId}`)?.backgroundColor ?? null }, {
        id: frameId, fill: frame?.background,
      });
      if (branch === "none") {
        expect(reference.nodes.some((node: { testID: string | null }) => node.testID === unitId)).toBe(false);
        continue;
      }
      const expected = reference.nodes.find((node: { testID: string | null }) => node.testID === unitId);
      expect(expected).toBeDefined();
      expect(app.count(`id:${unitId}`)).toBe(1);
      expectReactBox({ id: unitId, height: app.layout(`id:${unitId}`)?.height }, { id: unitId, height: expected?.bounds.height });
      expectReactBox({ id: unitId, fill: app.viewStyle(`id:${unitId}`)?.backgroundColor ?? null }, {
        id: unitId, fill: expected?.background,
      });
    }
    expect(app.texts()).toContain("Session could not be loaded");
    await app.waitUntil(() => app.texts().includes("תוקף ההתחברות פג, ולכן השרת דחה את הבקשה. אחרי התחברות השיחה תיטען."), { timeout: 5000 });
  });
}

test("idle and working sessions load the same skeleton until the first rows arrive", async () => {
  const app = await openUnit("session-placeholder");
  for (const id of ["hydrating-idle", "hydrating-busy", "stopped-space-no-directory"]) {
    expect(app.count(part(id, "hydration"))).toBe(1);
    expect(app.count(part(id, "error"))).toBe(0);
  }
  expect(app.viewStyle(part("hydrating-expanded", "hydration"))?.opacity).toBe(0);
});

test("history errors keep retry available while working with no rows", async () => {
  const app = await openUnit("session-placeholder");
  for (const id of ["error-busy", "error-idle-with-partial-rows"]) {
    expect(app.count(part(id, "title"))).toBe(1);
    expect(app.accessibility(part(id, "retry"))).toMatchObject({ role: "button", name: "Try again", disabled: false });
    await app.press(part(id, "retry"));
    await app.waitFor(part(id, "result"));
    expect(probeCount(app, `${id}:retry`)).toBe(1);
  }
});

test("a busy transcript or a cached transcript keeps its rows after a failed history read", () => {
  const retrySessionLoad = () => undefined;
  for (const values of [
    { messageCount: 2, sessionIsWorking: true, loadStatus: "error" },
    { messageCount: 2, showsCachedRows: true, loadStatus: "error" },
    { messageCount: 4, sessionIsWorking: true },
  ]) {
    expect(resolveSessionPlaceholder({ ...placeholderInput, ...values, retrySessionLoad })).toBeUndefined();
  }
});

test("successful empty history uses an empty holder, including under the expanded composer", async () => {
  const app = await openUnit("session-placeholder");
  expect(app.count(part("empty-loaded", "empty"))).toBe(1);
  expect(app.count(part("empty-loaded", "hydration"))).toBe(0);
  expect(app.count(part("empty-loaded", "error"))).toBe(0);
  expect(app.viewStyle(part("empty-expanded", "empty"))?.opacity).toBe(0);
});

test("the expired-session action requests reauthentication without retrying the load", async () => {
  const app = await openUnit("session-placeholder");
  await app.waitFor("role:button[התחבר]");
  expect(app.accessibility(part("error-auth", "login"))).toMatchObject({ role: "button", name: "התחבר", disabled: false });
  await app.press(part("error-auth", "login"));
  await app.waitFor(part("error-auth", "result"));
  expect(probeCount(app, "error-auth:reauthenticating")).toBe(1);
  expect(probeCount(app, "error-auth:retry")).toBe(0);
});

test("tab and Enter reach the error action without opening the login flow", async () => {
  const app = await openUnit("session-placeholder");
  await app.keyboard.press("tab");
  await app.keyboard.press("enter");
  await app.waitFor(part("error-busy", "result"));
  expect(probeCount(app, "error-busy:retry")).toBe(1);
  expect(probeCount(app, "error-auth:reauthenticating")).toBe(0);
});

test("the compact draft renders while entering and exiting, but not over the expanded composer", async () => {
  const app = await openUnit("session-placeholder", { height: 1120 });
  expect(app.count(part("draft-compact", "draft"))).toBe(1);
  expect(app.viewStyle(part("draft-exiting", "draft"))?.opacity).toBe(0);
  expect(app.count(part("draft-normal", "draft"))).toBe(0);
  expect(app.count(part("draft-expanded", "draft"))).toBe(0);
});

test("a stopped space takes priority over the history error and starts its own space", async () => {
  const app = await openUnit("session-placeholder", { height: 1120 });
  expect(app.count(part("stopped-space", "error"))).toBe(0);
  const start = part("stopped-space", "space-start");
  expect(app.accessibility(start)).toMatchObject({ role: "button", disabled: false });
  await app.press(start);
  expect(probeCount(app, `${stoppedSpace.id}:start`)).toBe(1);
});
