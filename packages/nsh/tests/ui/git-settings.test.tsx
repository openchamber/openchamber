import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { gitSettingsFrames, gitSettingsStates } from "../../src/ui/git-settings.states";
import interactions from "../../units/git-settings/interactions.json";
import reactDark from "../../units/git-settings/react.dark.layout.json";
import reactLight from "../../units/git-settings/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactBox, matchesReactColor } from "../helpers/react-box";
import { referenceState } from "../helpers/react-reference";
import type { ReferenceDump } from "../helpers/react-reference";

type SettingsReference = { nodes: (ReferenceDump["nodes"][number] & { text: string | null })[] };

const references: readonly (readonly ["light" | "dark", SettingsReference])[] = [
  ["light", reactLight],
  ["dark", reactDark],
];

const controls = [
  ["flat", "radio", "Flat list", "Git changes view mode: Flat list"],
  ["tree", "radio", "Tree view", "Git changes view mode: Tree view"],
  ["gitmoji", "checkbox", "Enable Gitmoji picker", "Enable Gitmoji picker"],
  ["gitignored", "checkbox", "Display gitignored files", "Display gitignored files"],
] as const;

const tabOrder = controls.flatMap(([part]) => [`git-settings-base-${part}`, `git-settings-base-${part}-control`]);
const nativeKeys = new Map([["Tab", "tab"], ["Enter", "return"], ["Space", "space"], ["ArrowDown", "down"]]);

function expectPreferences(app: App, id: string, mode: "flat" | "tree", gitmoji: boolean, gitignored: boolean) {
  const expected = { flat: mode === "flat", tree: mode === "tree", gitmoji, gitignored };
  for (const [part] of controls) {
    expect(app.accessibility(`id:${id}-${part}-control`)?.checked).toBe(String(expected[part]));
    expect(app.accessibility(`id:${id}-${part}`)?.pressed).toBe(String(expected[part]));
  }
}

