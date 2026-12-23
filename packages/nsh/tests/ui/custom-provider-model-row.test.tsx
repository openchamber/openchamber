import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { customProviderModelRowStates } from "../../src/ui/custom-provider-model-row.states";
import reactDark from "../../units/custom-provider-model-row/react.dark.layout.json";
import reactLight from "../../units/custom-provider-model-row/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

type Edges = { x: number; width: number };

const states = [...customProviderModelRowStates];
const PARTS = ["toggle", "title", "id", "summary", "remove", "editor", "source", "tools", "image-generation", "field-id", "input-id", "error-id", "error-contextWindow"];

describe("CustomProviderModelRow", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state and part is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("custom-provider-model-row", { colorScheme: scheme });
      for (const { id } of states) {
        for (const required of [id, `${id}-toggle`, `${id}-title`]) {
          expect(react.nodes.some((node: { testID: string | null }) => node.testID === required)).toBe(true);
        }
      }
      for (const id of states.flatMap((state) => [state.id, ...PARTS.map((part) => `${state.id}-${part}`)])) {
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
    const app = await openUnit("custom-provider-model-row");
    const texts = app.texts();
    expect(reactLight.nodes.some((node: { text?: string | null }) => Boolean(node.text))).toBe(true);
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("the title is the name, else the ID, else Untitled; the ID shows beside a different name", async () => {
    const app = await openUnit("custom-provider-model-row");
    expect(app.texts()).toContain(t("settings.providers.page.custom.models.untitled"));
    expect(app.count("id:model-row-collapsed-id")).toBe(1);
    expect(app.count("id:model-row-tools-off-id")).toBe(0);
  });

  test("the summary lists context, output, extra inputs and tools off", async () => {
    const app = await openUnit("custom-provider-model-row");
    const texts = app.texts();
    expect(texts).toContain(`${t("settings.providers.page.custom.discovery.contextValue", { value: "262K" })} · ${t("settings.providers.page.custom.discovery.outputValue", { value: "66K" })} · image, pdf`);
    expect(texts).toContain(`${t("settings.providers.page.custom.discovery.contextValue", { value: "131K" })} · ${t("settings.providers.page.custom.models.toolsOff")}`);
    expect(app.count("id:model-row-untitled-summary")).toBe(0);
  });

  test("the toggle is a button that says whether it is expanded, and a press toggles once", async () => {
    const app = await openUnit("custom-provider-model-row");
    expect(app.accessibility("id:model-row-collapsed-toggle")).toMatchObject({
      role: "button", expanded: false, disabled: false,
      name: `Qwen3 Coder 480B qwen3-coder-480b ${t("settings.providers.page.custom.discovery.contextValue", { value: "262K" })} · ${t("settings.providers.page.custom.discovery.outputValue", { value: "66K" })} · image, pdf`,
    });
    expect(app.accessibility("id:model-row-expanded-toggle")?.expanded).toBe(true);
    expect(app.count("id:model-row-collapsed-editor")).toBe(0);
    await app.press("id:model-row-collapsed-toggle");
    expect(probeCount(app, "model-row-collapsed:toggle")).toBe(1);
    await app.waitFor("id:model-row-collapsed-editor");
    expect(app.accessibility("id:model-row-collapsed-toggle")?.expanded).toBe(true);
  });

  for (const key of ["enter", "space"]) {
    test(`Tab and ${key} activate the first disclosure exactly once`, async () => {
      const app = await openUnit("custom-provider-model-row");
      await app.keyboard.press("tab");
      await app.keyboard.press(key);
      expect(probeCount(app, "model-row-collapsed:toggle")).toBe(1);
      expect(app.accessibility("id:model-row-collapsed-toggle")?.expanded).toBe(true);
      expect(probeCount(app, "model-row-collapsed:remove")).toBe(0);
    });
  }

  test("remove is a named button that removes once, and only rows that can be removed have it", async () => {
    const app = await openUnit("custom-provider-model-row");
    expect(app.accessibility("id:model-row-collapsed-remove")).toMatchObject({ role: "button", name: t("settings.providers.page.custom.models.remove") });
    expect(app.count("id:model-row-untitled-remove")).toBe(0);
    await app.press("id:model-row-collapsed-remove");
    expect(probeCount(app, "model-row-collapsed:remove")).toBe(1);
    expect(probeCount(app, "model-row-collapsed:toggle")).toBe(0);
  });

  test("typing in a field reports that field", async () => {
    const app = await openUnit("custom-provider-model-row");
    await app.type("id:model-row-expanded-input-name", "!");
    expect(probeCount(app, "model-row-expanded:change:name")).toBe(1);
    const initial = states.find(({ id }) => id === "model-row-expanded")!.model;
    expect(app.value("id:model-row-expanded-input-name")).toBe(`${initial.name}!`);
    await app.type("id:model-row-expanded-input-variants", "x");
    expect(probeCount(app, "model-row-expanded:change:variants")).toBe(1);
    expect(app.value("id:model-row-expanded-input-variants")).toBe(`${initial.variants}x`);
    expect(app.count(`label:${t("settings.providers.page.custom.models.contextWindow")}`) > 0).toBe(true);
  });

  test("an error shows under its field and marks the field invalid", async () => {
    const app = await openUnit("custom-provider-model-row");
    expect(app.texts()).toContain("Enter a model ID.");
    expect(app.texts()).toContain("Enter a whole number above zero.");
    expect(app.count("id:model-row-errors-error-name")).toBe(0);
  });

  test("capabilities, image generation and tools toggle once each", async () => {
    const app = await openUnit("custom-provider-model-row");
    await app.press("id:model-row-expanded-inputCapabilities-audio");
    expect(probeCount(app, "model-row-expanded:capability:inputCapabilities:audio")).toBe(1);
    await app.press("id:model-row-expanded-outputCapabilities-image");
    expect(probeCount(app, "model-row-expanded:capability:outputCapabilities:image")).toBe(1);
    await app.press("id:model-row-expanded-image-generation");
    expect(probeCount(app, "model-row-expanded:image:true")).toBe(1);
    await app.press("id:model-row-expanded-tools");
    expect(probeCount(app, "model-row-expanded:tools:false")).toBe(1);
  });

  test("the source note names where the numbers came from", async () => {
    const app = await openUnit("custom-provider-model-row");
    expect(app.texts()).toContain(t("settings.providers.page.custom.discovery.source.models.dev"));
    expect(app.texts()).toContain(t("settings.providers.page.custom.discovery.source.provider-api"));
    expect(app.count("id:model-row-rtl-source")).toBe(0);
  });

  test("a long name leaves room for the ID in both directions, as in React", async () => {
    const app = await openUnit("custom-provider-model-row");
    const edges = (title?: Edges | null, id?: Edges | null) => {
      const [first, last] = [title, id].sort((a, b) => (a?.x ?? NaN) - (b?.x ?? NaN));
      return { titleFirst: first === title, start: Math.round(first?.x ?? NaN), end: Math.round((last?.x ?? NaN) + (last?.width ?? NaN)), gap: Math.round((last?.x ?? NaN) - (first?.x ?? NaN) - (first?.width ?? NaN)) };
    };
    const react = (id: string) => reactLight.nodes.find((node: { testID: string | null }) => node.testID === id)?.bounds;
    for (const row of ["model-row-long", "model-row-rtl"]) {
      expect(app.layout(`id:${row}-id`)?.width).toBeGreaterThan(0);
      expect({ row, ...edges(app.layout(`id:${row}-title`), app.layout(`id:${row}-id`)) }).toEqual({ row, ...edges(react(`${row}-title`), react(`${row}-id`)) });
    }
  });

  test("a wide row lays its fields out in two columns, a narrow one in one", async () => {
    const app = await openUnit("custom-provider-model-row");
    const wideId = app.layout("id:model-row-wide-field-id");
    const wideName = app.layout("id:model-row-wide-field-name");
    expect(wideId?.y).toBe(wideName?.y);
    const id = app.layout("id:model-row-expanded-field-id");
    const name = app.layout("id:model-row-expanded-field-name");
    expect((name?.y ?? 0) > (id?.y ?? 0)).toBe(true);
  });
});
