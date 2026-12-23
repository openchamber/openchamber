import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { directory, fixtureApps, longAppLabel, openInAppButtonStates, sshFailures, unit } from "../../src/ui/open-in-app-button.states";
import interactions from "../../units/open-in-app-button/interactions.json";
import reactDark from "../../units/open-in-app-button/react.dark.layout.json";
import reactLight from "../../units/open-in-app-button/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const id = (part: string) => `${unit}-${part}`;
const selector = (testID: string) => `id:${testID}`;
const base = id("base");
const pathCount = (app: App, action: string) => probeCount(app, `${action}:${directory}`);
const launchCount = (app: App, appId: string, name: string) => probeCount(app, `open:${appId}:${directory}:${name}`);
const scene = (part: string) => openUnit(unit, { clock: {} }, { state: id(part) });

async function play(app: App, part: string) {
  const interaction = interactions.find(({ id: name }) => name === id(part));
  if (!interaction) throw new Error(`Missing interaction: ${part}`);
  for (const step of interaction.steps) {
    if ("press" in step && step.press) await app.press(selector(step.press));
    if ("hover" in step && step.hover) await app.hover(selector(step.hover));
    if ("key" in step && step.key) await app.keyboard.press(step.key === "ArrowDown" ? "down" : step.key.toLowerCase());
    if (step.waitFor) await app.waitFor(selector(step.waitFor));
  }
}

async function openFromPointer(app: App, part: string) {
  await app.waitFor(selector(id(part)));
  await app.rightClick(selector(id(part)));
  await app.waitFor(selector(id(`${part}-copy`)));
}

