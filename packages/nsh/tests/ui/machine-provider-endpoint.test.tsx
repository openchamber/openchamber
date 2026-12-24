import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { showLocale, t } from "../../src/lib/i18n";
import { fixtureKey, fixtureLocale, fixtureUrl, machineProviderEndpointStates } from "../../src/ui/machine-provider-endpoint.states";
import interactions from "../../units/machine-provider-endpoint/interactions.json";
import reactDark from "../../units/machine-provider-endpoint/react.dark.layout.json";
import reactLight from "../../units/machine-provider-endpoint/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactBox } from "../helpers/react-box";
import { expectHeightsAndFills, expectHoverFill } from "../helpers/reference-a";
import { expectReactHeightAroundLines } from "../helpers/wrapped-text";

const prefix = "machine-provider-endpoint";
const part = (state: string, name: string) => `id:${prefix}-${state}-${name}`;
const input = (state: string, name: string) => `${part(state, name)} >> role:textbox`;

async function openEndpoint() {
  const app = await openUnit(prefix, { height: 1600 });
  await app.waitUntil(() => app.shows(part("closed", "summary")));
  return app;
}

async function play(app: App, name: string) {
  const interaction = interactions.find(({ id }) => id === `${prefix}-${name}`);
  if (!interaction) throw new Error(`Unknown interaction: ${name}`);
  for (const step of interaction.steps) {
    if ("press" in step && step.press) await app.press(`id:${step.press}`);
    else if ("hover" in step && step.hover) await app.hover(`id:${step.hover}`);
    else if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
    else if ("type" in step && step.type) await app.type(`id:${step.type}`, step.text);
    else if ("waitFor" in step && step.waitFor) await app.waitUntil(() => app.shows(`id:${step.waitFor}`));
  }
}

function expectSubmission(app: App, state: string, copyID?: string) {
  const payload = JSON.stringify({
    providerID: `provider-${state}`,
    directory: "/workspace/provider",
    version: "fixture-version",
    baseURL: fixtureUrl,
    copyID,
    keyMatchesFixture: true,
  });
  expect(probeCount(app, `${prefix}-${state}:submit`)).toBe(1);
  expect(probeCount(app, `${prefix}-${state}:payload:${payload}`)).toBe(1);
}

