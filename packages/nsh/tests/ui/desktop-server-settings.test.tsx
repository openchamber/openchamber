import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { currentIntlLocale, t } from "../../src/lib/i18n";
import { DateTimeFormat } from "../../src/lib/i18n/intl";
import { DESKTOP_SERVER_STARTED_AT, desktopServerSettingsStates } from "../../src/ui/desktop-server-settings.states";
import reactDark from "../../units/desktop-server-settings/react.dark.layout.json";
import reactLight from "../../units/desktop-server-settings/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const states = [...desktopServerSettingsStates];
const RUNNING = "desktop-server-settings-running";

describe("DesktopServerSection", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("desktop-server-settings", { colorScheme: scheme });
      for (const { id } of states) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        expect(expected).toBeDefined();
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected?.bounds.height, fill: expected?.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("desktop-server-settings");
    const texts = app.texts();
    expect(reactLight.nodes.some((node: { text?: string | null }) => Boolean(node.text))).toBe(true);
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("the status line says what the server does, with a dot only for a known state", async () => {
    const app = await openUnit("desktop-server-settings");
    const time = new DateTimeFormat(currentIntlLocale(), { hour: "2-digit", minute: "2-digit" }).format(DESKTOP_SERVER_STARTED_AT);
    expect(app.texts()).toContain(t("settings.desktopServer.status.running", { time }));
    expect(app.texts()).toContain(t("settings.desktopServer.status.unavailable"));
    expect(app.texts()).toContain(t("settings.desktopServer.status.notResponding"));
    expect(app.shows(`id:${RUNNING}-dot`)).toBe(true);
    expect(app.count("id:desktop-server-settings-unavailable-dot")).toBe(0);
    expect(app.count("id:desktop-server-settings-loading-dot")).toBe(0);
    expect(app.viewStyle(`id:${RUNNING}-dot`)?.backgroundColor).not.toBe(app.viewStyle("id:desktop-server-settings-not-responding-dot")?.backgroundColor);
  });

  test("keep working is hidden where unsupported and explains why it is blocked", async () => {
    const app = await openUnit("desktop-server-settings");
    expect(app.count("id:desktop-server-settings-unsupported-keep-working")).toBe(0);
    expect(app.texts()).toContain(t("settings.openchamber.desktopNetwork.field.keepWorkingAppImage"));
    expect(app.texts()).toContain(t("settings.openchamber.desktopNetwork.field.keepWorkingPolicy"));
    expect(app.shows("id:desktop-server-settings-running-launch-at-login")).toBe(true);
  });

  test("restart is enabled only while running", async () => {
    const app = await openUnit("desktop-server-settings");
    expect(app.accessibility(`id:${RUNNING}-restart`)).toMatchObject({ role: "button", name: t("settings.desktopServer.actions.restartServer"), disabled: false });
    expect(app.accessibility(`id:${RUNNING}-quit`)).toMatchObject({ role: "button", name: t("settings.openchamber.desktopNetwork.actions.quitAndStopServer"), disabled: false });
    expect(app.accessibility("id:desktop-server-settings-not-responding-restart")?.disabled).toBe(true);
    expect(app.accessibility("id:desktop-server-settings-unavailable-restart")?.disabled).toBe(true);
  });

  test("a restart in flight disables restart and keep working, then refreshes once", async () => {
    const app = await openUnit("desktop-server-settings", {}, { case: "desktop-server-settings-restarting" });
    const restart = `id:${RUNNING}-restart`;
    await app.press(restart);
    expect(app.texts().some((text) => text.startsWith(t("settings.desktopServer.status.restarting")))).toBe(true);
    expect(app.accessibility(restart)?.disabled).toBe(true);
    expect(app.accessibility(`id:${RUNNING}-keep-working`)?.disabled).toBe(true);
    expect(probeCount(app, `${RUNNING}:restart`)).toBe(1);
    expect(probeCount(app, `${RUNNING}:refresh`)).toBe(0);
    await app.press(`id:${RUNNING}-resolve`);
    await app.waitUntil(() => app.enabled(restart));
    expect(probeCount(app, `${RUNNING}:refresh`)).toBe(1);
  });

  test("a failed status refresh still unlocks the actions", async () => {
    const app = await openUnit("desktop-server-settings", {}, { actions: "refresh-fails" });
    const restart = `id:${RUNNING}-restart`;
    await app.press(restart);
    await app.waitFor(`id:${RUNNING}-error`);
    expect(app.enabled(restart)).toBe(true);
    expect(probeCount(app, `${RUNNING}:refresh`)).toBe(1);
  });

  test("a restart runs once, refreshes and shows no error when it worked", async () => {
    const app = await openUnit("desktop-server-settings", {}, { actions: "ok" });
    await app.press(`id:${RUNNING}-restart`);
    await app.waitUntil(() => probeCount(app, `${RUNNING}:refresh`) === 1);
    expect(probeCount(app, `${RUNNING}:restart`)).toBe(1);
    expect(app.count(`id:${RUNNING}-error`)).toBe(0);
  });

  test("a failed restart says so; outside the desktop app the restart cannot work", async () => {
    const failing = await openUnit("desktop-server-settings", {}, { actions: "fail" });
    await failing.press(`id:${RUNNING}-restart`);
    await failing.waitUntil(() => failing.shows(`id:${RUNNING}-error`));
    expect(failing.texts()).toContain(t("settings.openchamber.desktopNetwork.error.restartServerFailed"));
    const plain = await openUnit("desktop-server-settings");
    await plain.press(`id:${RUNNING}-restart`);
    await plain.waitUntil(() => plain.shows(`id:${RUNNING}-error`));
  });

  test("keep working saves the new value once and reports a failure", async () => {
    const app = await openUnit("desktop-server-settings", {}, { actions: "fail" });
    await app.press(`id:${RUNNING}-keep-working`);
    await app.waitUntil(() => app.shows(`id:${RUNNING}-error`));
    expect(probeCount(app, `${RUNNING}:keep:true`)).toBe(1);
    expect(app.texts()).toContain(t("settings.openchamber.desktopNetwork.error.keepWorkingSaveFailed"));
  });

  test("quit and stop runs once", async () => {
    const app = await openUnit("desktop-server-settings");
    await app.press(`id:${RUNNING}-quit`);
    expect(probeCount(app, `${RUNNING}:quit`)).toBe(1);
  });
});