describe("OpenInAppButton", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`the gallery matches React's button heights, fills and texts in ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      await app.waitFor(selector(base));
      for (const { id: state, scene: activeScene, foreignDisk, directory } of openInAppButtonStates) {
        if (activeScene) continue;
        expect(react.nodes.some((node: { testID: string | null }) => node.testID === `${state}-frame`)).toBe(true);
        expect(app.layout(selector(`${state}-frame`))).not.toBeNull();
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === state);
        if (foreignDisk || !directory) {
          expect(expected).toBeUndefined();
          expect(app.count(selector(state))).toBe(0);
          continue;
        }
        expect(expected).toBeDefined();
        const layout = app.layout(selector(state));
        expect(layout).not.toBeNull();
        expectReactBox({ id: expected?.testID, height: layout?.height }, { id: expected?.testID, height: expected?.bounds.height });
        expect(layout?.width).toBe(expected?.bounds.width);
        expectReactBox({ id: state, fill: app.viewStyle(selector(state))?.backgroundColor ?? null }, {
          id: state, fill: expected?.background,
        });
      }
      for (const node of react.nodes) if (node.text) expect(app.texts()).toContain(node.text);
    });
  }

  test("the labelled primary button opens only the selected app, once", async () => {
    const app = await openUnit(unit);
    await app.waitFor(selector(base));
    expect(app.accessibility(selector(base))?.role).toBe("button");
    expect(app.accessibility(selector(base))?.label).toBe(`Ouvert dans ${longAppLabel}`);
    expect(probeCount(app, `initialize:${base}`)).toBe(1);
    await play(app, "primary-press");
    expect(launchCount(app, "vscode-insiders", "Visual Studio Code - Insiders")).toBe(1);
    expect(probeCount(app, "select:vscode-insiders")).toBe(0);
    expect(app.shows(selector(id("base-copy")))).toBe(false);
  });

  test("the local project open falls back to opening its path once", async () => {
    const app = await scene("fallback");
    await app.waitFor(selector(id("fallback")));
    await app.press(selector(id("fallback")));
    await app.waitUntil(() => probeCount(app, `fallback:${directory}:Visual Studio Code - Insiders`) === 1);
    expect(launchCount(app, "vscode-insiders", "Visual Studio Code - Insiders")).toBe(1);
  });

  test("without a saved or default app, the first installed app becomes the primary action", async () => {
    const app = await scene("first-app");
    await app.waitFor(selector(id("first-app")));
    expect(app.accessibility(selector(id("first-app")))?.label).toBe("Ouvert dans VS Code");
    await play(app, "first-app-press");
    expect(launchCount(app, "vscode", "Visual Studio Code")).toBe(1);
    expect(probeCount(app, "select:vscode")).toBe(0);
  });

  test("Enter on the focused primary button opens it without opening the menu", async () => {
    const app = await scene("default-app");
    await app.waitFor(selector(id("default-app")));
    await app.keyboard.press("tab");
    await app.keyboard.press("tab");
    await app.keyboard.press("enter");
    expect(launchCount(app, "finder", "Finder")).toBe(1);
    expect(app.shows(selector(id("default-app-copy")))).toBe(false);
  });

  test("hover reveals the translated tooltip in the narrow frame", async () => {
    const app = await openUnit(unit, { clock: {} });
    await app.waitFor(selector(id("narrow")));
    await play(app, "hover-tooltip");
    expect(app.texts()).toContain(`Ouvert dans ${longAppLabel}`);
    await app.press(selector(id("narrow")));
    await app.waitFor(selector(id("narrow-tooltip")), { state: "gone" });
  });

  test("right click shows each menu action with its translated or app label", async () => {
    const app = await openUnit(unit);
    await openFromPointer(app, "base");
    for (const [part, label] of [
      ["copy", "Copier le chemin"],
      ...fixtureApps.map((app) => [`app-${app.id}`, app.label]),
      ["refresh", "Actualiser les applications"],
    ]) {
      const item = app.accessibility(selector(id(`base-${part}`)));
      expect(item?.role).toBe("menuitem");
      expect(item?.label).toBe(label);
    }
    expect(launchCount(app, "vscode-insiders", "Visual Studio Code - Insiders")).toBe(0);
  });

  test("Shift+F10 opens the menu and Escape dismisses without choosing", async () => {
    const app = await openUnit(unit);
    await app.waitFor(selector(base));
    await play(app, "dismiss-menu");
    await app.waitFor(selector(id("base-copy")), { state: "gone" });
    expect(pathCount(app, "copy")).toBe(0);
    expect(launchCount(app, "finder", "Finder")).toBe(0);
  });

  test("ArrowDown followed by Enter chooses Finder, without invoking Copy Path", async () => {
    const app = await openUnit(unit);
    await app.waitFor(selector(base));
    await play(app, "keyboard-menu");
    await app.keyboard.press("enter");
    await app.waitFor(selector(id("base-copy")), { state: "gone" });
    expect(launchCount(app, "finder", "Finder")).toBe(1);
    expect(probeCount(app, "select:finder")).toBe(1);
    expect(pathCount(app, "copy")).toBe(0);
  });

  test("choosing a row launches and remembers it once, updating the primary button", async () => {
    const app = await openUnit(unit);
    await app.waitFor(selector(base));
    await play(app, "choose");
    await app.waitFor(selector(id("base-copy")), { state: "gone" });
    expect(launchCount(app, "vscode", "Visual Studio Code")).toBe(1);
    expect(probeCount(app, "select:vscode")).toBe(1);
    expect(app.accessibility(selector(base))?.label).toBe("Ouvert dans VS Code");
  });

  test("Copy Path writes the directory once", async () => {
    const app = await openUnit(unit);
    await app.waitFor(selector(base));
    await play(app, "copy");
    expect(pathCount(app, "copy")).toBe(1);
  });

  test("a successful copy announces success and a rejected copy stays silent", async () => {
    for (const success of [true, false]) {
      const part = success ? "copy-success" : "copy-failure";
      const app = await scene(part);
      await openFromPointer(app, part);
      await app.press(selector(id(`${part}-copy`)));
      await app.waitFor(selector(id(`${part}-copy`)), { state: "gone" });
      expect(pathCount(app, "copy")).toBe(1);
      expect(app.texts().includes("Chemin copié dans le presse-papiers")).toBe(success);
    }
  });

  test("Refresh Apps requests a forced scan once; a fresh list has no refresh action", async () => {
    const app = await openUnit(unit);
    await app.waitFor(selector(base));
    await play(app, "refresh");
    expect(probeCount(app, "scan:true")).toBe(1);
    const fresh = await scene("fresh");
    await fresh.waitFor(selector(id("fresh-copy")));
    expect(fresh.shows(selector(id("fresh-refresh")))).toBe(false);
  });

  test("scanning dims the primary button every second without disabling it", async () => {
    const app = await scene("scanning");
    const trigger = selector(id("scanning"));
    const opacity = () => Math.round((app.viewStyle(trigger)?.effectiveOpacity ?? 0) * 10) / 10;
    await app.waitFor(trigger);
    await app.clock?.runFor(1500);
    expect(opacity()).toBe(0.4);
    await app.press(trigger);
    expect(launchCount(app, "vscode-insiders", "Visual Studio Code - Insiders")).toBe(1);
    await app.clock?.runFor(1000);
    expect(opacity()).toBe(1);
  });

  test("absent controls cannot launch a path, including a foreign disk", async () => {
    const gallery = await openUnit(unit);
    await gallery.waitFor(selector(base));
    for (const part of ["no-directory", "foreign-disk"]) {
      const trigger = selector(id(part));
      expect(gallery.count(trigger)).toBe(0);
    }
    for (const part of ["empty", "web", "ssh-empty"]) {
      const app = await scene(part);
      await app.waitFor(selector(id(`${part}-frame`)));
      expect(app.count(selector(id(part)))).toBe(0);
      await app.keyboard.press("tab");
      await app.keyboard.press("enter");
      expect(launchCount(app, "finder", "Finder")).toBe(0);
      expect(pathCount(app, "ssh:vscode")).toBe(0);
    }
    const fallback = await scene("default-app");
    await fallback.waitFor(selector(id("default-app")));
    expect(fallback.accessibility(selector(id("default-app")))?.label).toBe("Ouvert dans Finder");
  });

  test("an SSH menu offers only SSH editors; choosing one never falls back to a local open", async () => {
    const app = await scene("ssh");
    await app.waitFor(selector(id("ssh-app-vscode")));
    expect(app.accessibility(selector(id("ssh")))?.label).toBe("Ouvert dans VS Code");
    expect(app.shows(selector(id("ssh-app-finder")))).toBe(false);
    expect(app.shows(selector(id("ssh-app-terminal")))).toBe(false);
    await app.press(selector(id("ssh-app-zed")));
    expect(pathCount(app, "ssh:zed")).toBe(1);
    expect(probeCount(app, "select:zed")).toBe(1);
    expect(launchCount(app, "zed", "Zed")).toBe(0);
    expect(probeCount(app, `fallback:${directory}:Zed`)).toBe(0);
  });

  const sshMessages = [
    "Impossible d'ouvrir VS Code.",
    "Cette fenêtre est passée à une autre machine",
    "ProxyJump, ProxyCommand",
    "Impossible de lire les réglages SSH",
    "VS Code ne peut pas ouvrir ce projet via SSH.",
  ];
  for (const [index, reason] of sshFailures.entries()) {
    test(`an SSH ${reason} refusal has its own message and no local fallback`, async () => {
      const app = await scene(`ssh-${reason}`);
      const trigger = selector(id(`ssh-${reason}`));
      await app.waitFor(trigger);
      await app.press(trigger);
      await app.waitUntil(() => app.texts().some((text) => text.includes(sshMessages[index])));
      expect(pathCount(app, "ssh:vscode")).toBe(1);
      expect(launchCount(app, "vscode", "Visual Studio Code")).toBe(0);
      expect(probeCount(app, `fallback:${directory}:Visual Studio Code`)).toBe(0);
    });
  }
});
