import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { modelKeySourceStates, showModelKeySourceState } from "../../src/ui/model-key-source.states";
import interactions from "../../units/model-key-source/interactions.json";
import reactDark from "../../units/model-key-source/react.dark.layout.json";
import reactLight from "../../units/model-key-source/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactBox, withoutTriggerSheen } from "../helpers/react-box";
import { expectReferenceBoxes, referenceState } from "../helpers/react-reference";
import type { ReferenceDump } from "../helpers/react-reference";

type TextDump = { nodes: Array<ReferenceDump["nodes"][number] & { text: string | null }> };
const reference = { light: reactLight, dark: withoutTriggerSheen(reactDark, (id) => id.endsWith("-select")) };
const ENV = "model-key-source-env";
const TYPED = "model-key-source-typed";
const ALL = "model-key-source-all-options";
const ENV_SELECT = `id:${ENV}-select`;
const ENV_FIELD = `id:${ENV}-env`;
const KEY_FIELD = `id:${TYPED}-key`;
const SIGNED_IN = "OpenCode Go is connected on this computer by signing in, so there is no saved key for it to give a space.";
const LOCKED = `${SIGNED_IN} Paste a key here instead.`;
const UNLOCKED = `${SIGNED_IN} Connect OpenCode Go with an API key in Settings → Providers, or paste a key here.`;

function expectChange(app: App, id: string, probeResult: string) {
  expect(probeCount(app, `${id}:onChange`)).toBe(1);
  expect(probeCount(app, `${id}:${probeResult}`)).toBe(1);
}

