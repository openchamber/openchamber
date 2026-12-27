import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactText } from "../helpers/react-text";

import { definitions } from "../../harness/fixtures/magic-prompts-page.definitions";
import { GLOBAL_INSTRUCTIONS, GLOBAL_VISIBLE, INSTRUCTIONS, MAGIC_UNIT, PROJECT, PROJECT_VISIBLE, VISIBLE, WORKTREE } from "../../src/ui/magic-prompts-page.states";
import reactDark from "../../units/magic-prompts-page/react.dark.layout.json";
import reactLight from "../../units/magic-prompts-page/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const id = (part: string) => `id:${MAGIC_UNIT}-${part}`;
const field = (prompt: string) => id(`${prompt}-field`);
const save = (prompt: string) => id(`${prompt}-save`);
const reset = (prompt: string) => id(`${prompt}-reset`);
const scope = (name: string) => id(`scope-${name}`);
const builtin = definitions.find((definition) => definition.id === VISIBLE)?.template ?? "";

type App = Awaited<ReturnType<typeof openUnit>>;
const readVisible = (app: App, value: string) => app.waitUntil(() => app.value(field(VISIBLE)) === value);

async function open(suffix?: string) {
  return openUnit(suffix ? `${MAGIC_UNIT}-${suffix}` : MAGIC_UNIT, { platform: "linux" });
}

async function replaceText(app: App, selector: string, text: string) {
  await app.clear(selector);
  await app.type(selector, text);
}

