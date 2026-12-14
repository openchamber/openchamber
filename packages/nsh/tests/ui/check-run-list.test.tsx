import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { checkRunListStates, runDetailsUrl } from "../../src/ui/check-run-list.states";
import interactions from "../../units/check-run-list/interactions.json";
import reactDark from "../../units/check-run-list/react.dark.layout.json";
import reactLight from "../../units/check-run-list/react.light.layout.json";
import { headless, openUnit, probeCount } from "../helpers/open-unit";
import { expectHeightsAndFills, expectHoverFill } from "../helpers/reference-a";

const BASE = "check-run-list-base";
const BASE_RUN = `${BASE}-run-0`;
const EXPANDED = "check-run-list-expanded-run-0";
const RUN_TOGGLE = `${BASE}:runs:43:Linux:0`;
const STEP_TOGGLE = `${BASE}:steps:43:7:2:Compile`;

async function play(app: App, id: string, afterStep?: (step: number) => void) {
  const interaction = interactions.find((candidate) => candidate.id === `check-run-list-${id}`);
  if (!interaction) throw new Error(`Unknown interaction: ${id}`);
  for (const [index, step] of interaction.steps.entries()) {
    if ("press" in step && step.press) await app.press(`id:${step.press}`);
    else if ("hover" in step) await app.hover(`id:${step.hover}`);
    else if ("key" in step && step.key) await app.keyboard.press(step.key === "Enter" ? "return" : step.key.toLowerCase());
    else if ("waitFor" in step && step.waitFor) await app.waitFor(`id:${step.waitFor}`);
    afterStep?.(index);
  }
}

describe("CheckRunList", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state has the React height and fill, ${scheme}`, async () => {
      const app = await openUnit("check-run-list", { colorScheme: scheme, height: 1400 });
      expectHeightsAndFills(app, react, checkRunListStates.map(({ id }) => id));
      await expectHoverFill(app, react, `${EXPANDED}-link`);
    });
  }

  test("shows the reference texts, including output, annotations and localized step metadata", async () => {
    const app = await openUnit("check-run-list", { height: 1400 });
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
    expect(texts).toContain("Annotations en échec (20 sur 21 affichées)");
    expect(texts).toContain("Finding 20");
    expect(texts).not.toContain("Finding 21");
    expect(app.layout("id:check-run-list-log-run-0-output")?.height).toBe(192);
  });

  test("calls each clicked toggle once and preserves step expansion while the run is closed", async () => {
    const app = await openUnit("check-run-list");
    expect(app.shows(`id:${BASE_RUN}-details`)).toBe(false);
    await play(app, "press-toggle", (index) => {
      if (index === 0) expect(probeCount(app, RUN_TOGGLE)).toBe(1);
      if (index === 2) expect(probeCount(app, STEP_TOGGLE)).toBe(1);
      if (index === 4) expect(app.shows(`id:${BASE_RUN}-details`)).toBe(false);
    });
    await app.waitUntil(() => !app.shows(`id:${BASE_RUN}-step-1-details`));
    expect(probeCount(app, RUN_TOGGLE)).toBe(3);
    expect(probeCount(app, STEP_TOGGLE)).toBe(2);
    expect(app.accessibility(`id:${BASE_RUN}-step-1`)?.expanded).toBe(false);
  });

  test("Tab, Enter and Space reach the run and its failed step", async () => {
    const app = await openUnit("check-run-list");
    await play(app, "keyboard-expand");
    expect(probeCount(app, RUN_TOGGLE)).toBe(1);
    expect(probeCount(app, STEP_TOGGLE)).toBe(1);
    expect(app.accessibility(`id:${BASE_RUN}-trigger`)?.expanded).toBe(true);
    expect(app.accessibility(`id:${BASE_RUN}-step-1`)?.expanded).toBe(true);
    expect(probeCount(app, `${BASE}:link:${runDetailsUrl}`)).toBe(0);
  });

  test("opens the details URL once on a link press", async () => {
    const app = await openUnit("check-run-list");
    await play(app, "link-hover");
    await play(app, "link-press");
    expect(probeCount(app, `check-run-list-expanded:link:${runDetailsUrl}`)).toBe(1);
  });

  test("Enter on the focused link opens the details URL once", async () => {
    const app = await openUnit("check-run-list");
    await app.keyboard.press("tab");
    await app.keyboard.press("return");
    await app.keyboard.press("tab");
    await app.keyboard.press("return");
    expect(probeCount(app, `${BASE}:link:${runDetailsUrl}`)).toBe(1);
  });

  test("opens the details URL through the system when the caller provides no handler", async () => {
    const app = await openUnit("check-run-list", {}, { systemLink: "true" });
    if (!headless(app)) return;
    await play(app, "link-press");
    expect(app.openedUrls()).toEqual([runDetailsUrl]);
  });

  test("names each control and leaves runs without details disabled", async () => {
    const app = await openUnit("check-run-list", { height: 1400 });
    for (const [id, name, expanded] of [
      [BASE_RUN, "Build / Linux 4m", false],
      [EXPANDED, "Build / Linux 4m", true],
      ["check-run-list-narrow-run-0", "Vérification des dépendances de production et des fichiers générés", false],
      ["check-run-list-rtl-run-0", "اختبارات الإصدار 1h", true],
      ["check-run-list-log-run-0", "Documentation", true],
      ["check-run-list-overflow-run-0", "Audit", true],
    ] as const) {
      expect(app.accessibility(`id:${id}-trigger`)).toMatchObject({ role: "button", name, expanded, disabled: false });
    }
    expect(app.accessibility(`id:${EXPANDED}-link`)).toMatchObject({ role: "link", name: "Ouvrir" });
    expect(app.accessibility(`id:${EXPANDED}-step-1`)).toMatchObject({ role: "button", name: "Compile failure", expanded: true });
    expect(app.accessibility("id:check-run-list-rtl-run-0-step-0")).toMatchObject({ role: "button", name: "Compile failure", expanded: false });
    expect(app.accessibility(`id:${EXPANDED}-step-0`)?.role ?? null).toBeNull();
    const names = ["Tests 1h 3m", "Package", "Publish", "Lint <1m", "Preview", "Release"];
    for (const [index, name] of names.entries()) {
      const id = `check-run-list-status-run-${index}`;
      expect(app.accessibility(`id:${id}-trigger`)).toMatchObject({ role: "button", name, disabled: true });
      await expect(app.press(`id:${id}-trigger`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
      expect(app.shows(`id:${id}-details`)).toBe(false);
      expect(probeCount(app, `check-run-list-status:runs:${44 + index}:${name.split(" ")[0]}:${index}`)).toBe(0);
    }
  });
});
