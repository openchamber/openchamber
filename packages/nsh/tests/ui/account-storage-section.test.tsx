import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { accountStorageSectionStates, waitingSetupID } from "../../src/ui/account-storage-section.states";
import reactDark from "../../units/account-storage-section/react.dark.layout.json";
import reactLight from "../../units/account-storage-section/react.light.layout.json";
import { openUnit, pressDisabled, probeCount } from "../helpers/open-unit";

const states = [...accountStorageSectionStates];

describe("AccountStorageSection", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("account-storage-section", { colorScheme: scheme, width: 640, height: 3600 });
      for (const { id } of states) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id)!;
        expect(expected).toBeDefined();
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("account-storage-section", { width: 640, height: 3600 });
    const texts = app.texts();
    for (const [, label] of controls) expect(texts).toContain(label);
  });

  const controls = [
    ["setup-setup", "Turn on sync"],
    ["reset-rejoin", "Join the new storage"],
    ["unreadable-sign-out", "Sign out"],
  ] as const;

  test("names the local controls and sends the selected account once", async () => {
    const app = await openUnit("account-storage-section", { width: 640, height: 6000 });
    for (const [control, label] of controls) {
      const target = `id:account-storage-section-${control}`;
      expect(app.accessibility(target)?.role).toBe("button");
      expect(app.accessibility(target)?.name).toBe(label);
    }
    await app.press("id:account-storage-section-setup-setup");
    await app.waitUntil(() => probeCount(app, "account-storage-section-setup:setup:account-storage-section-setup") === 1);
    expect(app.count("id:account-storage-section-setup-setup")).toBe(0);
    await app.press("id:account-storage-section-reset-rejoin");
    await app.waitUntil(() => probeCount(app, "account-storage-section-reset:rejoin:account-storage-section-reset") === 1);
    expect(app.count("id:account-storage-section-reset-rejoin")).toBe(0);
    await app.press("id:account-storage-section-unreadable-sign-out");
    await app.waitUntil(() => probeCount(app, "account-storage-section-unreadable:sign-out:account-storage-section-unreadable") === 1);
  });

  test("a pending setup disables the control and ignores a second press", async () => {
    const app = await openUnit("account-storage-section", { width: 640, height: 3600 });
    const control = `id:${waitingSetupID}-setup`;
    const probe = `${waitingSetupID}:setup:${waitingSetupID}`;
    await app.press(control);
    await app.waitUntil(() => probeCount(app, probe) === 1);
    expect(app.accessibility(control)?.disabled).toBe(true);
    await pressDisabled(app, control);
    expect(probeCount(app, probe)).toBe(1);
  });
});
