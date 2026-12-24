import { isolateInsertedText } from "@/lib/i18n/textDirection";
import { expectReactBox } from "../helpers/react-box";
import { describe, expect, open, test } from "nsh/test";
import type { App } from "nsh/test";

import { backgroundShellsStripStates, CHILD_SESSION_DIRECTORY } from "../../src/ui/background-shells-strip.states";
import type { BackgroundShellsStripState } from "../../src/ui/background-shells-strip.states";
import interactions from "../../units/background-shells-strip/interactions.json";
import reactDark from "../../units/background-shells-strip/react.dark.layout.json";
import reactLight from "../../units/background-shells-strip/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "background-shells-strip";
const states = backgroundShellsStripStates;
const stateId = (name: string) => `${unit}-${name}`;
const target = (id: string, suffix?: string) => `id:${suffix ? `${id}-${suffix}` : id}`;
const shellStop = (name: string, index = 1) => target(stateId(name), `shell-${stateId(name)}-${index}-stop`);
const all = (name: string) => target(stateId(name), "stop-all");
function openEnglish(name?: string, params: Record<string, string> = {}) {
  const options = { ...params, language: "en", only: name ? stateId(name) : "" };
  return openUnit(unit, {}, options);
}

function expectButtons(app: App, state: BackgroundShellsStripState, id: string) {
  const shells = state.shells.filter((shell) => shell.background && shell.sessionID !== state.unrelatedSessionId);
  const images = state.images;
  const count = shells.length + images.length;
  if (!state.sessionId || count === 0) {
    expect(app.count(target(id))).toBe(0);
    return;
  }
  const includesImages = images.length > 0;
  expect(app.accessibility(target(id))).toMatchObject({
    role: "group", label: includesImages ? "Background work" : "Background commands",
  });
  if (count > 1) {
    expect(app.accessibility(target(id, "toggle"))).toMatchObject({
      role: "button", expanded: state.defaultExpanded,
      label: `${includesImages ? "In the background" : "Background commands"}: ${count}`,
    });
    if (shells.length > 0) {
      expect(app.accessibility(target(id, "stop-all"))).toMatchObject({
        role: "button", label: "Stop all", disabled: shells.every((shell) => state.foregroundStoppingIds.includes(shell.id)),
      });
    } else {
      expect(app.count(target(id, "stop-all"))).toBe(0);
    }
  }
  for (const shell of shells) {
    const stop = target(id, `shell-${shell.id}-stop`);
    if (count === 1 || state.defaultExpanded) {
      expect(app.accessibility(stop)).toMatchObject({
        role: "button", label: `Stop ${isolateInsertedText(shell.command, false)}`, disabled: state.foregroundStoppingIds.includes(shell.id),
      });
    } else {
      expect(app.count(stop)).toBe(0);
    }
  }
}

