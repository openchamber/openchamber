import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { reviewPushFieldsStates } from "../../src/ui/review-push-fields.states";
import interactions from "../../units/review-push-fields/interactions.json";
import reactDark from "../../units/review-push-fields/react.dark.layout.json";
import reactLight from "../../units/review-push-fields/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const TIP = "review-push-fields-tip";
const DISABLED = "review-push-fields-disabled";
const selector = (part: string, id = TIP) => `id:${id}-${part}`;

async function openFields(colorScheme: "light" | "dark" = "light") {
  const app = await openUnit("review-push-fields", { colorScheme });
  await app.waitFor(`id:${TIP}`);
  return app;
}

async function play(app: App, scenario: string) {
  const interaction = interactions.find(({ id }) => id === `review-push-fields-${scenario}`);
  if (!interaction) throw new Error(`Unknown review push interaction: ${scenario}`);
  for (const step of interaction.steps) {
    if ("type" in step) await app.type(`id:${step.type}`, step.text);
    if ("press" in step && step.press) await app.press(`id:${step.press}`);
    if ("hover" in step && step.hover) await app.hover(`id:${step.hover}`);
    if ("key" in step) await app.keyboard.press(step.key === "Enter" ? "return" : step.key.toLowerCase());
    if ("waitFor" in step && step.waitFor) await app.waitFor(`id:${step.waitFor}`);
  }
}

describe("ReviewPushFields", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openFields(scheme);
      for (const { id } of reviewPushFieldsStates) {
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
    const app = await openFields();
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("each field and action has its translated accessible name", async () => {
    const app = await openFields();
    for (const [part, name] of [["topic", "Sujet"], ["hashtags", "Hashtags"]]) {
      const field = `${selector(part)} >> label:${name}`;
      expect(app.accessibility(field)?.name).toBe(name);
      expect(app.value(field)).toBe("");
    }
    expect(app.accessibility(selector("wip-checkbox"))).toMatchObject({ role: "checkbox", name: "En cours", checked: "false" });
    expect(app.accessibility(selector("private-checkbox"))).toMatchObject({ role: "checkbox", name: "Privé", checked: "false" });
    expect(app.accessibility(selector("add"))).toMatchObject({ role: "button", name: "Ajouter un Change-Id" });
  });

  test("only a missing tip with a repair handler offers the action", async () => {
    const app = await openFields();
    expect(app.shows(selector("loading", "review-push-fields-loading"))).toBe(true);
    for (const { id, addChangeId } of reviewPushFieldsStates) {
      expect(app.shows(selector("add", id))).toBe(addChangeId === true);
    }
  });

  test("typing keeps the fields independent and reports each edit", async () => {
    const app = await openFields();
    await play(app, "edit");
    expect(app.value(selector("topic"))).toBe("docs");
    expect(app.value(selector("hashtags"))).toBe("docs, release");
    expect(probeCount(app, `${TIP}:topic`)).toBe("docs".length);
    expect(probeCount(app, `${TIP}:hashtags`)).toBe("docs, release".length);
  });

  for (const interaction of ["options-pressed", "options-keyboard"]) {
    test(`${interaction} toggles each checkbox once`, async () => {
      const app = await openFields();
      await play(app, interaction);
      expect(app.accessibility(selector("wip-checkbox"))?.checked).toBe("true");
      expect(app.accessibility(selector("private-checkbox"))?.checked).toBe("true");
      expect(probeCount(app, `${TIP}:wip`)).toBe(1);
      expect(probeCount(app, `${TIP}:private`)).toBe(1);
    });
  }

  for (const interaction of ["add-pressed", "add-keyboard"]) {
    test(`${interaction} calls the repair handler once`, async () => {
      const app = await openFields();
      await play(app, interaction);
      expect(probeCount(app, `${TIP}:add`)).toBe(1);
      await app.waitFor(selector("add-tooltip"), { state: "gone" });
    });
  }

  test("hover reveals the repair hint without triggering the repair", async () => {
    const app = await openFields();
    expect(app.shows(selector("add-tooltip"))).toBe(false);
    await play(app, "add-tooltip-open");
    expect(app.texts()).toContain("Ajouter l’ID à votre dernier commit");
    expect(probeCount(app, `${TIP}:add`)).toBe(0);
    await app.hover(selector("subject-label"));
    await app.waitFor(selector("add-tooltip"), { state: "gone" });
  });

  test("disabled controls preserve their values and ignore input", async () => {
    const app = await openFields();
    for (const [part, name, value] of [["topic", "Sujet", "release"], ["hashtags", "Hashtags", "docs, release"]]) {
      const field = `${selector(part, DISABLED)} >> label:${name}`;
      expect(app.accessibility(field)?.disabled).toBe(true);
      await expect(app.type(field, "x")).rejects.toMatchObject({ message: `the input \`${field}\` is not editable` });
      expect(app.value(field)).toBe(value);
      expect(probeCount(app, `${DISABLED}:${part}`)).toBe(0);
    }
    for (const [control, part] of [["wip-checkbox", "wip"], ["private-checkbox", "private"], ["add", "add"]]) {
      const target = selector(control, DISABLED);
      expect(app.accessibility(target)?.disabled).toBe(true);
      await expect(app.press(target)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
      expect(probeCount(app, `${DISABLED}:${part}`)).toBe(0);
    }
    expect(app.accessibility(selector("wip-checkbox", DISABLED))?.checked).toBe("true");
    expect(app.accessibility(selector("private-checkbox", DISABLED))?.checked).toBe("false");
  });
});