describe("MachineProviderEndpoint", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state and visible control matches React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(prefix, { colorScheme: scheme });
      await app.waitUntil(() => app.shows(part("closed", "summary")));
      // The states appear after the locale loads, so openUnit could not fit the window to them.
      await app.setViewport(1280, Math.max(800, Math.ceil(app.layout("id:fixture")?.height ?? 0)));
      for (const { id, props } of machineProviderEndpointStates) {
        const parts = [id, `${id}-frame`, `${id}-summary`];
        if (props.defaultOpen) {
          parts.push(...["form", "warning", "url", "url-field", "key", "key-field", "submit"].map((name) => `${id}-${name}`));
        }
        if (props.defaultDraft?.result === "conflict" || props.defaultDraft?.copyId) {
          parts.push(`${id}-conflict`, `${id}-copy-id`, `${id}-copy-id-field`);
        }
        if (props.defaultDraft?.result && props.defaultDraft.result !== "conflict") parts.push(`${id}-alert`);
        for (const testID of parts) {
          expect(react.nodes.filter((node: { testID: string }) => node.testID === testID)).toHaveLength(1);
          expect(app.count(`id:${testID}`)).toBe(1);
        }
      }
      const alert = `${prefix}-disconnected-alert`;
      const extra = expectReactHeightAroundLines(app, react.nodes, alert, { lines: [24] });
      const around = [`${prefix}-disconnected-form`, `${prefix}-disconnected`, `${prefix}-disconnected-frame`];
      for (const id of around) expectReactHeightAroundLines(app, react.nodes, id, { inside: [extra] });
      const taller = [alert, ...around];
      for (const id of taller) {
        expectReactBox({ id, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, fill: react.nodes.find((node: { testID: string }) => node.testID === id)?.background,
        });
      }
      expectHeightsAndFills(app, { nodes: react.nodes.filter((node: { testID: string }) => !taller.includes(node.testID)) });
      await expectHoverFill(app, react, `${prefix}-ready-submit`);
    });
  }

  test("shows React's texts, including the translated warnings and every alert", async () => {
    const app = await openEndpoint();
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
    await showLocale(fixtureLocale);
    expect(texts).toContain(t("settings.providers.endpoint.warning"));
    expect(app.accessibility(part("interrupted", "alert"))).toMatchObject({
      role: "alert", name: t("settings.providers.endpoint.interrupted"),
    });
    expect(app.accessibility(part("disconnected", "alert"))).toMatchObject({
      role: "alert", name: t("settings.providers.page.custom.authFailure.keyAfterConfig"),
    });
    expect(app.accessibility(part("failed", "alert"))).toMatchObject({
      role: "alert", name: t("settings.providers.page.toast.customProviderSaveFailed"),
    });
  });

  test("names the disclosure, submit buttons and each textbox", async () => {
    const app = await openEndpoint();
    await showLocale(fixtureLocale);
    const replace = t("settings.providers.endpoint.replace");
    const copy = t("settings.providers.endpoint.copy");
    expect(app.accessibility(part("closed", "summary"))).toMatchObject({ role: "button", name: replace, expanded: false });
    expect(app.accessibility(part("ready", "summary"))?.expanded).toBe(true);
    expect(app.accessibility(part("ready", "submit"))).toMatchObject({ role: "button", name: replace, disabled: false });
    expect(app.accessibility(part("conflict", "submit"))).toMatchObject({ role: "button", name: copy, disabled: false });
    expect(app.accessibility(input("ready", "url"))).toMatchObject({
      role: "textbox", name: t("settings.providers.page.custom.field.baseURL.label"),
    });
    expect(app.accessibility(input("ready", "key"))).toMatchObject({
      role: "textbox", name: t("settings.providers.page.custom.field.apiKey.label"),
    });
    expect(app.accessibility(input("conflict", "copy-id"))).toMatchObject({
      role: "textbox", name: t("settings.providers.page.custom.field.providerID.label"),
    });
  });

  test("click opens the disclosure and closing then reopening keeps the draft", async () => {
    const app = await openEndpoint();
    expect(app.shows(part("closed", "form"))).toBe(false);
    await play(app, "pointer-open");
    expect(app.accessibility(part("closed", "summary"))?.expanded).toBe(true);
    await app.press(part("closed", "summary"));
    expect(app.shows(part("closed", "form"))).toBe(false);
    await play(app, "reopened");
    expect(app.accessibility(part("ready", "summary"))?.expanded).toBe(true);
    expect(app.value(input("ready", "url"))).toBe(fixtureUrl);
    expect(app.enabled(part("ready", "submit"))).toBe(true);
  });

  for (const name of ["space-open", "enter-open-escape", "keyboard-field-focus"]) {
    test(`${name} follows the disclosure's keyboard behavior`, async () => {
      const app = await openEndpoint();
      await play(app, name);
      expect(app.accessibility(part("closed", "summary"))?.expanded).toBe(true);
      expect(app.shows(part("closed", "key"))).toBe(true);
      if (name === "keyboard-field-focus") {
        await app.keyboard.press("a");
        expect(app.value(input("closed", "url"))).toBe("a");
      }
    });
  }

  test("Tab focuses the summary without expanding it", async () => {
    const app = await openEndpoint();
    await play(app, "keyboard-focus");
    expect(app.accessibility(part("closed", "summary"))?.expanded).toBe(false);
    await app.keyboard.press("space");
    expect(app.accessibility(part("closed", "summary"))?.expanded).toBe(true);
  });

  test("the submit button saves once with the draft and directory", async () => {
    const app = await openEndpoint();
    await play(app, "pointer-save");
    await app.waitUntil(() => probeCount(app, `${prefix}-ready:saved`) === 1);
    expectSubmission(app, "ready");
  });

  test("Space on the tab-focused submit button saves once", async () => {
    const app = await openEndpoint();
    await play(app, "keyboard-save");
    await app.waitUntil(() => probeCount(app, `${prefix}-ready:saved`) === 1);
    expectSubmission(app, "ready");
  });

  test("Return submits, a conflict suggests a copy ID, and a second submit saves it", async () => {
    const app = await openEndpoint();
    await play(app, "keyboard-conflict");
    expectSubmission(app, "empty");
    expect(app.value(input("empty", "copy-id"))).toBe("provider-empty-new");
    expect(app.shows(part("empty", "alert"))).toBe(false);
    expect(probeCount(app, `${prefix}-empty:saved`)).toBe(0);
    await app.press(part("empty", "submit"));
    await app.waitUntil(() => probeCount(app, `${prefix}-empty:saved`) === 1);
    expect(probeCount(app, `${prefix}-empty:submit`)).toBe(2);
    await play(app, "keyboard-copy");
    await app.waitUntil(() => probeCount(app, `${prefix}-conflict-empty-id:saved`) === 1);
    expectSubmission(app, "conflict-empty-id", "another-provider");
  });

  test("editing the address clears the old key and conflict draft", async () => {
    const app = await openEndpoint();
    await play(app, "url-reset");
    expect(app.value(input("conflict", "key"))).toBe("");
    expect(app.shows(part("conflict", "copy-id"))).toBe(false);
    expect(app.shows(part("conflict", "conflict"))).toBe(false);
    expect(app.enabled(part("conflict", "submit"))).toBe(false);
    expect(probeCount(app, `${prefix}-conflict:submit`)).toBe(0);
  });

  test("native form validation blocks submission of an invalid URL or a missing copy ID", async () => {
    const app = await openEndpoint();
    await play(app, "invalid-url-submit");
    await app.press(part("conflict-empty-id", "submit"));
    expect(probeCount(app, `${prefix}-invalid-url:submit`)).toBe(0);
    expect(probeCount(app, `${prefix}-conflict-empty-id:submit`)).toBe(0);
  });

  test("disabled submits take no press and a pending save disables edits", async () => {
    const app = await openEndpoint();
    for (const state of ["empty", "busy", "conflict-same-id", "narrow"]) {
      expect(app.enabled(part(state, "submit"))).toBe(false);
      await expect(app.press(part(state, "submit"))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
      expect(probeCount(app, `${prefix}-${state}:submit`)).toBe(0);
    }
    for (const field of ["url", "key"]) {
      await expect(app.type(part("busy", field), fixtureKey)).rejects.toThrow(/not editable/);
    }
  });
});
