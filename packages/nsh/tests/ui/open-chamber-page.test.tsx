import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import reactDark from "../../units/open-chamber-page/react.dark.layout.json";
import reactLight from "../../units/open-chamber-page/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";
import { expectReactTexts } from "../helpers/react-text";

const id = (state: string) => `open-chamber-page-${state}`;
const open = (state: string) => openUnit("open-chamber-page", {}, { state: id(state) });

describe("OpenChamberPage", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`the Git page has the React frame and labels, ${scheme}`, async () => {
      const app = await openUnit("open-chamber-page", { colorScheme: scheme });
      const root = id("git");
      const node = react.nodes.find((item: { testID: string | null }) => item.testID === root);
      expect(node).toBeDefined();
      if (!node) return;
      expectReactBox({ id: root, height: app.layout(`id:${root}`)?.height }, { id: root, height: node.bounds.height });
      expectReactBox({ id: root, fill: app.viewStyle(`id:${root}`)?.backgroundColor ?? null }, { id: root, fill: node.background });
      // The section's title "Git" is there for screen readers alone.
      expectReactTexts(app, react.nodes, ["Git"]);
    });
  }

  test("Git renders changes settings; the GitHub alias has no body", async () => {
    const git = await open("git");
    expect(git.texts()).toContain(t("settings.openchamber.git.changesViewTitle"));
    const github = await open("github");
    expect(github.texts()).not.toContain(t("settings.openchamber.git.changesViewTitle"));
  });

  test("the desktop-only network section appears only on the local desktop", async () => {
    const local = await open("general-desktop-local");
    expect(local.texts()).toContain(t("settings.layout.general.desktopApp.title"));
    expect(local.texts()).toContain(t("settings.layout.general.network.title"));
    const remote = await open("general-desktop-remote");
    expect(remote.texts()).toContain(t("settings.layout.general.desktopApp.title"));
    expect(remote.texts()).not.toContain(t("settings.layout.general.network.title"));
  });

  test("web shows passkeys and the outbound proxy follows settings availability", async () => {
    const web = await open("general");
    expect(web.texts()).toContain(t("settings.openchamber.passkeys.title"));
    expect(web.texts()).not.toContain(t("settings.outboundProxy.title"));
    const proxy = await open("general-proxy");
    expect(proxy.texts()).toContain(t("settings.outboundProxy.title"));
    const phone = await open("general-capacitor");
    expect(phone.texts()).not.toContain(t("settings.openchamber.passkeys.title"));
  });

  test("VS Code's Sessions excludes finished worktrees but keeps retention", async () => {
    const web = await open("sessions");
    expect(web.texts()).toContain(t("settings.openchamber.finishedWorktrees.title"));
    const code = await open("sessions-vscode");
    expect(code.texts()).not.toContain(t("settings.openchamber.finishedWorktrees.title"));
    expect(code.texts()).toContain(t("settings.openchamber.sessionRetention.title"));
  });

  test("VS Code leaves the Voice, Tunnel, and Spaces pages without their settings body", async () => {
    for (const section of ["voice", "tunnel", "spaces"]) {
      const web = await open(section);
      const code = await open(`${section}-vscode`);
      expect(web.texts().length).toBeGreaterThan(code.texts().length);
    }
  });
});
