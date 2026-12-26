import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectChoiceKeepsFocus } from "../helpers/chip-focus";
import { t } from "../../src/lib/i18n";
import { codeFailure, codeVersion, command, offeredVersion, updateFailure } from "../../src/ui/about-settings.states";
import reactDark from "../../units/about-settings/react.dark.layout.json";
import reactLight from "../../units/about-settings/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactTexts } from "../helpers/react-text";

const open = (state: string) => openUnit("about-settings", {}, { state: `about-settings-${state}` });
const part = (state: string, name: string) => `id:about-settings-${state}-${name}`;

describe("AboutSettings", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`the default fixture uses React's height, fill and text in ${scheme}`, async () => {
      const app = await openUnit("about-settings", { colorScheme: scheme });
      const id = "about-settings-base";
      const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
      expect(expected).toBeDefined();
      if (!expected) return;
      expectReactBox({ id: id, height: app.layout(`id:${id}`)?.height }, { id: id, height: expected.bounds.height });
      expectReactBox({ id, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, { id, fill: expected.background });
      expectReactTexts(app, react.nodes);
    });
  }

  test("Check looks for both OpenChamber and OpenCode updates", async () => {
    const app = await open("base");
    expect(app.accessibility(part("base", "check"))?.role).toBe("button");
    expect(app.accessibility(part("base", "check"))?.name).toBe(t("settings.openchamber.about.actions.checkForUpdates"));
    await app.press(part("base", "check"));
    expect(probeCount(app, "check")).toBe(1);
    expect(probeCount(app, "refresh-code")).toBe(1);
    const checking = await open("checking");
    expect(checking.accessibility(part("checking", "check"))?.disabled).toBe(true);
  });

  test("the GitHub link sends the repository URL", async () => {
    const app = await open("base");
    const github = part("base", "github");
    expect(app.accessibility(github)?.role).toBe("link");
    expect(app.accessibility(github)?.name).toBe("GitHub");
    await app.press(github);
    expect(probeCount(app, "external:https://github.com/openchamber/openchamber")).toBe(1);
  });

  test("service-managed updates copy their exact command and acknowledge it", async () => {
    const app = await open("service-manager");
    const copy = part("service-manager", "copy-command");
    expect(app.texts()).toContain(command);
    expect(app.accessibility(copy)?.name).toBe(t("updateDialog.actions.copyCommand"));
    await app.press(copy);
    expect(probeCount(app, `copy:${command}`)).toBe(1);
    expect(app.accessibility(copy)?.name).toBe(t("updateDialog.actions.copied"));
  });

  test("an old OpenCode version explains which version is required", async () => {
    const app = await open("opencode-too-old");
    expect(app.texts()).toContain(t("updateDialog.openCodeTooOld", { version: offeredVersion, required: "1.20.0", current: codeVersion }));
  });

  test("the initial dialog closes on Escape", async () => {
    const app = await open("dialog");
    expect(app.count("role:dialog")).toBe(1);
    await app.keyboard.press("escape");
    expect(app.count("role:dialog")).toBe(0);
  });

  test("an update fetch error and an OpenCode installation error retain their messages", async () => {
    expect((await open("error")).texts()).toContain(updateFailure);
    expect((await open("code-failed")).texts()).toContain(codeFailure);
    const upgrading = await open("code-upgrading");
    expect(upgrading.accessibility(part("code-upgrading", "update-code"))?.disabled).toBe(true);
    const installed = await open("code-installed");
    await installed.press(part("code-installed", "reload-code"));
    expect(probeCount(installed, "reload-code")).toBe(1);
    expect(probeCount(installed, "check")).toBe(1);
  });

  test("Space and Enter on an update channel keep the focus on it", async () => {
    const app = await open("base");
    const chip = (channel: string) => `${part("base", "channel")}-chip-${channel}`;
    await expectChoiceKeepsFocus(app, { from: chip("stable"), to: chip("canary"), tabsToTarget: 7 });
  });
});
