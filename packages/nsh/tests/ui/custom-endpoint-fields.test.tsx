import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import {
  customEndpointFieldsInteractionStates,
  customEndpointFieldsStates,
  endpointFixtureError,
  linkedEndpointDirectory,
  replacementEndpointUrl,
} from "../../src/ui/custom-endpoint-fields.states";
import reactDark from "../../units/custom-endpoint-fields/react.dark.layout.json";
import reactLight from "../../units/custom-endpoint-fields/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "custom-endpoint-fields";
const field = (state: string, part: string) => `id:${unit}-${state}-${part}`;
const calls = (app: App, state: string, action: string) => probeCount(app, `${unit}-${state}:${action}`);
const lastPayload = (app: App, state: string, action: string) => JSON.parse(app.storage()[`${unit}-${state}:${action}`] ?? "null");
const openFixture = () => openUnit(unit, { platform: "linux", height: 1000 });

type ReferenceNode = {
  testID: string | null;
  bounds: { height: number };
  background: string | null;
  text?: string | null;
  states?: { hover?: { background: string | null } };
};

type InteractionStep =
  | { press: string }
  | { hover: string }
  | { type: string; text: string }
  | { key: string }
  | { waitFor: string };

async function play(app: App, name: string) {
  const interaction = customEndpointFieldsInteractionStates.find(({ id }) => id === `${unit}-${name}`);
  if (!interaction) throw new Error(`Unknown interaction: ${name}`);
  const steps: readonly InteractionStep[] = interaction.steps;
  for (const step of steps) {
    if ("press" in step) await app.press(`id:${step.press}`);
    else if ("hover" in step) await app.hover(`id:${step.hover}`);
    else if ("type" in step) await app.type(`id:${step.type}`, step.text);
    else if ("key" in step) await app.keyboard.press(step.key.toLowerCase());
    else await app.waitFor(`id:${step.waitFor}`);
  }
}

function expectDisabled(app: App, state: string, parts: readonly string[]) {
  for (const part of parts) {
    expect(app.enabled(field(state, part))).toBe(false);
    expect(app.accessibility(field(state, part))?.disabled).toBe(true);
  }
}

