import { expectReactBox, withoutTriggerSheen } from "../helpers/react-box";
import { expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { behaviorPageConciseInstructions, PROMPT } from "../../src/ui/behavior-page.states";
import reactDark from "../../units/behavior-page/react.dark.layout.json";
import reactLight from "../../units/behavior-page/react.light.layout.json";
import { expectReactTexts } from "../helpers/react-text";
import { openUnit, probeCount } from "../helpers/open-unit";

const BASE = "behavior-page-base";
const open = (scenario: string) => openUnit("behavior-page", {}, { only: `behavior-page-${scenario}` });
const prompt = (scenario: string) => `id:behavior-page-${scenario}-prompt-field`;
const style = (scenario: string) => `id:behavior-page-${scenario}-style-field`;
const write = (id: string, content: string, expectedContent: string) => `agents-md:behavior-page-${id}:${JSON.stringify({ content, expectedContent })}`;

for (const [colorScheme, reference] of [["light", reactLight], ["dark", withoutTriggerSheen(reactDark)]] as const) {
  test(`the settings layout height and background match React in ${colorScheme}`, async () => {
    const app = await openUnit("behavior-page", { colorScheme });
    await app.waitUntil(() => app.value(prompt("base")) === PROMPT);
    for (const id of [BASE, `${BASE}-prompt-field`, `${BASE}-style-field`, `${BASE}-preset`]) {
      const node = reference.nodes.find((item: { testID: string | null }) => item.testID === id);
      expect({ id, found: !!node }).toEqual({ id, found: true });
      expectReactBox({ id: id, height: app.layout(`id:${id}`)?.height }, { id: id, height: node?.bounds.height });
      expectReactBox({ id, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, { id, fill: node?.background ?? null });
    }
    const text = t("settings.behavior.page.section.systemPrompt");
    const page = reference.nodes.filter((item: { testID: string | null }) => item.testID === BASE);
    expect(page[0]?.text).toContain(text);
    expect(app.texts()).toContain(text);
    // The settings sidebar names the page: `namedBySidebar` leaves React's own heading out.
    const title = t("settings.behavior.page.title");
    expect(page[0]?.text?.startsWith(title)).toBe(true);
    const untitled = page.map((node) => ({ ...node, text: node.text?.slice(title.length) }));
    expectReactTexts(app, untitled, [], { fields: [`${BASE}-prompt-field`, `${BASE}-style-field`] });
  });
}

test("the prompt favors the file and falls back to legacy settings only when absent", async () => {
  const base = await open("base");
  await base.waitUntil(() => base.value(prompt("base")) === PROMPT);
  expect(base.accessibility(prompt("base"))).toMatchObject({ disabled: false, name: t("settings.behavior.page.section.systemPrompt") });
  expect(base.value(style("base"))).toBe(behaviorPageConciseInstructions);
  await base.type(style("base"), "ignored").catch(() => undefined);
  expect(base.value(style("base"))).toBe(behaviorPageConciseInstructions);
  const legacy = await open("legacy");
  await legacy.waitUntil(() => legacy.value(prompt("legacy")) === "Legacy settings prompt");
  const authoritative = await open("authoritative");
  await authoritative.waitUntil(() => authoritative.value(style("authoritative")) === behaviorPageConciseInstructions);
  expect(authoritative.value(prompt("authoritative"))).toBe("");
});

test("a pending read blocks editing and a successful retry replaces the unavailable state", async () => {
  const loading = await open("loading");
  await loading.type(prompt("loading"), "ignored").catch(() => undefined);
  await loading.type(style("loading"), "ignored").catch(() => undefined);
  expect(loading.value(prompt("loading"))).toBe("");
  expect(loading.value(style("loading"))).toBe(behaviorPageConciseInstructions);
  expect(loading.accessibility("id:behavior-page-loading-preset")?.disabled).toBe(true);
  const retry = await open("retry");
  await retry.waitUntil(() => retry.count("id:behavior-page-retry-retry") === 1);
  expect(retry.texts()).toContain(t("common.unavailable"));
  expect(retry.accessibility("id:behavior-page-retry-retry")?.role).toBe("button");
  await retry.press("id:behavior-page-retry-retry");
  await retry.waitUntil(() => retry.value(prompt("retry")) === PROMPT);
  expect(probeCount(retry, "read:behavior-page-retry:2")).toBe(1);
  expect(retry.count("id:behavior-page-retry-status")).toBe(0);
});

test("enabling the setting and choosing custom saves the actual style values", async () => {
  const app = await open("disabled");
  await app.waitUntil(() => app.value(prompt("disabled")) === PROMPT);
  const enabled = "id:behavior-page-disabled-enabled";
  const preset = "id:behavior-page-disabled-preset";
  const checkbox = `${enabled}-checkbox`;
  expect(app.accessibility(enabled)).toMatchObject({ role: "button", pressed: "false" });
  expect(app.accessibility(checkbox)).toMatchObject({ role: "checkbox", name: t("settings.behavior.page.responseStyle.enableAria"), checked: "false" });
  expect(app.accessibility(preset)?.disabled).toBe(true);
  await app.press(enabled);
  expect(app.accessibility(enabled)?.pressed).toBe("true");
  expect(app.accessibility(checkbox)?.checked).toBe("true");
  await app.press(preset);
  await app.press("id:behavior-page-disabled-preset-item-custom");
  await app.type(style("disabled"), "Custom instructions");
  await app.keyboard.press("tab");
  const settings = { responseStyleEnabled: true, responseStylePreset: "custom", responseStyleCustomInstructions: "Custom instructions" };
  await app.waitUntil(() => probeCount(app, `settings:behavior-page-disabled:${JSON.stringify(settings)}`) === 1);
});

test("a slow save preserves a newer draft, names each replaced file, and rereads disk on focus", async () => {
  const app = await open("slow");
  const field = prompt("slow");
  await app.waitUntil(() => app.value(field) === "initial");
  await app.type(field, " older");
  await app.keyboard.press("tab");
  await app.waitUntil(() => probeCount(app, write("slow", "initial older\n", "initial")) === 1);
  await app.type(field, " newer");
  await app.keyboard.press("tab");
  expect(probeCount(app, write("slow", "initial older newer\n", "initial older\n"))).toBe(0);
  await app.press("id:behavior-finish-write");
  expect(app.value(field)).toBe("initial older newer");
  const first = { responseStyleEnabled: true, responseStylePreset: "concise", responseStyleCustomInstructions: "", globalBehaviorPrompt: "initial older\n" };
  await app.waitUntil(() => probeCount(app, `settings:behavior-page-slow:${JSON.stringify(first)}`) === 1);
  await app.press("id:behavior-finish-settings");
  await app.waitUntil(() => probeCount(app, write("slow", "initial older newer\n", "initial older\n")) === 1);
  await app.press("id:behavior-finish-write");
  const second = { ...first, globalBehaviorPrompt: "initial older newer\n" };
  await app.waitUntil(() => probeCount(app, `settings:behavior-page-slow:${JSON.stringify(second)}`) === 1);
  await app.press("id:behavior-finish-settings");
  expect(app.value(field)).toBe("initial older newer\n");
  await app.press("id:behavior-external-edit");
  await app.waitUntil(() => app.value(field) === "edited elsewhere\n");
});

test("a conflict leaves the local draft and never writes the settings mirror", async () => {
  const app = await open("conflict");
  const field = prompt("conflict");
  await app.waitUntil(() => app.value(field) === "initial");
  await app.type(field, " changed");
  await app.keyboard.press("tab");
  await app.waitUntil(() => probeCount(app, write("conflict", "initial changed\n", "initial")) === 1);
  expect(app.value(field)).toBe("initial changed");
  const leaked = { responseStyleEnabled: true, responseStylePreset: "concise", responseStyleCustomInstructions: "", globalBehaviorPrompt: "initial changed\n" };
  expect(probeCount(app, `settings:behavior-page-conflict:${JSON.stringify(leaked)}`)).toBe(0);
});
