import { expectReactBox } from "../helpers/react-box";
import { expect, test } from "nsh/test";

import { directUrl, primary, relay } from "../../src/ui/mobile-connections-view.states";
import dark from "../../units/mobile-connections-view/react.dark.layout.json";
import light from "../../units/mobile-connections-view/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import type { ReferenceNode } from "../helpers/reference-a";

const unit = "mobile-connections-view";

for (const [colorScheme, reference] of [["light", light], ["dark", dark]] as const) {
  test(`welcome screen and manual connection action match React in ${colorScheme}`, async () => {
    const app = await openUnit(unit, { colorScheme });
    for (const id of [unit, `${unit}-manual`]) {
      await app.waitFor(`id:${id}`);
      const node = reference.nodes.find((candidate: ReferenceNode) => candidate.testID === id);
      if (!node) throw new Error(`React did not render ${id}`);
      expectReactBox({ id: id, height: app.layout(`id:${id}`)?.height }, { id: id, height: node.bounds.height });
      expectReactBox({ id, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, { id, fill: node.background });
    }
  });
}

test("manual connection requires an address and sends the entered address", async () => {
  const app = await openUnit(unit);
  await app.waitFor(`id:${unit}-manual`);
  const manual = app.accessibility(`id:${unit}-manual`);
  expect(manual?.role).toBe("button");
  expect(manual?.name).toContain("Connect by address");
  await app.press(`id:${unit}-manual`);
  await app.waitFor(`id:${unit}-submit`);
  expect(app.accessibility(`id:${unit}-submit`)).toMatchObject({ role: "button", name: "Connect", disabled: true });
  await expect(app.press(`id:${unit}-submit`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
  await app.type(`id:${unit}-url`, directUrl);
  await app.keyboard.press("enter");
  await app.waitFor("text:Could not reach that OpenChamber server.");
  expect(probeCount(app, `connect:${directUrl}`)).toBe(1);
});

test("busy connection disables both saved connection buttons", async () => {
  const name = `${unit}-busy`;
  const app = await openUnit(name);
  const lead = `id:${name}-connect-desk`;
  const other = `id:${name}-connect-spare`;
  await app.waitFor(lead);
  expect(app.accessibility(lead)).toMatchObject({ role: "button", name: "Connect", disabled: false });
  await app.press(lead);
  expect(app.accessibility(lead)).toMatchObject({ disabled: true });
  expect(app.accessibility(other)?.disabled).toBe(true);
  expect(probeCount(app, "connect:desk")).toBe(1);
});

test("password is required, submitted by Enter, and cleared by Cancel", async () => {
  const name = `${unit}-password`;
  const app = await openUnit(name);
  const connect = `id:${name}-connect-desk`;
  await app.waitFor(connect);
  await app.press(connect);
  await app.waitFor(`id:${name}-password`);
  expect(app.accessibility(`id:${name}-password`)?.name).toBe("Password");
  expect(app.accessibility(`id:${name}-unlock`)?.disabled).toBe(true);
  await app.type(`id:${name}-password`, "fixture-input");
  await app.keyboard.press("enter");
  await app.waitFor("text:Could not unlock that server. Check the password.");
  expect(probeCount(app, "submitted-password")).toBe(1);
  await app.press(`id:${name}-cancel-password`);
  await app.waitFor(connect);
  await app.press(connect);
  await app.waitFor(`id:${name}-password`);
  expect(app.accessibility(`id:${name}-unlock`)?.disabled).toBe(true);
});

test("editing a relay-only connection keeps the address and token fields hidden", async () => {
  const name = `${unit}-relay`;
  const app = await openUnit(name);
  await app.waitFor(`id:${name}-actions-${relay.id}`);
  await app.press(`id:${name}-actions-${relay.id}`);
  await app.waitFor(`id:${name}-edit`);
  await app.press(`id:${name}-edit`);
  await app.waitFor(`id:${name}-label`);
  expect(app.count(`id:${name}-url`)).toBe(0);
  expect(app.count(`id:${name}-token`)).toBe(0);
  await app.press(`id:${name}-submit`);
  await app.waitUntil(() => app.count(`id:${name}-form`) === 0);
  expect(probeCount(app, `save:${relay.id}:${relay.label}:`)).toBe(1);
});

test("removing the only saved connection requires confirmation and notifies the caller", async () => {
  const name = `${unit}-last`;
  const app = await openUnit(name);
  const actions = `id:${name}-actions-${primary.id}`;
  await app.waitFor(actions);
  expect(app.accessibility(actions)).toMatchObject({ role: "button", name: "Actions for Workstation" });
  await app.press(actions);
  const remove = `id:${name}-delete`;
  await app.waitFor(remove);
  await app.press(remove);
  expect(app.accessibility(remove)?.name).toBe("Confirm deleting Workstation");
  expect(probeCount(app, "remove:desk")).toBe(0);
  await app.press(remove);
  await app.waitUntil(() => app.count(actions) === 0);
  expect(probeCount(app, "forget:desk")).toBe(1);
  expect(probeCount(app, "remove:desk")).toBe(1);
  expect(probeCount(app, "active-deleted")).toBe(1);
});

test("scanning a direct URL in instances opens the form without connecting", async () => {
  const name = `${unit}-qr-add`;
  const app = await openUnit(name);
  await app.waitFor(`id:${name}-scan`);
  await app.press(`id:${name}-scan`);
  await app.waitFor(`id:${name}-url`);
  await app.press(`id:${name}-submit`);
  await app.waitUntil(() => probeCount(app, `save:new::${directUrl}`) === 1);
  expect(probeCount(app, `connect:${directUrl}`)).toBe(0);
});