describe("CustomEndpointFields", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`each state and control has React's height, fill, and text (${scheme})`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme, height: 1000 });
      const nodes: ReferenceNode[] = react.nodes;
      for (const { id, props } of customEndpointFieldsStates) {
        const parts = props.customEndpoint?.pinned
          ? ["pinned", "format-row", "pinned-format"]
          : ["format-row", "format", "systemone", "decisions", "url-row", "url", "model-row", "model", "key-row", "key", "actions-row", "save", "test-row", "test"];
        for (const testID of [id, ...parts.map((part) => `${id}-${part}`)]) {
          expect(nodes.some((node) => node.testID === testID)).toBe(true);
        }
      }
      const texts = app.texts();
      for (const node of nodes) {
        if (node.testID?.startsWith(unit)) {
          const selector = `id:${node.testID}`;
          expectReactBox({ id: node.testID, height: app.layout(selector)?.height, fill: app.viewStyle(selector)?.backgroundColor ?? null }, {
            id: node.testID, height: node.bounds.height, fill: node.background,
          });
        }
        if (node.text) expect(texts).toContain(node.text);
      }
    });

    test(`hover and keyboard focus use the React field fills (${scheme})`, async () => {
      const selector = field("empty", "url");
      const nodes: ReferenceNode[] = react.nodes;
      const input = nodes.find((node) => node.testID === `${unit}-empty-url`);
      expect(input?.states?.hover).toBeDefined();
      const app = await openUnit(unit, { platform: "linux", colorScheme: scheme, height: 1000 });
      await play(app, "hover-field");
      expectReactBox({ id: `${unit}-empty-url`, hover: app.viewStyle(selector)?.backgroundColor ?? null }, {
        id: `${unit}-empty-url`, hover: input?.states?.hover?.background,
      });
      await play(app, "focus-field");
      expectReactBox({ id: `${unit}-empty-url`, fill: app.viewStyle(selector)?.backgroundColor ?? null }, {
        id: `${unit}-empty-url`, fill: input?.background,
      });
      await app.keyboard.press("a");
      expect(app.value(selector)).toBe("a");
    });
  }

  test("labels the format group, each chip, the inputs, the actions, and the info buttons", async () => {
    const app = await openFixture();
    const controls = [
      ["format", "group", "API format"],
      ["systemone", "button", "System One"],
      ["decisions", "button", "Decisions"],
      ["url", undefined, "Endpoint URL"],
      ["model", undefined, "Model"],
      ["key", undefined, "API key"],
      ["save", "button", "Save"],
      ["remove", "button", "Remove endpoint"],
      ["test", "button", "Test"],
      ["section-info", "button", "More information"],
      ["format-info", "button", "More information"],
      ["url-info", "button", "More information"],
      ["key-info", "button", "More information"],
    ] as const;
    for (const [part, role, name] of controls) {
      const node = app.accessibility(field("decisions", part));
      expect(node?.name).toBe(name);
      expect(node?.role ?? undefined).toBe(role);
      if (role === undefined) expect(app.value(field("decisions", part))).not.toBeNull();
    }
    expectDisabled(app, "empty", ["save", "test"]);
    for (const part of ["save", "test"]) {
      await expect(app.press(field("empty", part))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
      expect(calls(app, "empty", part)).toBe(0);
    }
    await app.submit(field("empty", "url"));
    expect(calls(app, "empty", "save")).toBe(0);
  });

  test("builds a Decisions draft with a masked replacement key, and saves once on Enter", async () => {
    const app = await openFixture();
    await play(app, "draft");
    expect(app.accessibility(field("empty", "decisions"))?.pressed).toBe("true");
    expect(app.accessibility(field("empty", "systemone"))?.pressed).toBe("false");
    expect(app.enabled(field("empty", "save"))).toBe(true);
    expect(app.enabled(field("empty", "test"))).toBe(true);
    expect(app.texts()).not.toContain(" fixture-only ");
    expect(calls(app, "empty", "save")).toBe(0);
    await app.keyboard.press("enter");
    await app.waitFor(field("empty", "remove"));
    expect(calls(app, "empty", "save")).toBe(1);
    expect(calls(app, "empty", "replace-key")).toBe(1);
    expect(lastPayload(app, "empty", "save")).toEqual({
      url: "https://gateway.example.com/v1/decisions",
      model: "openai/gpt-5-mini",
      format: "decisions",
    });
    expect(app.value(field("empty", "key"))).toBe("");
  });

  test("Enter trims the model and key, and omits the System One format", async () => {
    const app = await openFixture();
    await play(app, "enter-save");
    expect(lastPayload(app, "empty", "save")).toEqual({ url: "https://jev.example.com/v1/systemone", model: "jev-latest" });
    expect(calls(app, "empty", "replace-key")).toBe(1);
    expect(calls(app, "empty", "save")).toBe(1);
    expect(app.value(field("empty", "model"))).toBe("jev-latest");
    expect(app.value(field("empty", "key"))).toBe("");
  });

  test("saving and testing use the selected format, and omit it again after changing to System One", async () => {
    const app = await openFixture();
    const draft = { url: "https://gateway.example.com/v1/decisions", model: "openai/gpt-5-mini" };
    expect(app.accessibility(field("decisions", "decisions"))?.pressed).toBe("true");
    expect(app.accessibility(field("decisions", "systemone"))?.pressed).toBe("false");
    await app.press(field("decisions", "test"));
    expect(calls(app, "decisions", "test")).toBe(1);
    expect(lastPayload(app, "decisions", "test")).toEqual({ custom: { ...draft, format: "decisions" }, savedCustom: false });
    await app.press(field("decisions", "save"));
    expect(calls(app, "decisions", "save")).toBe(1);
    expect(lastPayload(app, "decisions", "save")).toEqual({ ...draft, format: "decisions" });

    await app.press(field("decisions", "systemone"));
    await app.clear(field("decisions", "url"));
    await app.type(field("decisions", "url"), "https://jev.example.com/v1/systemone");
    const systemOne = { ...draft, url: "https://jev.example.com/v1/systemone" };
    await app.press(field("decisions", "test"));
    expect(calls(app, "decisions", "test")).toBe(2);
    expect(lastPayload(app, "decisions", "test")).toEqual({ custom: systemOne, savedCustom: false });
    await app.press(field("decisions", "save"));
    expect(calls(app, "decisions", "save")).toBe(2);
    expect(lastPayload(app, "decisions", "save")).toEqual(systemOne);
  });

  test("Tab reaches the chips, Space selects a format, and legacy endpoints start on System One", async () => {
    const app = await openFixture();
    expect(app.accessibility(field("narrow", "systemone"))?.pressed).toBe("true");
    expect(app.accessibility(field("narrow", "decisions"))?.pressed).toBe("false");
    expect(app.value(field("narrow", "url"))).toBe("https://jev.example.com/v1/systemone");
    await play(app, "keyboard-format");
    expect(app.accessibility(field("empty", "decisions"))?.pressed).toBe("true");
    expect(app.accessibility(field("empty", "systemone"))?.pressed).toBe("false");
  });

  for (const action of ["save", "remove", "test"] as const) {
    test(`Tab from the key field reaches ${action} and Space invokes it once`, async () => {
      const app = await openFixture();
      await play(app, `keyboard-${action}`);
      for (const handler of ["save", "remove", "test"]) {
        expect(calls(app, "decisions", handler)).toBe(handler === action ? 1 : 0);
      }
    });
  }

  for (const [state, format] of [["pinned", "System One"], ["rtl", "Decisions"]] as const) {
    test(`a pinned endpoint shows ${format} read-only`, async () => {
      const app = await openFixture();
      expect(app.accessibility(field(state, "pinned-format"))?.name).toBe(format);
      expect(app.accessibility(field(state, "pinned"))?.name).toContain("Set on the server:");
      for (const part of ["format", "url", "model", "key", "save", "remove", "test"]) {
        expect(app.count(field(state, part))).toBe(0);
      }
    });
  }

  test("redacted endpoints test the saved configuration only while the draft is untouched", async () => {
    const app = await openFixture();
    expect(app.value(field("redacted", "url"))).toBe("");
    expectDisabled(app, "redacted", ["save"]);
    await play(app, "saved-test");
    expect(calls(app, "redacted", "test")).toBe(1);
    expect(lastPayload(app, "redacted", "test")).toEqual({ directory: linkedEndpointDirectory, savedCustom: true });
    expect(app.texts()).toContain("No classification provider is usable right now. Pick one above first.");

    for (const part of ["key", "model"]) {
      await app.type(field("redacted", part), "x");
      expectDisabled(app, "redacted", ["test"]);
      if (part === "key") await app.clear(field("redacted", part));
    }
    await app.clear(field("redacted", "model"));
    await app.type(field("redacted", "model"), "openai/gpt-5-mini");
    expect(app.enabled(field("redacted", "test"))).toBe(true);
    await play(app, "redacted-edited");
    expectDisabled(app, "redacted", ["test", "save"]);
    await expect(app.press(field("redacted", "test"))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(calls(app, "redacted", "test")).toBe(1);
    await app.type(field("redacted", "url"), replacementEndpointUrl);
    await app.press(field("redacted", "test"));
    expect(calls(app, "redacted", "test")).toBe(2);
    expect(lastPayload(app, "redacted", "test")).toEqual({
      custom: { url: replacementEndpointUrl, model: "openai/gpt-5-mini" },
      directory: linkedEndpointDirectory,
      savedCustom: false,
    });
  });

  test("a pending removal disables edits, Save, Remove, and Test", async () => {
    const app = await openFixture();
    await play(app, "busy");
    expectDisabled(app, "redacted", ["systemone", "decisions", "url", "model", "key", "save", "remove", "test"]);
    for (const part of ["systemone", "decisions", "save", "remove", "test"]) {
      await expect(app.press(field("redacted", part))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    }
    expect(app.accessibility(field("redacted", "decisions"))?.pressed).toBe("true");
    expect(calls(app, "redacted", "save")).toBe(0);
    expect(calls(app, "redacted", "remove")).toBe(1);
    expect(calls(app, "redacted", "test")).toBe(0);
  });

  test("an error keeps the edits for retry and a successful retry clears the key and error", async () => {
    const app = await openFixture();
    await play(app, "error");
    expect(app.texts()).toContain(endpointFixtureError);
    expect(app.value(field("redacted", "url"))).toBe(replacementEndpointUrl);
    expect(calls(app, "redacted", "save")).toBe(1);
    await app.type(field("redacted", "key"), "fixture-only");
    await app.submit(field("redacted", "key"));
    await app.waitUntil(() => !app.shows(field("redacted", "error")) && app.enabled(field("redacted", "save")));
    expect(calls(app, "redacted", "save")).toBe(2);
    expect(calls(app, "redacted", "replace-key")).toBe(1);
    expect(app.value(field("redacted", "key"))).toBe("");
  });

  test("a successful removal resets the fields and hides the remove button", async () => {
    const app = await openFixture();
    await play(app, "removed");
    expect(calls(app, "decisions", "remove")).toBe(1);
    expect(app.value(field("decisions", "model"))).toBe("");
    expect(app.value(field("decisions", "url"))).toBe("");
    expect(app.accessibility(field("decisions", "systemone"))?.pressed).toBe("true");
    expect(app.count(field("decisions", "remove"))).toBe(0);
    expectDisabled(app, "decisions", ["save", "test"]);
  });

  for (const hint of ["section", "format", "key", "url"] as const) {
    test(`the ${hint} hint opens from its trigger`, async () => {
      const app = await openFixture();
      await play(app, hint === "url" ? "url-hint-closed" : `${hint}-hint`);
      // The closed hint fades out, as React's does.
      await app.waitFor(field("empty", `${hint}-info-popup`), { state: hint === "url" ? "gone" : "shown" });
      expect(app.accessibility(field("empty", `${hint}-info`))?.expanded).toBe(hint !== "url");
      expect(calls(app, "empty", "save")).toBe(0);
    });
  }

  test("keyboard focus opens the section hint and Escape closes it", async () => {
    const app = await openFixture();
    await play(app, "keyboard-hint");
    expect(app.accessibility(field("empty", "section-info"))?.expanded).toBe(true);
    await app.keyboard.press("escape");
    expect(app.accessibility(field("empty", "section-info"))?.expanded).toBe(false);
  });

  test("the long pinned state translates and remains read-only in RTL", async () => {
    const app = await openFixture();
    await play(app, "translated-rtl");
    expect(app.texts()).toContain("نقطة نهاية مخصصة");
    const pinned = app.accessibility(field("rtl", "pinned"))?.name;
    expect(pinned).toContain("نموذج تصنيف الطلبات للمشاريع التجريبية وبيئات التطوير");
    expect(pinned).toContain("\u2068https://regional-gateway.example.com/v1/decisions\u2069");
    expect(app.count(field("rtl", "url"))).toBe(0);
  });
});
