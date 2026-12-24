import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { accountStorageSectionStates, refusedCheck, waitingSetupID } from "../../src/ui/account-storage-section.states";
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

  test("a refused recovery kit code keeps the typed characters and says why", async () => {
    const app = await openUnit("account-storage-section", { width: 640, height: 3600 });
    const kit = "account-storage-section-recovery-setup-kit";
    const field = `id:${kit}-check >> label:Type the last four characters of the kit`;
    await app.type(field, refusedCheck);
    await app.press(`id:${kit}-confirm`);
    await app.waitUntil(() => app.texts().includes("Those are not the last four characters. Check the kit you saved."));
    expect(app.value(field)).toBe(refusedCheck);
    expect(app.accessibility(`id:${kit}-confirm`)?.disabled).toBe(false);
  });

  test("a storage refresh keeps the recovery kit typed to join", async () => {
    const app = await openUnit("account-storage-section", { width: 640, height: 3600 });
    const join = "account-storage-section-join-join";
    const field = `id:${join}-kit >> label:Recovery kit`;
    await app.press(`id:${join}-with-kit`);
    await app.type(field, "K7Q2-M9XD");
    await app.press(`id:${join}-with-code`);
    await app.waitUntil(() => app.accessibility(`id:${join}-with-code`)?.disabled === true);
    expect(app.value(field)).toBe("K7Q2-M9XD");
  });

  test("the status line follows an account that goes offline while it is checked", async () => {
    const offline = (app: Awaited<ReturnType<typeof openUnit>>) => app.texts().filter((text) => text === "Can't reach the account service. Sync resumes when it is back.").length;
    const steady = await openUnit("account-storage-section", { width: 640, height: 3600 });
    const before = offline(steady);
    const app = await openUnit("account-storage-section", { width: 640, height: 3600 }, { outage: "true" });
    await app.waitUntil(() => offline(app) === before + 1);
    expect(before).toBe(2);
  });
});
