import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { desktopHostSwitcherStates } from "../../src/ui/desktop-host-switcher.states";
import reactDark from "../../units/desktop-host-switcher/react.dark.layout.json";
import reactLight from "../../units/desktop-host-switcher/react.light.layout.json";
import { t } from "../../src/lib/i18n";
import { openUnit, probeCount } from "../helpers/open-unit";

const id = "desktop-host-switcher-embedded";
const hostIds = ["local", "studio", "laptop", "lab", "build-box", "staging", "legacy", "proxy", "gpu", "ci"];
const parts = ["", "-refresh", "-add", ...hostIds.flatMap((host) => [`-host-${host}`, `-status-${host}`]), "-connect-build-box", "-connect-ci"];

describe("DesktopHostSwitcherDialog", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every part is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      for (const { id: state } of desktopHostSwitcherStates) {
        // The height follows the window, and React was read in one of 800 px.
        const app = await openUnit("desktop-host-switcher", { colorScheme: scheme, height: 800 }, { state });
        for (const part of parts) {
          const testID = `${state}${part}`;
          const expected = react.nodes.find((node: { testID: string | null }) => node.testID === testID);
          if (!expected) continue;
          expectReactBox({ testID, height: app.layout(`id:${testID}`)?.height, fill: app.viewStyle(`id:${testID}`)?.backgroundColor ?? null }, {
            testID, height: expected.bounds.height, fill: expected.background,
          });
        }
      }
    });
  }

  test("shows each instance's status", async () => {
    const app = await openUnit("desktop-host-switcher");
    const texts = app.texts();
    expect(texts).toContain("Studio Mac");
    expect(app.texts().join("\n")).toContain("build-box");
    expect(app.count(`id:${id}-connect-build-box`)).toBe(1);
    expect(app.count(`id:${id}-connect-studio`)).toBe(0);
  });

  test("each machine's status line reads as React's: latency when connected, the SSH phase for SSH machines", async () => {
    const app = await openUnit("desktop-host-switcher");
    const texts = app.texts();
    expect(texts).toContain(t("desktopHostSwitcher.status.connected") + t("desktopHostSwitcher.status.ping", { ms: 12 }));
    expect(texts).toContain(t("desktopHostSwitcher.status.unreachable"));
    expect(texts).toContain(t("desktopHostSwitcher.status.authRequired"));
    expect(texts).toContain(t("desktopHostSwitcher.status.updateRecommended"));
    expect(texts).toContain(t("desktopHostSwitcher.status.incompatible"));
    expect(texts).toContain(t("desktopHostSwitcher.status.wrongService"));
    expect(texts).toContain(t("desktopHostSwitcher.sshPhase.idle"));
    expect(texts).toContain(t("desktopHostSwitcher.sshPhase.ready"));
    expect(texts).toContain(t("desktopHostSwitcher.sshPhase.error"));
  });

  test("Connect shows for idle and failed SSH machines only, and shows a spinner while it connects", async () => {
    const app = await openUnit("desktop-host-switcher");
    expect(app.count(`id:${id}-connect-build-box`)).toBe(1);
    expect(app.count(`id:${id}-connect-ci`)).toBe(1);
    expect(app.count(`id:${id}-connect-gpu`)).toBe(0);
    await app.press(`id:${id}-connect-ci`);
    expect(probeCount(app, `${id}:connect:ci`)).toBe(1);
    expect(app.enabled(`id:${id}-connect-ci`)).toBe(false);
    expect(app.enabled(`id:${id}-switch-ci`)).toBe(false);
    expect(app.enabled(`id:${id}-window-ci`)).toBe(false);
    expect(app.enabled(`id:${id}-connect-build-box`)).toBe(true);
  });

  test("a blocked machine (unreachable, incompatible, wrong service) cannot open a window or become the default; others can", async () => {
    const app = await openUnit("desktop-host-switcher");
    for (const host of ["laptop", "legacy", "proxy"]) {
      expect({ host, window: app.enabled(`id:${id}-window-${host}`), def: app.enabled(`id:${id}-default-${host}`) }).toEqual({ host, window: false, def: false });
    }
    for (const host of ["studio", "lab", "staging", "build-box"]) {
      expect({ host, window: app.enabled(`id:${id}-window-${host}`), def: app.enabled(`id:${id}-default-${host}`) }).toEqual({ host, window: true, def: true });
    }
  });

  test("a failed switch check keeps its dialog open, with Retry and Switch to Local", async () => {
    const app = await openUnit("desktop-host-switcher");
    await app.press(`id:${id}-switch-laptop`);
    await app.waitFor(`id:${id}-retry`);
    expect(app.texts()).toContain(t("desktopHostSwitcher.toast.instanceUnreachable", { host: "Old laptop" }));
    expect(app.texts()).toContain(t("desktopHostSwitcher.ssh.connectingTo", { host: "Old laptop" }));
    await app.press(`id:${id}-retry`);
    expect(probeCount(app, `${id}:retry:laptop`)).toBe(1);
    expect(probeCount(app, `${id}:switch:laptop`)).toBe(2);
    expect(app.count(`id:${id}-retry`)).toBe(1);
    await app.press(`id:${id}-switch-to-local`);
    expect(probeCount(app, `${id}:switchToLocal`)).toBe(1);
    await app.waitUntil(() => app.count(`id:${id}-retry`) === 0);
  });

  test("Escape closes the failed switch dialog without switching", async () => {
    const app = await openUnit("desktop-host-switcher");
    await app.press(`id:${id}-switch-laptop`);
    await app.waitFor(`id:${id}-retry`);
    await app.keyboard.press("escape");
    await app.waitUntil(() => app.count(`id:${id}-retry`) === 0);
    expect(probeCount(app, `${id}:closeSwitch`)).toBe(1);
    expect(probeCount(app, `${id}:switchToLocal`)).toBe(0);
  });

  test("a press on an instance switches to it once", async () => {
    const app = await openUnit("desktop-host-switcher");
    await app.press(`id:${id}-switch-studio`);
    expect(probeCount(app, `${id}:switch:studio`)).toBe(1);
  });

  test("an unreachable instance cannot open a window or become the default", async () => {
    const app = await openUnit("desktop-host-switcher");
    expect(app.enabled(`id:${id}-window-laptop`)).toBe(false);
    expect(app.enabled(`id:${id}-default-laptop`)).toBe(false);
    await app.press(`id:${id}-window-studio`);
    await app.press(`id:${id}-default-studio`);
    expect(probeCount(app, `${id}:window:studio`)).toBe(1);
    expect(probeCount(app, `${id}:default:studio`)).toBe(1);
  });

  test("an idle SSH instance offers Connect", async () => {
    const app = await openUnit("desktop-host-switcher");
    await app.press(`id:${id}-connect-build-box`);
    expect(probeCount(app, `${id}:connect:build-box`)).toBe(1);
  });

  test("refresh and add machine act once", async () => {
    const app = await openUnit("desktop-host-switcher");
    await app.press(`id:${id}-refresh`);
    await app.press(`id:${id}-add`);
    expect(probeCount(app, `${id}:refresh`)).toBe(1);
    expect(probeCount(app, `${id}:add`)).toBe(1);
  });

  test("controls are named", async () => {
    const app = await openUnit("desktop-host-switcher");
    const local = app.accessibility(`id:${id}-default-local`);
    expect({ role: local?.role, label: local?.label }).toEqual({ role: "button", label: "Default machine" });
    expect(app.accessibility(`id:${id}-switch-studio`)?.label).toBe("Switch to Studio Mac");
    const studio = app.accessibility(`id:${id}-default-studio`);
    expect({ role: studio?.role, label: studio?.label }).toEqual({ role: "button", label: t("desktopHostSwitcher.actions.setAsDefaultAria") });
    const window = app.accessibility(`id:${id}-window-studio`);
    expect({ role: window?.role, label: window?.label }).toEqual({ role: "button", label: t("desktopHostSwitcher.actions.openInNewWindowAria") });
    const refresh = app.accessibility(`id:${id}-refresh`);
    expect({ role: refresh?.role, label: refresh?.label }).toEqual({ role: "button", label: t("desktopHostSwitcher.actions.refreshInstancesAria") });
    expect(app.accessibility(`id:${id}-switch-local`)?.label).toBe(t("desktopHostSwitcher.actions.switchToAria", { instance: t("desktopHostSwitcher.instance.local") }));
  });
});
