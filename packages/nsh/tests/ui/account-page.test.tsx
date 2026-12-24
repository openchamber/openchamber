import { expectReactBox } from "../helpers/react-box";
import { expect, test } from "nsh/test";

import { account, flow } from "../../src/ui/account-page.states";
import reactDark from "../../units/account-page/react.dark.layout.json";
import reactLight from "../../units/account-page/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import type { ReferenceNode } from "../helpers/reference-a";

const unit = "account-page";
const row = `${unit}-account-${account.id}`;

for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`the signed-in page and account action match React in ${scheme}`, async () => {
    const app = await openUnit(unit, { colorScheme: scheme });
    await app.waitFor(`id:${row}-signout`);
    for (const id of [unit, `${row}-signout`, `${unit}-machines`]) {
      const expected = react.nodes.find((node: ReferenceNode) => node.testID === id);
      if (!expected) throw new Error(`React did not draw ${id}`);
      const actual = app.layout(`id:${id}`);
      expect(actual).not.toBeNull();
      expectReactBox({ id: expected?.testID, height: actual?.height }, { id: expected?.testID, height: expected.bounds.height });
      expectReactBox({ id, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, { id, fill: expected.background });
    }
  });
}

test("approvals and invitations stay in Account and the computer link opens Machines", async () => {
  const app = await openUnit(unit);
  await app.waitFor("text:Devices asking to be added");
  const visible = app.texts();
  expect(visible).toContain("Add New laptop to your account?");
  expect(visible).toContain("Add a device to this account");
  expect(visible).toContain("Manage devices on the website");
  expect(visible).not.toContain("My machines");
  expect(visible).not.toContain("Old laptop");
  expect(probeCount(app, "refresh")).toBe(1);
  const link = `id:${unit}-machines`;
  expect(app.accessibility(link)).toMatchObject({ role: "button", name: "Your computers are in Settings › Machines" });
  await app.press(link);
  await app.waitUntil(() => probeCount(app, "settings:remote-instances") === 1);
});

test("account management, device management and deletion use their own URLs", async () => {
  const app = await openUnit(unit);
  const manage = `id:${row}-manage`;
  const devices = `id:${row}-devices`;
  await app.waitFor(manage);
  expect(app.accessibility(devices)).toMatchObject({ role: "button", name: "Manage devices on the website" });
  await app.press(manage);
  await app.press(devices);
  await app.press(`id:${unit}-delete-account`);
  await app.waitUntil(() => probeCount(app, `open:${account.siteUrl}/account/delete/`) === 1);
  expect(probeCount(app, `open:${account.siteUrl}/account/`)).toBe(1);
  expect(probeCount(app, `open:${account.siteUrl}/account/#devices`)).toBe(1);
});

test("Sign out asks for confirmation, and Cancel leaves the account signed in", async () => {
  const app = await openUnit(unit);
  const signout = `id:${row}-signout`;
  await app.waitFor(signout);
  expect(app.accessibility(signout)).toMatchObject({ role: "button", name: "Sign out", disabled: false });
  await app.press(signout);
  const popup = `id:${unit}-confirm-popup`;
  await app.waitFor(popup);
  expect(app.accessibility("role:dialog")).toMatchObject({ role: "dialog", name: `Sign out of ${account.email}?` });
  await app.press(`id:${unit}-confirm-decline`);
  await app.waitUntil(() => app.count(popup) === 0);
  expect(probeCount(app, `signout:${account.id}`)).toBe(0);
  expect(app.count(signout)).toBe(1);
});

test("confirmed sign-out sends the account ID and removes the account, including offline revocation", async () => {
  const alias = `${unit}-offline-signout`;
  const app = await openUnit(alias);
  await app.waitFor(`id:${alias}-account-${account.id}-signout`);
  await app.press(`id:${alias}-account-${account.id}-signout`);
  const action = `id:${alias}-confirm-action`;
  await app.waitFor(action);
  expect(app.accessibility(action)).toMatchObject({ role: "button", name: "Sign out" });
  await app.press(action);
  await app.waitFor(`id:${alias}-signin`);
  expect(probeCount(app, `signout:${account.id}`)).toBe(1);
  await app.waitFor(`text:Signed out of ${account.email} here. The account service will be told once it can be reached.`);
});

test("the sign-in transition presents the code and opens the complete verification URL", async () => {
  const alias = `${unit}-signed-out`;
  const app = await openUnit(alias);
  await app.waitFor(`id:${alias}-signin`);
  expect(app.accessibility(`id:${alias}-signin`)).toMatchObject({ role: "button", name: "Sign in" });
  await app.press(`id:${alias}-signin`);
  await app.waitFor(`text:${flow.userCode}`);
  expect(probeCount(app, "signin")).toBe(1);
  expect(probeCount(app, `open:${flow.verificationUriComplete}`)).toBe(1);
  const browser = `id:${alias}-flow-open`;
  expect(app.accessibility(browser)).toMatchObject({ role: "button", name: "Open browser" });
  await app.press(browser);
  await app.waitUntil(() => probeCount(app, `open:${flow.verificationUriComplete}`) === 2);
  await app.press(`id:${alias}-flow-cancel`);
  await app.waitFor(`id:${alias}-signin`);
  expect(probeCount(app, "cancel-flow")).toBe(1);
});

test("starting or cancelling sign-in disables the active control", async () => {
  const startAlias = `${unit}-starting`;
  const starting = await openUnit(startAlias);
  const signIn = `id:${startAlias}-signin`;
  await starting.waitFor(signIn);
  await starting.press(signIn);
  expect(starting.accessibility(signIn)?.disabled).toBe(true);
  await expect(starting.press(signIn)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
  const cancelAlias = `${unit}-cancelling`;
  const cancelling = await openUnit(cancelAlias);
  const cancel = `id:${cancelAlias}-flow-cancel`;
  await cancelling.waitFor(cancel);
  await cancelling.press(cancel);
  expect(cancelling.accessibility(cancel)?.disabled).toBe(true);
  expect(probeCount(cancelling, "cancel-flow")).toBe(1);
});

test("enterprise mode and load failure show different messages and no sign-in button", async () => {
  for (const [suffix, text] of [
    ["enterprise", "Enterprise mode turns OpenChamber accounts off here."],
    ["load-failed", "Could not read the account status from this server."],
    ["not-launched", "OpenChamber accounts are not available in this build."],
  ]) {
    const alias = `${unit}-${suffix}`;
    const app = await openUnit(alias);
    await app.waitFor(`text:${text}`);
    expect(app.count(`id:${alias}-signin`)).toBe(0);
  }
});
