import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { composerDraftTargetsStates } from "../../src/ui/composer-draft-targets.states";
import reactDark from "../../units/composer-draft-targets/react.dark.layout.json";
import reactLight from "../../units/composer-draft-targets/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const states = [...composerDraftTargetsStates];

describe("ComposerDraftTargets", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("composer-draft-targets", { colorScheme: scheme });
      for (const { id, body } of states) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        expect(expected).toBeDefined();
        expect(app.count(`id:${id}-${body === "mobile" ? "mobile" : "desktop"}`)).toBe(body ? 1 : 0);
        if (body) {
          const expectedBody = react.nodes.find((node: { testID: string | null }) => node.testID === `${id}-${body}`);
          expect(expectedBody).toBeDefined();
          const actual = app.layout(`id:${id}-${body}`);
          expect(actual).not.toBeNull();
          expectReactBox({ id: expectedBody?.testID, height: actual?.height }, { id: expectedBody?.testID, height: expectedBody?.bounds.height });
        }
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("mobile buttons announce their target and send the correct picker to the caller", async () => {
    const app = await openUnit("composer-draft-targets");
    for (const [picker, label] of [["machine", "Build Mac"], ["project", "Compiler"], ["branch", "main"]] as const) {
      const selector = `id:mobile-mobile-${picker}`;
      expect(app.accessibility(selector)?.role).toBe("button");
      expect(app.accessibility(selector)?.label).toContain(label);
      expect(app.enabled(selector)).toBe(true);
      await app.press(selector);
      expect(probeCount(app, `mobile:${picker}`)).toBe(1);
    }
    expect(app.count("id:mobile-project-only-mobile-machine")).toBe(0);
    expect(app.count("id:mobile-project-only-mobile-branch")).toBe(0);
  });

  test("VS Code can show the folder when target selectors are hidden", async () => {
    const app = await openUnit("composer-draft-targets", {}, { state: "folder-present" });
    expect(app.count("id:vscode-folder-only-desktop")).toBe(0);
    expect(app.texts().some((text) => text.includes("Triage"))).toBe(true);
  });

  test("the project's desktop branch picker opens the custom worktree dialog", async () => {
    const app = await openUnit("composer-draft-targets", {}, { state: "desktop" });
    await app.press("id:desktop-desktop >> label:main");
    await app.press(`text:${t("chat.chatInput.worktreeCustom")}`);
    await app.waitFor("text:Create worktree");
    expect(app.shows("text:New worktree")).toBe(true);
  });
});
