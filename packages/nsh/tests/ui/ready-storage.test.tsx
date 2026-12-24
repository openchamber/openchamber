import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import reactDark from "../../units/ready-storage/react.dark.layout.json";
import reactLight from "../../units/ready-storage/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactTexts } from "../helpers/react-text";

const part = (state: string, name: string) => `id:ready-storage-${state}-${name}`;
const open = (state: string) => openUnit("ready-storage", {}, { state: `ready-storage-${state}` });

describe("ReadyStorage", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`the default controls and layout match React in ${scheme}`, async () => {
      const app = await openUnit("ready-storage", { colorScheme: scheme });
      for (const id of ["ready-storage-base", "ready-storage-base-sync-now", "ready-storage-base-new-kit"]) {
        const node = react.nodes.find((entry: { testID: string | null }) => entry.testID === id);
        expect(node).toBeDefined();
        if (!node) continue;
        expectReactBox({ id: id, height: app.layout(`id:${id}`)?.height }, { id: id, height: node.bounds.height });
        expectReactBox({ id, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, { id, fill: node.background });
      }
      expectReactTexts(app, react.nodes);
    });
  }

  test("ready sync and the new kit have labeled buttons and invoke their actions", async () => {
    const app = await open("base");
    expect(app.accessibility(part("base", "sync-now"))?.role).toBe("button");
    expect(app.accessibility(part("base", "sync-now"))?.name).toBe(t("settings.account.storage.syncNow"));
    await app.press(part("base", "sync-now"));
    expect(probeCount(app, "sync-now")).toBe(1);
    await app.press(part("base", "new-kit"));
    expect(probeCount(app, "new-kit")).toBe(1);
  });

  test("the two first-sync buttons send the matching choice", async () => {
    const app = await open("choice");
    expect(app.texts()).toContain(t("settings.account.storage.status.needsChoice"));
    await app.press(part("choice", "choose-account"));
    expect(probeCount(app, "first:account")).toBe(1);
    expect(probeCount(app, "first:local")).toBe(0);
    await app.press(part("choice", "choose-local"));
    expect(probeCount(app, "first:local")).toBe(1);
    const busy = await open("choice-busy");
    expect(busy.accessibility(part("choice-busy", "choose-account"))?.disabled).toBe(true);
    expect(busy.accessibility(part("choice-busy", "choose-local"))?.disabled).toBe(true);
  });

  test("rotating keys show a spinner and disable new-kit creation", async () => {
    const app = await open("rotating");
    expect(app.shows(part("rotating", "spinner"))).toBe(true);
    expect(app.texts()).toContain(t("settings.account.storage.rotating"));
    expect(app.accessibility(part("rotating", "new-kit"))?.disabled).toBe(true);
    const syncing = await open("syncing");
    expect(syncing.shows(part("syncing", "spinner"))).toBe(true);
    expect(syncing.texts()).toContain(t("settings.account.storage.status.syncing"));
  });

  test("an unconfigured device cannot sync; the phone does not show sync controls", async () => {
    const app = await open("unconfigured");
    expect(app.accessibility(part("unconfigured", "sync-now"))?.disabled).toBe(true);
    const phone = await open("phone");
    expect(phone.texts()).toContain(t("settings.account.storage.phone.role"));
    expect(phone.count(part("phone", "sync-now"))).toBe(0);
    expect(phone.count(part("phone", "new-kit"))).toBe(0);
  });

  test("a sync error shows the namespace's diagnostic", async () => {
    const app = await open("sync-error");
    expect(app.texts()).toContain(t("settings.account.storage.status.error", { message: "The account server did not answer." }));
  });

  test("a storage refresh keeps the typed approval code, and a wrong code says why", async () => {
    const app = await open("requests");
    const request = "id:ready-storage-requests";
    const field = `${request} >> label:${t("settings.account.storage.requests.codeLabel", { device: "Робочий компʼютер" })}`;
    await app.type(field, "K7Q2-M9XD");
    await app.press(part("requests", "sync-now"));
    expect(probeCount(app, "sync-now")).toBe(1);
    expect(app.value(field)).toBe("K7Q2-M9XD");
    await app.type(field, "-WRTA");
    await app.submit(field);
    await app.waitUntil(() => app.texts().includes("The code does not match."));
    expect(app.value(field)).toBe("K7Q2-M9XD-WRTA");
  });
});
