import { expectReactBox, matchesReactHeight } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactText } from "../helpers/react-text";

import { t } from "../../src/lib/i18n";
import { turnChangedFilePillsStates } from "../../src/ui/turn-changed-file-pills.states";
import reactDark from "../../units/turn-changed-file-pills/react.dark.layout.json";
import reactLight from "../../units/turn-changed-file-pills/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const ids = turnChangedFilePillsStates.flatMap((state) => [
  `${state.id}-frame`,
  `${state.id}-overflow`,
  ...state.files.flatMap((_file, index) => [`${state.id}-file-${index}`, `${state.id}-file-${index}-chip`]),
]);

describe("TurnChangedFilePills", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("turn-changed-file-pills", { colorScheme: scheme });
      for (const id of ids) {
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
    const app = await openUnit("turn-changed-file-pills");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expectReactText(texts, node.text);
  });

  test("a pill names its file and opens the turn's diff of it once", async () => {
    const app = await openUnit("turn-changed-file-pills");
    const path = "packages/ui/src/lib/utils.ts";
    const node = app.accessibility("id:pills-latest-file-1");
    expect({ role: node?.role, label: node?.label }).toEqual({ role: "button", label: t("chat.changedFiles.actions.openFileTitle", { path }) });
    expect(app.texts()).toContain("utils.ts");
    await app.press("id:pills-latest-file-1");
    expect(probeCount(app, "pills-latest-open")).toBe(1);
    await app.press("id:pills-earlier-turn-file-0");
    expect(probeCount(app, "pills-earlier-turn-open")).toBe(1);
  });

  test("an earlier turn without an id and a file outside the turn's diff are not buttons", async () => {
    const app = await openUnit("turn-changed-file-pills");
    expect(app.accessibility("id:pills-static-file-0")?.role ?? null).toBeNull();
    expect(app.accessibility("id:pills-outside-diff-file-0")?.role ?? null).toBeNull();
    expect(app.accessibility("id:pills-outside-diff-file-1")?.role).toBe("button");
  });

  test("more than four files fold behind a +N toggle that expands and collapses", async () => {
    const app = await openUnit("turn-changed-file-pills");
    expect(app.count("id:pills-overflow-file-3")).toBe(1);
    expect(app.count("id:pills-overflow-file-4")).toBe(0);
    expect(app.count("id:pills-latest-overflow")).toBe(0);
    const toggle = app.accessibility("id:pills-overflow-overflow");
    expect({ label: toggle?.label, expanded: toggle?.expanded ?? false }).toEqual({
      label: t("chat.changedFiles.actions.otherFiles", { count: 2 }), expanded: false,
    });
    expect(app.texts()).toContain("+2");
    await app.press("id:pills-overflow-overflow");
    await app.waitFor("id:pills-overflow-file-5");
    expect(app.accessibility("id:pills-overflow-overflow")?.label).toBe(t("chat.changedFiles.actions.showFewer"));
    await app.press("id:pills-overflow-overflow");
    expect(app.count("id:pills-overflow-file-5")).toBe(0);
  });

  test("a finger held on the +N toggle shows its hint until it lifts and expands nothing", async () => {
    const app = await openUnit("turn-changed-file-pills", { platform: "ios", clock: {} });
    const hint = `text:${t("chat.changedFiles.actions.otherFiles", { count: 2 })}`;
    const rest = app.count(hint);
    await app.dragAndHold("id:pills-overflow-overflow", { x: 0 }, { hold: 650 });
    expect(app.count(hint)).toBe(rest + 1);
    await app.drop();
    await app.clock?.runFor(300);
    expect(app.count(hint)).toBe(rest);
    expect(app.count("id:pills-overflow-file-5")).toBe(0);
  });

  test("no files draw nothing", async () => {
    const app = await openUnit("turn-changed-file-pills");
    expect(app.count("id:pills-empty-file-0")).toBe(0);
    const frame = reactLight.nodes.find((node: { testID: string | null }) => node.testID === "pills-empty-frame");
    expect(frame?.bounds.height).toBe(0);
    expect(matchesReactHeight(app.layout("id:pills-empty-frame")?.height, frame?.bounds.height)).toBe(true);
  });
});