describe("GitSettings", () => {
  for (const [scheme, reference] of references) {
    test(`the default, narrow and RTL frames have React's height, fill and text in ${scheme}`, async () => {
      const app = await openUnit("git-settings", { colorScheme: scheme });
      for (const { id } of gitSettingsFrames) {
        await app.waitFor(`id:${id}-gitignored-control`);
        const ids = [`${id}-frame`, id, `${id}-changes-view`, `${id}-modes`, ...controls.flatMap(([part]) => [`${id}-${part}`, `${id}-${part}-control`])];
        for (const testID of ids) {
          const node = reference.nodes.find((candidate) => candidate.testID === testID);
          if (!node) throw new Error(`React reference is missing ${testID}`);
          const selector = `id:${testID}`;
          expect(app.count(selector)).toBe(1);
          expectReactBox({ id: testID, height: app.layout(selector)?.height, fill: app.viewStyle(selector)?.backgroundColor ?? null }, {
            id: testID, height: node.bounds.height, fill: node.background,
          });
        }
      }

      const expectedTexts = reference.nodes.flatMap((node) => node.text ? [node.text] : []);
      expect(expectedTexts).toContain("Git preferences");
      for (const text of expectedTexts) expect(app.texts()).toContain(text);
    });
  }

  test("exposes the radio group, individually named rows and controls", async () => {
    const app = await openUnit("git-settings");
    const id = "git-settings-base";
    await app.waitFor(`id:${id}-modes`);
    expect(app.accessibility(`id:${id}-modes`)).toMatchObject({ role: "radiogroup", name: "Git changes view mode" });
    for (const [part, role, label, name] of controls) {
      expect(app.accessibility(`id:${id}-${part}`)).toMatchObject({ role: "button", name: label, disabled: false });
      expect(app.accessibility(`id:${id}-${part}-control`)).toMatchObject({ role, name, disabled: false });
    }
    expectPreferences(app, id, "flat", false, false);
  });

  for (const state of gitSettingsStates.filter(({ id }) => !gitSettingsFrames.some((frame) => frame.id === id))) {
    test(`initial preferences in ${state.id}`, async () => {
      const app = await openUnit(state.id);
      await app.waitUntil(() => probeCount(app, "read") === 1);
      if (state.load === "pending") {
        expect(app.count("id:fixture")).toBe(1);
        expect(app.shows(`id:${state.id}-frame`)).toBe(false);
        expect(app.count(`id:${state.id}`)).toBe(0);
        await expect(app.press(`id:${state.id}-gitmoji-control`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_NOT_FOUND" });
        expect(probeCount(app, "gitmoji:true")).toBe(0);
        return;
      }
      await app.waitFor(`id:${state.id}-gitignored-control`);
      expect(app.count(`id:${state.id}-frame`)).toBe(1);
      const loaded = state.load === "failed" ? {} : state.load;
      expectPreferences(
        app,
        state.id,
        loaded.gitChangesViewMode ?? state.initial.gitChangesViewMode ?? "flat",
        loaded.gitmojiEnabled ?? state.initial.gitmojiEnabled ?? false,
        state.initial.filesViewShowGitignored ?? false,
      );
      if (state.locale === "fr") expect(app.texts()).toContain("Afficher les fichiers ignorés par Git");
    });
  }

  const results = new Map<string, readonly [string, string, boolean]>([
    ["press-tree-row", ["tree", "mode:tree", true]],
    ["press-tree-radio", ["tree", "mode:tree", true]],
    ["press-flat-radio", ["flat", "mode:flat", true]],
    ["press-gitmoji-row", ["gitmoji", "gitmoji:true", true]],
    ["press-gitmoji-checkbox", ["gitmoji", "gitmoji:true", true]],
    ["press-gitignored-row", ["gitignored", "gitignored:true", true]],
    ["press-gitignored-checkbox", ["gitignored", "gitignored:false", false]],
    ["key-tree-row", ["tree", "mode:tree", true]],
    ["key-tree-radio", ["tree", "mode:tree", true]],
    ["key-gitmoji-row", ["gitmoji", "gitmoji:true", true]],
    ["key-gitmoji-checkbox", ["gitmoji", "gitmoji:true", true]],
    ["key-gitignored-row", ["gitignored", "gitignored:true", true]],
    ["key-gitignored-checkbox", ["gitignored", "gitignored:true", true]],
    ["press-when-save-fails", ["gitmoji", "gitmoji:true", true]],
  ]);
  const writes = new Map([
    ["mode:tree", { gitChangesViewMode: "tree" }],
    ["mode:flat", { gitChangesViewMode: "flat" }],
    ["gitmoji:true", { gitmojiEnabled: true }],
    ["gitignored:true", { filesViewShowGitignored: true }],
    ["gitignored:false", { filesViewShowGitignored: false }],
  ]);

  for (const { id, from, steps } of interactions) {
    for (const [scheme, reference] of references) {
      test(`${id} in ${scheme}`, async () => {
        const app = await openUnit(gitSettingsFrames.some((frame) => frame.id === from) ? "git-settings" : from, { colorScheme: scheme });
        for (const step of steps) {
          if (step.waitFor) await app.waitFor(`id:${step.waitFor}`);
          if ("press" in step && step.press) await app.press(`id:${step.press}`);
          if ("hover" in step && step.hover) {
            const control = step.hover;
            await app.hover(`id:${control}`);
            const fill = referenceState(reference, control, "hover");
            expect(fill).not.toBeNull();
            await app.waitUntil(() => matchesReactColor(app.viewStyle(`id:${control}`)?.backgroundColor, fill));
          }
          if ("focus" in step && step.focus) {
            const index = tabOrder.indexOf(step.focus);
            expect(index).toBeGreaterThanOrEqual(0);
            for (let tab = 0; tab <= index; tab += 1) await app.keyboard.press("tab");
          }
          if ("key" in step && step.key) await app.keyboard.press(nativeKeys.get(step.key) ?? step.key);
        }

        const result = results.get(id.slice("git-settings-".length));
        if (!result) {
          expectPreferences(app, from, "flat", false, false);
          expect(probeCount(app, "mode:flat")).toBe(0);
          expect(probeCount(app, "mode:tree")).toBe(0);
          return;
        }
        const [part, event, checked] = result;
        const write = `write:${JSON.stringify({ homeDirectory: "/", ...writes.get(event) })}`;
        const saveState = from === "git-settings-save-failed" ? "save:error" : "save:idle";
        await app.waitUntil(() => probeCount(app, saveState) === 1);
        expect(probeCount(app, write)).toBe(1);
        expect(probeCount(app, event)).toBe(1);
        expect(app.accessibility(`id:${from}-${part}-control`)?.checked).toBe(String(checked));
        if (part === "flat" || part === "tree") {
          const other = part === "flat" ? "tree" : "flat";
          expect(app.accessibility(`id:${from}-${other}-control`)?.checked).toBe("false");
        }
        if (part === "gitmoji") expect(probeCount(app, "gitmoji:false")).toBe(0);
      });
    }
  }
});
