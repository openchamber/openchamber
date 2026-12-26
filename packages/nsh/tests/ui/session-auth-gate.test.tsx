import { expectReactBox } from "../helpers/react-box";
import { expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { authID, SESSION_AUTH_STATES } from "../../src/ui/session-auth-gate.states";
import type { AuthStateKind } from "../../src/ui/session-auth-gate.states";
import reactDark from "../../units/session-auth-gate/react.dark.layout.json";
import reactLight from "../../units/session-auth-gate/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const open = (only: AuthStateKind, trusted = "false") => openUnit("session-auth-gate", {}, { only, trusted });
const locked = authID("locked");

for (const [colorScheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`every auth frame matches React in ${colorScheme}`, async () => {
    const app = await openUnit("session-auth-gate", { colorScheme, height: 4500 });
    for (const { kind } of SESSION_AUTH_STATES) {
      const testID = `${authID(kind)}-frame`;
      const node = reference.nodes.find((entry: { testID: string }) => entry.testID === testID);
      expect({ testID, found: Boolean(node) }).toEqual({ testID, found: true });
      expectReactBox({ id: testID, height: app.layout(`id:${testID}`)?.height }, { id: testID, height: node?.bounds.height });
      expectReactBox({ id: testID, fill: app.viewStyle(`id:${testID}`)?.backgroundColor ?? null }, {
        id: testID, fill: node?.background ?? null,
      });
    }
    expect(reference.nodes.some((node: { text?: string }) => Boolean(node.text))).toBe(true);
  });
}

test("a known home opens immediately and an unresolved home waits for its result", async () => {
  const ready = await open("ready");
  await ready.waitFor(`id:${authID("ready")}-child`);
  const app = await open("home");
  const id = authID("home");
  expect(app.shows(`id:${id}-child`)).toBe(false);
  await app.press(`id:${id}-settle-home`);
  await app.waitFor(`id:${id}-child`);
  await app.press(`id:${id}-settle-home`);
  expect(app.shows(`id:${id}-child`)).toBe(true);
});

test("a trusted local runtime stays open during a failed check", async () => {
  const app = await open("error", "true");
  await app.waitFor(`id:${authID("error")}-child`);
  expect(app.texts()).not.toContain(t("sessionAuth.locked.unlockTitle"));
  expect(app.texts()).not.toContain(t("sessionAuth.error.networkTitle"));
});

test("locked is authoritative; a failed password stays locked and editing clears its error", async () => {
  const app = await open("locked");
  const input = `id:${locked}-password`;
  const unlock = `id:${locked}-unlock`;
  await app.waitFor(input);
  expect(app.accessibility(unlock)).toMatchObject({ role: "button", name: t("sessionAuth.actions.unlockAria"), disabled: true });
  expect(app.accessibility(input)?.name).toBe(t("sessionAuth.password.placeholder"));
  await app.type(input, "wrong");
  await app.keyboard.press("enter");
  await app.waitFor(`id:${locked}-password-error`);
  expect(app.texts()).toContain(t("sessionAuth.error.incorrectPassword"));
  await app.type(input, "!");
  expect(app.count(`id:${locked}-password-error`)).toBe(0);
});

test("trust is passed to password submission and the accepted session mounts its content", async () => {
  const app = await open("locked");
  const trust = `id:${locked}-trust-device`;
  await app.waitFor(trust);
  expect(app.accessibility(trust)).toMatchObject({ role: "checkbox", name: t("sessionAuth.actions.trustDeviceAria") });
  await app.press(trust);
  await app.type(`id:${locked}-password`, "accepted");
  await app.press(`id:${locked}-unlock`);
  await app.waitFor(`id:${locked}-child`);
  expect(probeCount(app, `${locked}:submit:accepted:true`)).toBe(1);
});

test("changing host fences off a successful password response from the old one", async () => {
  const app = await open("locked");
  await app.waitFor(`id:${locked}-password`);
  await app.type(`id:${locked}-password`, "wait");
  await app.press(`id:${locked}-unlock`);
  expect(app.accessibility(`id:${locked}-unlock`)).toMatchObject({ disabled: true, name: t("sessionAuth.actions.unlockingAria") });
  await app.press(`id:${locked}-change-host`);
  await app.waitFor(`id:${locked}-password`);
  expect(app.count(`id:${locked}-child`)).toBe(0);
  expect(probeCount(app, `${locked}:authenticated`)).toBe(0);
  expect(app.accessibility(`id:${locked}-unlock`)?.disabled).toBe(true);
});

test("a tunnel lock leaves out the password form", async () => {
  const app = await open("tunnel");
  await app.waitUntil(() => app.texts().includes(t("sessionAuth.locked.tunnelTitle")));
  expect(app.count(`id:${authID("tunnel")}-password`)).toBe(0);
});

test("when the server sends a retry limit the reported timeout determines the wording", async () => {
  const app = await open("rate-multiple");
  await app.waitFor(`id:${authID("rate-multiple")}-retry`);
  expect(app.texts()).toContain(t("sessionAuth.error.rateLimitDescriptionPlural", { minutes: 3 }));
});

test("passkey setup without a password stays in the form and names what is missing", async () => {
  const app = await open("passkey-setup");
  const add = `id:${authID("passkey-setup")}-add-passkey`;
  await app.waitFor(add);
  await app.press(add);
  expect(app.texts()).toContain(t("sessionAuth.error.enterPasswordForPasskey"));
});

test("signing back in when the session is already alive releases expiry without hiding the workspace", async () => {
  const app = await open("expired");
  const id = authID("expired");
  await app.waitFor(`id:${id}-login`);
  expect(app.shows(`id:${id}-child`)).toBe(true);
  await app.press(`id:${id}-login`);
  await app.waitFor(`id:${id}-login`, { state: "gone" });
  expect(app.shows(`id:${id}-child`)).toBe(true);
  expect(probeCount(app, `${id}:authenticated`)).toBe(1);
});

test("a press on the words Trust this device ticks the box, as a press on the box does", async () => {
  const app = await open("locked");
  const trust = `id:${locked}-trust-device`;
  await app.waitFor(trust);
  await app.press(`text:${t("sessionAuth.actions.trustDevice")}`);
  expect(app.accessibility(trust)).toMatchObject({ checked: "true" });
  await app.press(trust);
  expect(app.accessibility(trust)).toMatchObject({ checked: "false" });
});
