import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { locale, t } from "../../src/lib/i18n";
import { dateToLocaleTimeString } from "../../src/lib/i18n/intl";
import { INVITE_EXPIRES_AT, invitePanelStates } from "../../src/ui/invite-panel.states";
import reactDark from "../../units/invite-panel/react.dark.layout.json";
import reactLight from "../../units/invite-panel/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const states = [...invitePanelStates];

describe("InvitePanel", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("invite-panel", { colorScheme: scheme });
      for (const { id } of states) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) {
          expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
          continue;
        }
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("invite-panel");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("without an invitation it is one button that opens it once, disabled while busy", async () => {
    const app = await openUnit("invite-panel");
    const button = app.accessibility("id:invite-panel-closed");
    expect({ role: button?.role, label: button?.label ?? button?.name }).toEqual({ role: "button", label: t("settings.account.storage.invite.title") });
    await app.press("id:invite-panel-closed");
    expect(probeCount(app, "invite-panel-closed:open")).toBe(1);
    expect(app.accessibility("id:invite-panel-closed-qr")?.role).toBe("image");
    await app.press("id:invite-panel-closed-cancel");
    expect(probeCount(app, "invite-panel-closed:close")).toBe(1);
    expect(app.accessibility("id:invite-panel-closed")?.role).toBe("button");
    expect(app.accessibility("id:invite-panel-closed-busy")?.disabled).toBe(true);
    await expect(app.press("id:invite-panel-closed-busy")).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, "invite-panel-closed-busy:open")).toBe(0);
  });

  test("an open invitation shows its QR code, the waiting line with the expiry time, and cancel", async () => {
    const app = await openUnit("invite-panel");
    expect(app.accessibility("id:invite-panel-open-qr")).toMatchObject({ role: "image", name: t("settings.account.storage.invite.qrAlt") });
    const time = dateToLocaleTimeString(new Date(INVITE_EXPIRES_AT), locale(), { hour: "2-digit", minute: "2-digit" });
    expect(app.shows("id:invite-panel-open-waiting")).toBe(true);
    const waiting = app.accessibility("id:invite-panel-open-waiting")?.name;
    expect(waiting).toContain(t("settings.account.storage.invite.waiting"));
    expect(waiting).toContain(t("settings.account.storage.code.expires", { time }));
    const cancel = "id:invite-panel-open-cancel";
    expect(app.accessibility(cancel)).toMatchObject({ role: "button", name: t("settings.common.actions.cancel"), disabled: false });
    await app.press(cancel);
    expect(probeCount(app, "invite-panel-open:close")).toBe(1);
    const busyCancel = "id:invite-panel-open-busy-cancel";
    expect(app.accessibility(busyCancel)?.disabled).toBe(true);
    await expect(app.press(busyCancel)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, "invite-panel-open-busy:close")).toBe(0);
  });

  test("an invitation without a QR source still shows the expiry and allows cancellation", async () => {
    const app = await openUnit("invite-panel");
    expect(app.count("id:invite-panel-no-code-qr")).toBe(0);
    expect(app.count("id:invite-panel-no-code-waiting")).toBe(1);
    await app.press("id:invite-panel-no-code-cancel");
    expect(probeCount(app, "invite-panel-no-code:close")).toBe(1);
    expect(app.accessibility("id:invite-panel-no-code")?.name).toBe(t("settings.account.storage.invite.title"));
  });
});
