import { describe, expect, test } from "nsh/test";

import { statusRowContainerShortcut, statusRowContainerStates } from "../../src/ui/status-row-container.states";
import interactions from "../../units/status-row-container/interactions.json";
import reactDark from "../../units/status-row-container/react.dark.layout.json";
import reactLight from "../../units/status-row-container/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { matchesReactHeight } from "../helpers/react-box";
import { expectReferenceBoxes } from "../helpers/react-reference";
import type { ReferenceDump } from "../helpers/react-reference";

const id = (part: string) => `status-row-container-${part}`;
const background = id("background");
const action = `${background}-background`;
const tooltip = `${action}-tooltip`;
const backgroundLabel = "Перенести у фон — агент перестане чекати й продовжить";

type Reference = {
  nodes: Array<ReferenceDump["nodes"][number] & { text: string | null }>;
};

async function openRow(colorScheme: "light" | "dark" = "light") {
  const app = await openUnit("status-row-container", { colorScheme, platform: "linux" });
  await app.waitUntil(() => app.texts().includes("GPT-5 пише відповідь"));
  return app;
}

describe("StatusRowContainer", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every frame and visible row has React's height and fill (${scheme})`, async () => {
      const app = await openRow(scheme);
      const reference: Reference = react;
      for (const { id, props } of statusRowContainerStates) {
        expect(reference.nodes.some((node) => node.testID === `${id}-frame`)).toBe(true);
        const visible = props.working?.isWorking ?? false;
        expect(reference.nodes.some((node) => node.testID === id)).toBe(visible);
        expect(app.count(`id:${id}`)).toBe(visible ? 1 : 0);
      }
      expectReferenceBoxes(app, reference, ["fixture"]);
      const texts = reference.nodes.flatMap((node) => node.text ? [node.text] : []);
      expect(texts.length).toBeGreaterThan(0);
      for (const text of texts) expect(app.texts()).toContain(text);
    });
  }

  test("idle, aborted and permission-blocked turns hide the row", async () => {
    const app = await openRow();
    for (const hidden of ["idle", "aborted", "permission"]) {
      expect(app.count(`id:${id(hidden)}`)).toBe(0);
      expect(matchesReactHeight(app.layout(`id:${id(`${hidden}-frame`)}`)?.height, 0)).toBe(true);
    }
    expect(app.texts()).toContain("Підлаштовується");
  });

  test("shows the active model's catalog name, model ID fallback and retry attempt", async () => {
    const app = await openRow();
    expect(app.texts()).toContain("GPT-5 пише відповідь");
    expect(app.texts()).toContain("Claude Sonnet 4.5 пише відповідь");
    expect(app.texts()).toContain("Повторна спроба");
    expect(app.texts()).toContain("Повторна спроба (спроба 3)");
    expect(app.texts().some((text) => text.startsWith("Повторна спроба через") && text.endsWith("(спроба 3)"))).toBe(true);
  });

  test("names the background action, the row's only control", async () => {
    const app = await openRow();
    expect(app.accessibility(`id:${action}`)).toMatchObject({ role: "button", name: backgroundLabel });
    expect(app.count(`id:${background}-leading`)).toBe(0);
  });

  test("holding the background button on touch shows its hint without moving the work", async () => {
    const app = await openUnit("status-row-container", { platform: "ios", clock: {} });
    await app.waitFor(`id:${action}`);
    await app.longPress(`id:${action}`);
    expect(app.shows(`id:${tooltip}`)).toBe(true);
    expect(probeCount(app, `background:${background}`)).toBe(0);
    await app.clock?.runFor(1800);
    expect(app.shows(`id:${tooltip}`)).toBe(false);
    expect(app.shows(`id:${background}`)).toBe(true);
  });

  for (const { id: interaction, steps } of interactions) {
    test(interaction, async () => {
      const app = await openRow();
      for (const step of steps) {
        if ("press" in step) await app.press(`id:${step.press}`);
        else if ("hover" in step) await app.hover(`id:${step.hover}`);
        else if ("focus" in step && step.focus === action) await app.keyboard.press("tab");
        else if ("key" in step && step.key) {
          await app.keyboard.press(step.key === "Control+Shift+b" ? statusRowContainerShortcut : step.key.toLowerCase());
        } else if ("waitFor" in step && step.waitFor) await app.waitUntil(() => app.shows(`id:${step.waitFor}`));
      }

      const usedBackground = ["press-background", "enter-background", "space-background", "background-shortcut"]
        .some((name) => interaction === id(name));
      expect(probeCount(app, `background:${background}`)).toBe(usedBackground ? 1 : 0);
      expect(app.count(`id:${background}`)).toBe(usedBackground ? 0 : 1);
      expect(app.count(`id:${id("rtl")}`)).toBe(1);

      if (interaction === id("hover-background") || interaction === id("focus-background")) {
        expect(app.shows(`id:${tooltip}`)).toBe(true);
      }
      if (interaction === id("dismiss-background-tooltip")) {
        await app.waitUntil(() => !app.shows(`id:${tooltip}`));
      }
      if (usedBackground) {
        await app.keyboard.press(statusRowContainerShortcut);
        expect(probeCount(app, `background:${background}`)).toBe(usedBackground ? 1 : 0);
      }
    });
  }
});