describe("BackgroundShellsStrip", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      await app.waitFor("id:fixture");
      for (const { id, sessionId, shells, images, unrelatedSessionId } of states) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        const visible = Boolean(sessionId) && (images.length > 0 || shells.some((shell) => shell.background && shell.sessionID !== unrelatedSessionId));
        expect(Boolean(expected)).toBe(visible);
        if (!visible || !expected) {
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
    const app = await openUnit(unit);
    await app.waitFor("id:fixture");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("names every visible control and excludes foreground and unrelated commands", async () => {
    const app = await openEnglish();
    for (const state of states) expectButtons(app, state, state.id);
    expect(app.texts()).toContain("subagent");
    expect(app.texts()).toContain("Generating an image");
    expect(app.texts()).toContain("hero.png");
    expect(app.texts()).toContain("splash.png");
  });

  for (const interaction of interactions) {
    test(interaction.id, async () => {
      const app = await openUnit(unit, { clock: {} }, { language: "en", only: interaction.from });
      for (const step of interaction.steps) {
        if ("press" in step && step.press !== undefined) await app.press(target(step.press));
        if ("hover" in step && step.hover !== undefined) await app.hover(target(step.hover));
        if ("key" in step && step.key !== undefined) await app.keyboard.press(step.key.toLowerCase());
        if (step.waitFor !== undefined) await app.waitFor(target(step.waitFor));
      }

      switch (interaction.id) {
        case stateId("pointer-expanded"):
        case stateId("keyboard-expanded"):
          expect(app.accessibility(target(interaction.from, "toggle"))?.expanded).toBe(true);
          expect(app.texts()).toContain("vite preview");
          expect(app.texts()).toContain("subagent");
          break;
        case stateId("pointer-collapsed"):
        case stateId("keyboard-collapsed"):
          expect(app.accessibility(target(interaction.from, "toggle"))?.expanded).toBe(false);
          expect(app.count(target(interaction.from, "list"))).toBe(0);
          break;
        case stateId("images-disclosed"):
          expect(app.accessibility(target(interaction.from, "toggle"))?.expanded).toBe(true);
          expect(app.texts()).toContain("splash.png");
          expect(app.count(target(interaction.from, "stop-all"))).toBe(0);
          break;
        case stateId("image-details"):
          expect(app.texts()).toContain("/repo/assets/hero.png");
          expect(app.texts()).toContain("openai/gpt-image-2");
          break;
        case stateId("command-details-dismissed"):
          await app.waitUntil(() => !app.shows(target(interaction.from, `shell-${interaction.from}-1-command-tooltip`)));
          break;
        case stateId("show-hint"):
        case stateId("keyboard-hint"):
          expect(app.texts()).toContain("Show running commands");
          break;
        case stateId("hide-hint"):
          expect(app.texts()).toContain("Hide running commands");
          break;
        case stateId("stop-hint"):
          expect(app.texts()).toContain("Stop this command");
          break;
        case stateId("stop-all-hint"):
          expect(app.texts()).toContain("Stop all running commands");
          break;
        case stateId("stopped-one"):
          expect(probeCount(app, `stop:${interaction.from}-child:${CHILD_SESSION_DIRECTORY}:vite preview`)).toBe(1);
          expect(probeCount(app, `shell:${interaction.from}-1:/repo/preview`)).toBe(1);
          expect(app.count(target(interaction.from))).toBe(0);
          break;
        case stateId("stopped-all"):
          expect(probeCount(app, `stop:${interaction.from}:/repo:bun run dev|bun run watch`)).toBe(1);
          expect(probeCount(app, `stop:${interaction.from}-child:${CHILD_SESSION_DIRECTORY}:vite preview`)).toBe(1);
          expect(probeCount(app, `shell:${interaction.from}-3:/repo/preview`)).toBe(1);
          expect(app.enabled(all("collapsed"))).toBe(false);
          await expect(app.press(all("collapsed"))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
          expect(probeCount(app, `stop:${interaction.from}:/repo:bun run dev|bun run watch`)).toBe(1);
          break;
        case stateId("stopped-mixed"):
          expect(probeCount(app, `stop:${interaction.from}:/repo:bun run preview`)).toBe(1);
          expect(app.texts()).toContain("cover.png");
          expect(app.enabled(shellStop("mixed"))).toBe(false);
          break;
      }
    });
  }

  test("reports elapsed time on the live clock", async () => {
    const app = await openUnit(unit, { clock: {} }, { language: "en", only: stateId("single"), liveClock: "true" });
    expect(app.texts()).toContain("1m 5s");
    await app.clock?.runFor(1000);
    expect(app.texts()).toContain("1m 6s");
  });

  test("long press opens the command preview on touch and times out", async () => {
    const id = stateId("narrow");
    const command = `shell-${id}-1-command`;
    const app = await open("../../harness/Harness.tsx", {
      platform: "ios", clock: {}, host: { params: { unit, language: "en", only: id } },
    });
    await app.longPress(target(id, command));
    await app.waitFor(target(id, `${command}-tooltip`));
    await app.clock?.runFor(1800);
    expect(app.shows(target(id, `${command}-tooltip`))).toBe(false);
  });

  test("Tab reaches Stop, and a keyboard press stops one command", async () => {
    const app = await openEnglish("expanded");
    await app.keyboard.press("tab");
    await app.keyboard.press("tab");
    await app.keyboard.press("tab");
    await app.keyboard.press("space");
    expect(probeCount(app, `stop:${stateId("expanded")}:/repo:bun run dev`)).toBe(1);
    expect(app.enabled(shellStop("expanded"))).toBe(false);
    expect(app.enabled(shellStop("expanded", 2))).toBe(true);
    expect(app.enabled(all("expanded"))).toBe(true);
  });

  test("skips commands that their foreground row is stopping", async () => {
    const app = await openEnglish("partial");
    await app.press(all("partial"));
    expect(probeCount(app, `stop:${stateId("partial")}:/repo:bun run dev`)).toBe(1);
    expect(probeCount(app, `stop:${stateId("partial")}:/repo:bun run test|bun run dev`)).toBe(0);
    expect(app.enabled(all("partial"))).toBe(false);
  });

  test("ignores disabled stops and restores Stop all when one foreground stop fails", async () => {
    const id = stateId("disabled");
    const app = await openEnglish("disabled", { releaseForeground: "true" });
    await expect(app.press(all("disabled"))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    await expect(app.press(shellStop("disabled"))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, `stop:${id}:/repo:bun run test`)).toBe(0);
    expect(probeCount(app, `stop:${id}:/repo:bun run test|bun run e2e`)).toBe(0);
    await app.press(target(id, "release"));
    expect(app.enabled(all("disabled"))).toBe(true);
    expect(app.enabled(shellStop("disabled", 2))).toBe(false);
    await app.press(all("disabled"));
    expect(probeCount(app, `stop:${id}:/repo:bun run test`)).toBe(1);
  });

  test("a failed stop reports the error and retries only the failed session", async () => {
    const id = stateId("failure");
    const app = await openEnglish("failure", { testToasts: "true" });
    await app.press(all("failure"));
    await app.waitUntil(() => app.texts().includes("Couldn't stop the command"));
    expect(app.enabled(all("failure"))).toBe(true);
    await app.press(all("failure"));
    expect(probeCount(app, `stop:${id}:/repo:bun run check`)).toBe(1);
    expect(probeCount(app, `stop:${id}-child:${CHILD_SESSION_DIRECTORY}:bun run lint`)).toBe(2);
  });
});