describe("MagicPromptsPage", () => {
  test("the editor at rest has the fill of every other text field in the dark theme", async () => {
    const app = await openUnit(MAGIC_UNIT, { colorScheme: "dark" });
    await readVisible(app, builtin);
    expect(app.viewStyle(id(VISIBLE))?.backgroundColor).toBe("#171413ff");
  });

  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`the scope and visible editor match React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(MAGIC_UNIT, { colorScheme: scheme });
      await readVisible(app, builtin);
      for (const suffix of ["scope-global", `${VISIBLE}-field`, "reset-all"]) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === `${MAGIC_UNIT}-${suffix}`);
        expect(expected).toBeDefined();
        expectReactBox({ id: expected?.testID, height: app.layout(id(suffix))?.height, fill: app.viewStyle(id(suffix))?.backgroundColor ?? null }, { id: expected?.testID, height: expected?.bounds.height, fill: expected?.background });
      }
      const texts = react.nodes.filter((node: { text: string | null }) => node.text);
      expect(texts.length).toBeGreaterThan(0);
      for (const node of texts) {
        if (node.testID === MAGIC_UNIT) continue;
        if (node.testID?.endsWith("-field")) expect(app.value(`id:${node.testID}`)).toBe(node.text);
        else expectReactText(app.texts(), node.text);
      }
    });
  }

  test("under a finger the editors open two lines tall like React's, and keep 220 px with a mouse", async () => {
    const touch = await openUnit(MAGIC_UNIT, { platform: "ios", width: 390, height: 844 });
    await readVisible(touch, builtin);
    for (const prompt of [VISIBLE, INSTRUCTIONS]) expect(touch.layout(id(prompt))?.height).toBe(86);
    const mouse = await open();
    await readVisible(mouse, builtin);
    for (const prompt of [VISIBLE, INSTRUCTIONS]) expect(mouse.layout(id(prompt))?.height).toBe(250);
  });

  test("opens in Global and reads the Settings project, including its separately registered worktree", async () => {
    const app = await open("stale-read");
    await readVisible(app, GLOBAL_VISIBLE);
    expect(app.accessibility(scope("global"))).toMatchObject({ role: "button", label: "Global", pressed: "true" });
    await app.press(scope("project"));
    await app.waitUntil(() => app.texts().includes("Inherited from global override"));
    expect(probeCount(app, `read:project:${PROJECT.id}`)).toBe(1);
    expect(probeCount(app, "read:project:chat")).toBe(0);
    await app.press("id:magic-change-target");
    await app.waitUntil(() => probeCount(app, `read:project:${WORKTREE.id}`) === 1);
    expect(app.value(field(VISIBLE))).toBe(GLOBAL_VISIBLE);
  });

  test("scope reset, save, and reset all affect only the selected layer", async () => {
    const app = await open("project-overrides");
    await readVisible(app, GLOBAL_VISIBLE);
    await app.press(scope("project"));
    await readVisible(app, PROJECT_VISIBLE);
    await app.press(reset(VISIBLE));
    await readVisible(app, GLOBAL_VISIBLE);
    expect(probeCount(app, `write:project:${PROJECT.id}:${VISIBLE}:reset`)).toBe(1);
    await replaceText(app, field(INSTRUCTIONS), "Scoped instruction");
    await app.press(save(INSTRUCTIONS));
    expect(probeCount(app, `write:project:${PROJECT.id}:${INSTRUCTIONS}:Scoped instruction`)).toBe(1);
    await app.waitUntil(() => app.accessibility(id("reset-all"))?.disabled === false);
    await app.press(id("reset-all"));
    await app.waitUntil(() => app.value(field(INSTRUCTIONS)) === GLOBAL_INSTRUCTIONS);
    expect(probeCount(app, `write:project:${PROJECT.id}:all:reset`)).toBe(1);
    await app.press(scope("global"));
    await readVisible(app, GLOBAL_VISIBLE);
    await app.press(id("reset-all"));
    await readVisible(app, builtin);
    expect(probeCount(app, "write:global:all:reset")).toBe(1);
  });

  test("built-in text saved in Project stays an override, and in Global removes it", async () => {
    const app = await open("global-overrides");
    await readVisible(app, GLOBAL_VISIBLE);
    await app.press(scope("project"));
    await app.waitUntil(() => app.texts().includes("Inherited from global override"));
    await replaceText(app, field(VISIBLE), builtin);
    await app.press(save(VISIBLE));
    await app.waitUntil(() => app.texts().includes("Using project override"));
    expect(probeCount(app, `write:project:${PROJECT.id}:${VISIBLE}:${builtin}`)).toBe(1);
    await app.press(scope("global"));
    await readVisible(app, GLOBAL_VISIBLE);
    await replaceText(app, field(VISIBLE), builtin);
    await app.press(save(VISIBLE));
    await app.waitUntil(() => app.texts().includes("Using built-in default"));
    expect(probeCount(app, `write:global:${VISIBLE}:reset`)).toBe(1);
  });

  test("the prompt field keeps every key while it is typed in", async () => {
    const app = await open();
    await readVisible(app, builtin);
    await app.clear(field(VISIBLE));
    await app.type(field(VISIBLE), "a");
    for (const key of ["b", "c"]) await app.keyboard.press(key);
    expect(app.value(field(VISIBLE))).toBe("abc");
    await app.press(save(VISIBLE));
    await app.waitUntil(() => probeCount(app, `write:global:${VISIBLE}:abc`) === 1);
  });

  test("an unreadable project scope has Retry, no editor, and does not block Global", async () => {
    const app = await open("project-invalid");
    await readVisible(app, builtin);
    await app.press(scope("project"));
    await app.waitUntil(() => app.count(id("error")) === 1);
    expect(app.accessibility(id("error"))?.role).toBe("alert");
    expect(app.texts()).toContain("The project file cannot be read: Unexpected token. Fix the file, then retry.");
    expect(app.count(field(VISIBLE))).toBe(0);
    await app.press(id("retry"));
    await readVisible(app, builtin);
    expect(probeCount(app, `read:project:${PROJECT.id}`)).toBe(2);
    expect(app.count(id("error"))).toBe(0);
    await app.press(scope("global"));
    await readVisible(app, builtin);
  });

  test("a read started before a successful save cannot replace the saved text", async () => {
    const app = await open("stale-read");
    await readVisible(app, GLOBAL_VISIBLE);
    await app.press(scope("project"));
    await app.waitUntil(() => app.texts().includes("Inherited from global override"));
    await app.press(scope("global"));
    await app.waitUntil(() => app.accessibility("id:magic-release-read")?.disabled === false);
    await replaceText(app, field(VISIBLE), "A newer save");
    await app.press(save(VISIBLE));
    await app.waitUntil(() => app.accessibility(save(VISIBLE))?.disabled === true && !app.texts().includes("Unsaved changes"));
    await app.press("id:magic-release-read");
    expect(app.value(field(VISIBLE))).toBe("A newer save");
    expect(probeCount(app, `write:global:${VISIBLE}:A newer save`)).toBe(1);
  });

  test("an in-flight write disables other writes in its scope and keeps text typed after it started", async () => {
    const app = await open("saving");
    await readVisible(app, builtin);
    await replaceText(app, field(VISIBLE), "First draft");
    await app.press(save(VISIBLE));
    await app.waitUntil(() => app.accessibility("id:magic-release-write")?.disabled === false);
    await replaceText(app, field(INSTRUCTIONS), "An unsaved instruction");
    expect(app.accessibility(save(INSTRUCTIONS))?.disabled).toBe(true);
    await replaceText(app, field(VISIBLE), "First draft with more text");
    await app.press("id:magic-release-write");
    await app.waitUntil(() => app.accessibility(save(VISIBLE))?.disabled === false);
    expect(probeCount(app, `write:global:${VISIBLE}:First draft`)).toBe(1);
    expect(probeCount(app, `write:global:${INSTRUCTIONS}:An unsaved instruction`)).toBe(0);
    expect(app.value(field(VISIBLE))).toBe("First draft with more text");
  });

  test("a missing project disables that scope and a blank visible prompt disables Save", async () => {
    const app = await open("no-project");
    await readVisible(app, builtin);
    expect(app.accessibility(scope("project"))).toMatchObject({ role: "button", label: "Project", disabled: true });
    await replaceText(app, field(VISIBLE), " ");
    expect(app.accessibility(save(VISIBLE))).toMatchObject({ role: "button", label: "Save", disabled: true });
    expect(app.texts()).toContain("Visible prompt cannot be empty.");
  });

  test("loading and failed reads never display editable built-in text", async () => {
    const loading = await open("loading");
    expect(loading.count(id("loading"))).toBe(1);
    expect(loading.count(field(VISIBLE))).toBe(0);
    const stopped = await open("load-error");
    await stopped.waitUntil(() => stopped.count(id("error")) === 1);
    expect(stopped.count(field(VISIBLE))).toBe(0);
  });

  test("a failed save reports the reason and preserves the draft", async () => {
    const app = await open("write-error");
    await readVisible(app, builtin);
    await replaceText(app, field(VISIBLE), "Keep this draft");
    await app.press(save(VISIBLE));
    await app.waitUntil(() => app.texts().includes("Write denied by fixture"));
    expect(app.value(field(VISIBLE))).toBe("Keep this draft");
    expect(probeCount(app, `write:global:${VISIBLE}:Keep this draft`)).toBe(1);
  });
});
