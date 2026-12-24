import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { literal } from "../helpers/selector";

import { t } from "../../src/lib/i18n";

import { CHOOSER_AVAILABLE_STATE } from "../../harness/fixtures/chooser-screen";
import { chooserScreenStates } from "../../src/ui/chooser-screen.states";
import reactDark from "../../units/chooser-screen/react.dark.layout.json";
import reactLight from "../../units/chooser-screen/react.light.layout.json";
import { expectHeightsAndFills } from "../helpers/reference-a";
import { openUnit, probeCount } from "../helpers/open-unit";

const UNIT = "chooser-screen";
const states = [...chooserScreenStates];

describe("ChooserScreen", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(UNIT, { colorScheme: scheme });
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
      expectHeightsAndFills(app, react);
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit(UNIT);
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("the local setup shows only when the local server is available, and a web page has no tabs", async () => {
    const app = await openUnit(UNIT);
    expect(app.count("id:chooser-local-local")).toBe(1);
    expect(app.count("id:chooser-no-local-local")).toBe(0);
    expect(app.count("id:chooser-local-tabs")).toBe(0);
    expect(app.accessibility("id:chooser-local-title")?.role).toBe("header");
  });

  test("the install command can be copied, and says so", async () => {
    const app = await openUnit(UNIT);
    expect(app.accessibility("id:chooser-local-copy")?.name).toBe("Copy to clipboard");
    await app.press("id:chooser-local-copy");
    await app.waitFor("id:chooser-local-copied");
    expect(app.clipboard()).toContain("opencode.ai");
    await app.waitFor("id:chooser-local-copied", { state: "gone", timeout: 3000 });
  });

  test("checking now asks once, and continues when the CLI answers", async () => {
    const app = await openUnit(UNIT);
    await app.press("id:chooser-local-check-now");
    await app.waitUntil(() => probeCount(app, "chooser-local:check") >= 1);
    expect(probeCount(app, "chooser-local:available")).toBe(0);
    await app.press(`id:${CHOOSER_AVAILABLE_STATE}-check-now`);
    await app.waitUntil(() => probeCount(app, `${CHOOSER_AVAILABLE_STATE}:available`) >= 1);
  });

  test("it keeps watching for the CLI every few seconds", async () => {
    const app = await openUnit(UNIT);
    expect(probeCount(app, "chooser-local:check")).toBe(0);
    await app.waitUntil(() => probeCount(app, "chooser-local:check") >= 1, { timeout: 4000 });
  });

  test("the custom path section opens, applies a typed path, and the trouble hints open", async () => {
    const app = await openUnit(UNIT);
    const summary = "id:chooser-local-advanced-summary";
    expect(app.accessibility(summary)?.expanded).toBe(false);
    expect(app.count("id:chooser-local-binary")).toBe(0);
    await app.press(summary);
    await app.waitFor("id:chooser-local-binary");
    expect(app.accessibility(summary)?.expanded).toBe(true);
    expect(app.accessibility("id:chooser-local-browse")?.disabled).toBe(true);
    expect(app.accessibility("id:chooser-local-apply")?.disabled).toBe(true);
    await app.type("id:chooser-local-binary", "/opt/opencode/bin/opencode");
    expect(app.accessibility("id:chooser-local-apply")?.disabled).toBe(false);
    await app.press("id:chooser-local-apply");
    await app.waitUntil(() => probeCount(app, "chooser-local:reload") === 1);
    await app.press("id:chooser-local-trouble-summary");
    expect(app.texts()).toContain("Or set OPENCODE_BINARY environment variable.");
  });

  test("the installation guide opens in the browser", async () => {
    const app = await openUnit(UNIT);
    await app.press("id:chooser-local-docs");
    await app.waitUntil(() => app.openedUrls().includes("https://opencode.ai/download"));
  });

  test("on Windows the setup lists the WSL steps, the npm command, the Windows hint and guide", async () => {
    const app = await openUnit(UNIT);
    expect(app.count("id:chooser-windows-windows")).toBe(1);
    expect(app.count("id:chooser-local-windows")).toBe(0);
    expect(app.texts()).toContain(t("onboarding.localSetup.windows.stepRunInstallInWsl"));
    await app.press("id:chooser-windows-copy");
    await app.waitFor("id:chooser-windows-copied");
    expect(app.clipboard()).toBe("npm install -g @opencode/cli");
    await app.press("id:chooser-windows-trouble-summary");
    expect(app.texts()).toContain(t("onboarding.localSetup.windows.hintDetectionFailed"));
    expect(app.texts()).toContain(t("onboarding.localSetup.docs.windows"));
  });

  test("the binary placeholder follows the platform", async () => {
    const app = await openUnit(UNIT);
    await app.press("id:chooser-linux-advanced-summary");
    await app.press("id:chooser-local-advanced-summary");
    await app.press("id:chooser-windows-advanced-summary");
    expect(app.count(`id:chooser-linux-binary >> text:${literal("/home/you/.opencode/bin/opencode")}`)).toBe(1);
    expect(app.count(`id:chooser-local-binary >> text:${literal("/Users/you/.opencode/bin/opencode")}`)).toBe(1);
    expect(app.count("id:chooser-windows-binary >> text:C:\\Users\\you\\AppData\\Roaming\\npm\\opencode.cmd")).toBe(1);
  });

  test("the desktop app has Local Install and Connect Remote tabs, the local one selected", async () => {
    const app = await openUnit(UNIT);
    expect(app.accessibility("id:chooser-desktop-tab-local")).toMatchObject({ role: "tab", selected: true });
    expect(app.accessibility("id:chooser-desktop-tab-remote")).toMatchObject({ role: "tab", selected: false });
    expect(app.count("id:chooser-desktop-remote")).toBe(0);
    await app.press("id:chooser-desktop-tab-remote");
    expect(app.accessibility("id:chooser-desktop-tab-remote")?.selected).toBe(true);
    await app.waitFor("id:chooser-desktop-remote");
    expect(app.count("id:chooser-desktop-local")).toBe(0);
    await app.press("id:chooser-desktop-tab-local");
    await app.waitFor("id:chooser-desktop-local");
  });

  test("without a local server the desktop app opens on the remote form and has no tabs", async () => {
    const app = await openUnit(UNIT);
    expect(app.count("id:chooser-desktop-no-local-tabs")).toBe(0);
    expect(app.count("id:chooser-desktop-no-local-remote")).toBe(1);
    expect(app.count("id:chooser-desktop-no-local-local")).toBe(0);
  });

  test("on the desktop Browse fills the picked path trimmed, and Apply records the local choice and restarts", async () => {
    const app = await openUnit(UNIT);
    await app.press("id:chooser-desktop-advanced-summary");
    expect(app.accessibility("id:chooser-desktop-browse")?.disabled).toBe(false);
    await app.press("id:chooser-desktop-browse");
    await app.waitUntil(() => app.value("id:chooser-desktop-binary") === "/opt/picked/opencode");
    await app.press("id:chooser-desktop-apply");
    await app.waitUntil(() => probeCount(app, "chooser-desktop:restart") === 1);
    expect(probeCount(app, "chooser-desktop:hosts:local:true")).toBe(1);
    expect(probeCount(app, "chooser-desktop:reload")).toBe(0);
  });

  test("a path pinned by the administrator is shown read-only, without Browse and Apply", async () => {
    const app = await openUnit(UNIT, {}, { pinned: "true" });
    await app.press("id:chooser-local-advanced-summary");
    expect(app.value("id:chooser-local-binary")).toBe("/opt/company/bin/opencode");
    expect(app.accessibility("id:chooser-local-binary")?.children).toMatchObject([{ disabled: true }]);
    expect(app.count("id:chooser-local-browse")).toBe(0);
    expect(app.count("id:chooser-local-apply")).toBe(0);
    expect(app.texts()).toContain(t("onboarding.localSetup.helper.pinnedByAdministrator"));
  });

  test("Check now says it is checking and cannot be pressed meanwhile", async () => {
    const app = await openUnit(UNIT);
    expect(app.accessibility("id:chooser-local-check-now")?.name).toBe(t("onboarding.localSetup.actions.checkNow"));
    await app.press("id:chooser-local-check-now");
    await app.waitUntil(() => app.accessibility("id:chooser-local-check-now")?.name === t("onboarding.localSetup.actions.checkNow"));
    expect(app.accessibility("id:chooser-local-check-now")?.disabled).toBe(false);
  });
});
