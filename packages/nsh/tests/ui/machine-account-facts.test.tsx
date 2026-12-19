import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { devicesUrl, machineAccountFactsMenuStates, machineAccountFactsStates } from "../../src/ui/machine-account-facts.states";
import interactions from "../../units/machine-account-facts/interactions.json";
import reactDark from "../../units/machine-account-facts/react.dark.layout.json";
import reactLight from "../../units/machine-account-facts/react.light.layout.json";
import { headless, openUnit, probeCount } from "../helpers/open-unit";

const setup = "machine-account-facts-setup";
const menu = "machine-account-facts-menu-closed";
const unit = "machine-account-facts";
const addLabel = "Zu deinem Konto hinzufügen";
const removeLabel = "Aus deinem Konto entfernen…";

type ReferenceNode = { testID: string | null; text?: string; bounds: { height: number }; background: string | null };

async function openFixture(colorScheme: "light" | "dark" = "light", state?: string) {
  const app = await openUnit(unit, { colorScheme, height: 1400 }, state ? { state } : {});
  await app.waitFor("id:fixture");
  return app;
}

async function play(app: App, steps: (typeof interactions)[number]["steps"]) {
  for (const step of steps) {
    if ("hover" in step && step.hover) await app.hover(`id:${step.hover}`);
    else if ("press" in step && step.press) await app.press(`id:${step.press}`);
    else if ("waitFor" in step && step.waitFor) await app.waitFor(`id:${step.waitFor}`);
    else if ("key" in step && step.key) await app.keyboard.press(step.key === "ArrowDown" ? "down" : step.key.toLowerCase());
  }
}

describe("Machine account facts", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`matches React's state heights, fills and text in ${scheme}`, async () => {
      const app = await openFixture(scheme);
      for (const { id } of [...machineAccountFactsStates, ...machineAccountFactsMenuStates]) {
        const expected = react.nodes.find((node: ReferenceNode) => node.testID === id);
        expect({ id, reference: !!expected }).toEqual({ id, reference: id !== "machine-account-facts-unavailable" });
        if (!expected) {
          expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
          continue;
        }
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
      const texts = app.texts();
      for (const node of react.nodes) if (node.text) expect(texts).toContain(node.text);
    });
  }

  test("reserves an empty pending line and offers setup only to a known nonmember with a setup callback", async () => {
    const app = await openFixture();
    expect(app.count("id:machine-account-facts-unavailable")).toBe(0);
    expect(app.layout("id:machine-account-facts-pending")?.height).toBe(app.layout("id:machine-account-facts-member")?.height);
    for (const state of ["pending", "unavailable", "member", "nonmember"]) {
      expect(app.count(`id:machine-account-facts-${state}-setup`)).toBe(0);
      expect(probeCount(app, `machine-account-facts-${state}:setup`)).toBe(0);
    }
    expect(app.texts()).toContain("Nicht in deinem Konto");
    expect(app.accessibility(`id:${setup}-setup`)).toMatchObject({ role: "button", name: addLabel });
  });

  test("reports membership and access to synced data separately and exposes removal only for members", async () => {
    const app = await openFixture();
    expect(app.texts()).toContain("In deinem Konto");
    expect(app.texts()).toContain("In deinem Konto · Kann deine synchronisierten Daten lesen");
    for (const state of ["absent", "nonmember"]) {
      expect(app.count(`id:machine-account-facts-menu-${state}-remove`)).toBe(0);
    }
    expect(app.accessibility("id:machine-account-facts-menu-keys-remove")).toMatchObject({
      role: "menuitem", name: removeLabel,
    });
  });

  test("the menu's disabled reason blocks removal", async () => {
    const disabled = "machine-account-facts-menu-disabled";
    const app = await openFixture("light", disabled);
    await app.waitFor(`id:${disabled}-remove`);
    expect(app.accessibility(`id:${disabled}-remove`)).toMatchObject({ role: "menuitem", name: removeLabel, disabled: true });
    await expect(app.press(`id:${disabled}-remove`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, `${disabled}:open:${devicesUrl}`)).toBe(0);
  });

  test("removal opens the account devices page through the native opener when no override is supplied", async () => {
    const app = await openUnit(unit, {}, { state: menu, nativeOpener: "true" });
    if (!headless(app)) return;
    await app.waitFor(`id:${menu}-trigger`);
    await app.press(`id:${menu}-trigger`);
    await app.waitFor(`id:${menu}-remove`);
    await app.press(`id:${menu}-remove`);
    await app.waitUntil(() => app.openedUrls().length > 0);
    expect(app.openedUrls()).toEqual([devicesUrl]);
  });

  for (const { id, from, steps } of interactions) {
    test(id, async () => {
      const app = await openFixture("light", from);
      await play(app, steps);
      if (id === `${setup}-hover`) {
        expect(app.viewStyle(`id:${setup}-setup`)?.backgroundColor).toBeDefined();
        expect(probeCount(app, `${setup}:setup`)).toBe(0);
      } else if (id.startsWith(`${setup}-`)) {
        await app.waitUntil(() => probeCount(app, `${setup}:setup`) > 0);
        expect(probeCount(app, `${setup}:setup`)).toBe(1);
        expect(app.shows(`id:${setup}-activated`)).toBe(true);
      } else if (id.endsWith("-opened")) {
        expect(app.accessibility(`id:${menu}-trigger`)).toMatchObject({ role: "button", name: "In deinem Konto", expanded: true });
        expect(probeCount(app, `${menu}:opened`)).toBe(1);
      } else if (id.endsWith("-hover") || id.endsWith("-highlighted")) {
        expect(app.viewStyle(`id:${menu}-remove`)?.backgroundColor).toBeDefined();
        expect(probeCount(app, `${menu}:open:${devicesUrl}`)).toBe(0);
      } else if (id.endsWith("-http-port")) {
        expect(probeCount(app, `${from}:open:http://account.example:8080/account/#devices`)).toBe(1);
        expect(probeCount(app, `${from}:open:${devicesUrl}`)).toBe(0);
      } else if (id.endsWith("-non-http")) {
        expect(probeCount(app, `${from}:open:ftp://account.example/account/#devices`)).toBe(0);
        await app.waitFor(`id:${from}-remove`, { state: "gone" });
      } else {
        await app.waitFor(`id:${menu}-remove`, { state: "gone" });
        expect(probeCount(app, `${menu}:closed`)).toBe(1);
        expect(probeCount(app, `${menu}:open:${devicesUrl}`)).toBe(id.endsWith("-dismissed") ? 0 : 1);
      }
    });
  }
});
