import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import reactDark from "../../units/mobile-machine-list/react.dark.layout.json";
import reactLight from "../../units/mobile-machine-list/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const open = () => openUnit("mobile-machine-list");

describe("MobileMachines", () => {
  for (const [scheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`matches the default machine list in ${scheme}`, async () => {
      const app = await openUnit("mobile-machine-list", { colorScheme: scheme });
      for (const id of ["phone-machines", "phone-machines-desktop", "phone-machines-refused", "phone-machines-hub-pair"]) {
        const node = reference.nodes.find((item: { testID: string | null }) => item.testID === id);
        if (!node) throw new Error(`Missing React phone machine fixture ${id}`);
        expectReactBox({ id: node?.testID, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, { id: node?.testID, height: node.bounds.height, fill: node.background });
      }
      expect(app.texts()).toContain("Development Mac");
    });
  }

  test("hides saved and current machines and distinguishes direct hub access from pairing", async () => {
    const app = await open();
    expect(app.texts()).not.toContain("Already saved");
    expect(app.texts()).not.toContain("Current machine");
    await app.press("id:phone-machines-hub");
    expect(probeCount(app, 'hub:{"kind":"address","url":"https://studio.example.test","label":"Studio Server"}')).toBe(1);
    await app.press("id:phone-machines-hub-pair");
    expect(probeCount(app, 'hub:{"kind":"pairing","label":"Pairing Only"}')).toBe(1);
  });

  test("an account attempt uses the owning account and disables all machine actions while connecting", async () => {
    const app = await open();
    const desktop = "id:phone-machines-desktop";
    expect(app.accessibility(desktop)?.role).toBe("button");
    expect(app.accessibility(desktop)?.name).toBe("Development Mac Online");
    await app.press(desktop);
    expect(probeCount(app, "account:fixture-account:fixture-desktop")).toBe(1);
    expect(app.accessibility("id:phone-machines-offline")?.disabled).toBe(true);
    expect(app.accessibility("id:phone-machines-hub")?.disabled).toBe(true);
    await expect(app.press("id:phone-machines-hub")).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
  });

  test("a failed account attempt makes the same row open the matching hub fallback", async () => {
    const app = await open();
    await app.press("id:phone-machines-fail");
    expect(probeCount(app, "account:fixture-account:fixture-fail")).toBe(1);
    await app.press("id:phone-machines-fail");
    expect(probeCount(app, "account:fixture-account:fixture-fail")).toBe(1);
    expect(probeCount(app, 'hub:{"kind":"address","url":"https://fallback.example.test","label":"Fallback server"}')).toBe(1);
  });

  test("the empty account opens settings, but unfinished and unavailable lists do not make empty rows", async () => {
    const app = await open();
    const account = "id:phone-machines-account-fixture-account";
    await app.press("id:mode-loading");
    expect(app.shows(account)).toBe(false);
    await app.press("id:mode-empty");
    expect(app.accessibility(account)?.name).toBe("developer@example.test No machines yet");
    await app.press(account);
    await app.keyboard.press("escape");
    expect(app.enabled(account)).toBe(true);
    await app.press("id:mode-unavailable");
    expect(app.shows(account)).toBe(false);
    expect(app.shows("id:phone-machines-sign-in")).toBe(false);
  });

  test("sign-in shows and cancels the device code and displays a failure on a later attempt", async () => {
    const app = await open();
    const signin = "id:phone-machines-sign-in";
    await app.press("id:mode-signed-out");
    await app.press(signin);
    expect(app.texts()).toContain("DEMO-1234");
    expect(probeCount(app, "open:https://example.test/verify?demo=1")).toBe(1);
    await app.press("id:phone-machines-sign-in-code-cancel");
    expect(probeCount(app, "cancel:sign-in")).toBe(1);
    expect(app.texts()).not.toContain("DEMO-1234");
    await app.press("id:mode-sign-in-error");
    await app.press(signin);
    expect(app.texts()).toContain("Could not reach the account service. Check the connection and try again.");
    await app.press("id:mode-sign-in-busy");
    await app.press(signin);
    expect(app.accessibility(signin)?.disabled).toBe(true);
  });
});