describe("ModelKeySource", () => {
  for (const scheme of ["light", "dark"] as const) {
    test(`every initial frame has React's height, fill and text (${scheme})`, async () => {
      const app = await openUnit("model-key-source", { colorScheme: scheme });
      const dump: TextDump = reference[scheme];
      const ids = new Set(dump.nodes.map((node) => node.testID));
      for (const state of modelKeySourceStates.filter((entry) => showModelKeySourceState(entry, false, false))) {
        expect(ids.has(`${state.id}-frame`)).toBe(true);
        const shown = Boolean(state.props.provider.key || state.props.provider.custom || state.props.login);
        expect(ids.has(state.id)).toBe(shown);
        expect(app.count(`id:${state.id}`)).toBe(shown ? 1 : 0);
      }
      expectReferenceBoxes(app, dump);
      const texts = app.texts();
      for (const { text } of dump.nodes) if (text) expect(texts).toContain(text);
    });
  }

  test("only the provider signed in on this computer gets the Settings hint", async () => {
    const app = await openUnit("model-key-source");
    expect(app.count("id:model-key-source-signed-in-stored-login")).toBe(1);
    expect(app.count(`id:${TYPED}-stored-login`)).toBe(0);
    expect(app.texts()).toContain(UNLOCKED);
    expect(app.texts().filter((text) => text.includes("by signing in"))).toEqual([UNLOCKED]);
  });

  test("the picker and both editable fields have provider-specific names", async () => {
    const app = await openUnit("model-key-source");
    expect(app.accessibility(ENV_SELECT)).toMatchObject({
      role: "combobox", name: "Where the OpenAI key comes from", expanded: false, disabled: false,
    });
    const envLabel = "label:Environment variable with the OpenAI key";
    expect(app.accessibility(envLabel)?.name).toBe("Environment variable with the OpenAI key");
    expect(app.value(envLabel)).toBe("");
    expect(app.accessibility("label:Anthropic key")).toMatchObject({ role: "textbox", name: "Anthropic key", disabled: false });
    expect(app.value(KEY_FIELD)).toBe("");
  });

  test("only offered sources can change the choice", async () => {
    const app = await openUnit("model-key-source");
    await app.press(ENV_SELECT);
    expect(app.count(`id:${ENV}-select-item-login`)).toBe(0);
    expect(app.count(`id:${ENV}-select-item-stored`)).toBe(0);
    await expect(app.press(`id:${ENV}-select-item-stored`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_NOT_FOUND" });
    expect(probeCount(app, `${ENV}:onChange`)).toBe(0);
    await app.keyboard.press("escape");

    await app.press(`id:${ALL}-select`);
    expect(app.accessibility("role:option[My GitHub Copilot login]")).toMatchObject({ selected: true, disabled: false });
    expect(app.accessibility("role:option[Key saved in OpenChamber]")).toMatchObject({ selected: false, disabled: false });
    expect(app.accessibility("role:option[Environment variable]")?.name).toBe("Environment variable");
    expect(app.accessibility("role:option[Paste a key]")?.name).toBe("Paste a key");
    await app.press(`id:${ALL}-select-item-stored`);
    expectChange(app, ALL, "source:stored");
    expect(app.count(`id:${ALL}-login-no-end`)).toBe(0);
    await app.press(`id:${ALL}-select`);
    await app.press(`id:${ALL}-select-item-login`);
    expect(probeCount(app, `${ALL}:onChange`)).toBe(2);
    expect(probeCount(app, `${ALL}:source:login`)).toBe(1);
    expect(app.count(`id:${ALL}-login-no-end`)).toBe(1);
  });

  for (const interaction of interactions) {
    test(interaction.id, async () => {
      const app = await openUnit("model-key-source");
      for (const step of interaction.steps) {
        if ("press" in step && step.press !== undefined) await app.press(`id:${step.press}`);
        else if ("hover" in step && step.hover !== undefined) await app.hover(`id:${step.hover}`);
        else if ("key" in step && step.key !== undefined) await app.keyboard.press(step.key.toLowerCase());
        else if ("type" in step) await app.type(`id:${step.type}`, step.text);
        else if ("waitFor" in step && step.waitFor !== undefined) await app.waitFor(`id:${step.waitFor}`);
      }

      switch (interaction.id) {
        case "model-key-source-trigger-hovered":
          expectReactBox({ id: ENV_SELECT, hover: app.viewStyle(ENV_SELECT)?.backgroundColor ?? null }, {
            id: ENV_SELECT, hover: referenceState(reference.light, `${ENV}-select`, "hover"),
          });
          expect(app.accessibility(ENV_SELECT)?.expanded).toBe(false);
          break;
        case "model-key-source-options-hovered":
          expect(app.accessibility(`id:${ALL}-select`)?.expanded).toBe(true);
          expect(app.accessibility("role:option[My GitHub Copilot login]")?.selected).toBe(true);
          expect(probeCount(app, `${ALL}:onChange`)).toBe(0);
          break;
        case "model-key-source-typed-by-press":
        case "model-key-source-typed-by-keyboard":
          expectChange(app, ENV, "source:typed");
          expect(app.accessibility(ENV_SELECT)?.expanded).toBe(false);
          expect(app.count(ENV_FIELD)).toBe(0);
          break;
        case "model-key-source-dismissed":
          expect(app.accessibility(ENV_SELECT)?.expanded).toBe(false);
          expect(probeCount(app, `${ENV}:onChange`)).toBe(0);
          await app.keyboard.press("arrowdown");
          expect(app.accessibility(ENV_SELECT)?.expanded).toBe(true);
          break;
        case "model-key-source-env-edited":
          expect(app.value(ENV_FIELD)).toBe("a");
          expectChange(app, ENV, "env:example");
          break;
        case "model-key-source-secret-edited":
          expectChange(app, TYPED, "key:example");
          expect(app.texts()).not.toContain("X");
          break;
        case "model-key-source-policy-applied":
          expect(app.texts()).toContain(LOCKED);
          expect(app.texts()).not.toContain(UNLOCKED);
          expect(app.enabled("id:model-key-source-locked-select")).toBe(true);
          break;
        case "model-key-source-locale-applied":
          expect(app.texts()).toContain("المفتاح المحفوظ في OpenChamber");
          break;
        default:
          throw new Error(`No assertions for ${interaction.id}`);
      }
    });
  }
});
