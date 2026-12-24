import { describe, expect, test } from "nsh/test";

import { openUnit, probeCount } from "../helpers/open-unit";
import { withoutTriggerSheen } from "../helpers/react-box";
import { expectReferenceBoxes } from "../helpers/react-reference";
import reactDark from "../../units/select/react.dark.layout.json";
import reactLight from "../../units/select/react.light.layout.json";

const reference = { light: reactLight, dark: withoutTriggerSheen(reactDark) };

describe("Select", () => {
  test("the trigger is a combobox named by its label that shows the chosen option's title", async () => {
    const app = await openUnit("select");
    const node = app.accessibility("id:select-value");
    expect(node?.role).toBe("combobox");
    expect(node?.name).toBe("Provider");
    expect(app.texts()).toContain("OpenAI");
  });

  test("with nothing chosen the trigger shows the placeholder in the muted color", async () => {
    const app = await openUnit("select");
    expect(app.texts()).toContain("Choose a provider");
    expect(app.spanStyle("text:Choose a provider").color).toBe("#696960ff");
  });

  test("a press opens the list; choosing an option reports it, closes the list and shows its title", async () => {
    const app = await openUnit("select");
    await app.press("id:select-value");
    expect(probeCount(app, "open:select-value:true")).toBe(1);
    expect(app.accessibility("id:select-value")?.expanded).toBe(true);
    await app.press("id:select-value-item-ollama");
    expect(probeCount(app, "change:select-value:ollama")).toBe(1);
    expect(app.accessibility("id:select-value")?.expanded).toBe(false);
    expect(app.texts()).toContain("Ollama");
  });

  test("a disabled option cannot be chosen", async () => {
    const app = await openUnit("select");
    await app.press("id:select-value");
    await expect(app.press("id:select-value-item-google")).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, "change:select-value:google")).toBe(0);
  });

  test("a disabled select does not open and is dimmed to half", async () => {
    const app = await openUnit("select");
    await expect(app.press("id:select-disabled")).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(app.viewStyle("id:select-disabled")?.effectiveOpacity).toBe(0.5);
    expect(app.accessibility("id:select-disabled")?.disabled).toBe(true);
  });

  test("the keyboard opens the list, moves through the options past the disabled one and chooses with Return", async () => {
    const app = await openUnit("select");
    await app.keyboard.press("tab");
    await app.keyboard.press("arrowdown");
    expect(app.accessibility("id:select-value")?.expanded).toBe(true);
    await app.keyboard.press("arrowdown");
    await app.keyboard.press("enter");
    expect(probeCount(app, "change:select-value:ollama")).toBe(1);
  });

  test("Escape closes the list without choosing", async () => {
    const app = await openUnit("select");
    await app.press("id:select-value");
    await app.keyboard.press("escape");
    expect(app.accessibility("id:select-value")?.expanded).toBe(false);
    expect(probeCount(app, "open:select-value:false")).toBe(1);
  });

  for (const scheme of ["light", "dark"] as const) {
    test(`triggers, rows (the chosen one highlighted on opening), headers and separator have the React size and fill (${scheme})`, async () => {
      const app = await openUnit("select", { colorScheme: scheme });
      expectReferenceBoxes(app, reference[scheme]);
    });
  }
});
