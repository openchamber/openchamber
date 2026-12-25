import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactTexts } from "../helpers/react-text";

import { permissionCardStates } from "../../src/ui/permission-card.states";
import reactDark from "../../units/permission-card/react.dark.layout.json";
import reactLight from "../../units/permission-card/react.light.layout.json";
import { openUnit, pressDisabled, probeCount } from "../helpers/open-unit";

const states = [...permissionCardStates];

describe("PermissionCard", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("permission-card", { colorScheme: scheme });
      let compared = 0;
      for (const { id } of states) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) {
          expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
          continue;
        }
        compared += 1;
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
      expect(compared).toBe(states.length);
    });
  }

  for (const { width, height } of [{ width: 1024, height: 36 }, { width: 1025, height: 26 }]) {
    test(`touch at ${width} px gives the answers React's height`, async () => {
      const app = await openUnit("permission-card", { platform: "ios", width, height: 900 });
      expect(app.layout(`id:${states[0].id}-actions-once`)?.height).toBe(height);
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("permission-card");
    expectReactTexts(app, reactLight.nodes);
  });

  test("a shell request shows its description, working directory, timeout and command", async () => {
    const app = await openUnit("permission-card");
    const texts = app.texts();
    expect(texts).toContain("Show working tree changes");
    expect(texts).toContain("/repo");
    expect(app.shows("id:permission-card-bash-content-command")).toBe(true);
    expect(app.shows("id:permission-card-bash-content-timeout")).toBe(true);
  });

  test("an external directory names the folder and the file that triggered it", async () => {
    const app = await openUnit("permission-card");
    const target = "id:permission-card-external-content-target-0";
    expect(app.texts()).toContain("/home/me/.config/app/themes/jade.json");
    const folder = app.spanStyle(`${target} >> text:/home/me/.config/app/themes/`)?.color;
    const file = app.spanStyle(`${target} >> text:jade.json`)?.color;
    expect(folder).toBeTruthy();
    expect(file).toBeTruthy();
    expect(file).not.toBe(folder);
  });

  test("a held request shows the safety net with its kind instead of the message", async () => {
    const app = await openUnit("permission-card");
    expect(app.shows("id:permission-card-held-content-held")).toBe(true);
    expect(app.count("id:permission-card-held-content-message")).toBe(0);
    expect(app.shows("id:permission-card-message-content-message")).toBe(true);
  });

  test("unexplained metadata hides behind 'Show details', which opens on a press", async () => {
    const app = await openUnit("permission-card");
    const toggle = "id:permission-card-generic-content-details-toggle";
    expect(app.accessibility(toggle)?.expanded).toBe(false);
    await app.press(toggle);
    expect(app.accessibility(toggle)?.expanded).toBe(true);
    expect(app.texts().some((text) => text.includes('"query": 1'))).toBe(true);
  });

  test("edit previews replace the target list", async () => {
    const app = await openUnit("permission-card");
    expect(app.shows("id:permission-card-edit-content-previews")).toBe(true);
    expect(app.count("id:permission-card-edit-content-target-0")).toBe(0);
  });

  test("allowing once from the card hides it and reports the reply once", async () => {
    const app = await openUnit("permission-card");
    await app.press("id:permission-card-read-actions-once");
    expect(probeCount(app, "response:permission-card-read:once")).toBe(1);
    expect(app.count("id:permission-card-read")).toBe(0);
  });
});

describe("PermissionActions", () => {
  test("denying from the card sends the typed reason, trimmed", async () => {
    const app = await openUnit("permission-card");
    await app.press("id:permission-card-bash-actions-add-note");
    await app.type("id:permission-card-bash-actions-note-field", " Use a branch ");
    await app.press("id:permission-card-bash-actions-deny");
    expect(probeCount(app, "response:permission-card-bash:reject:Use a branch")).toBe(1);
  });

  test("inline: allow once, always and deny each reply once with their value", async () => {
    const app = await openUnit("permission-card");
    for (const [name, reply] of [["once", "once"], ["always", "always"], ["deny", "reject"]] as const) {
      expect(app.accessibility(`id:permission-card-inline-${name}`)?.role).toBe("button");
      await app.press(`id:permission-card-inline-${name}`);
      expect(probeCount(app, `respond:permission-card-inline:${reply}`)).toBe(1);
    }
  });

  test("dock: deny, always and allow once each reply once", async () => {
    const app = await openUnit("permission-card");
    for (const [name, reply] of [["deny", "reject"], ["always", "always"], ["once", "once"]] as const) {
      await app.press(`id:permission-card-dock-${name}`);
      expect(probeCount(app, `respond:permission-card-dock:${reply}`)).toBe(1);
    }
  });

  test("always shows only when the request can be saved", async () => {
    const app = await openUnit("permission-card");
    expect(app.count("id:permission-card-inline-no-save-always")).toBe(0);
    expect(app.count("id:permission-card-dock-no-save-always")).toBe(0);
  });

  test("the always label names the first two patterns and elides the rest", async () => {
    const app = await openUnit("permission-card");
    expect(app.texts().some((text) => text.includes("/repo/a/*, /repo/b/*..."))).toBe(true);
    expect(app.texts().some((text) => text.includes("git status *"))).toBe(true);
    expect(app.texts()).toContain("Always allow");
  });

  test("while responding every button is disabled and a press does nothing", async () => {
    const app = await openUnit("permission-card");
    for (const id of ["permission-card-inline-responding", "permission-card-dock-responding"]) {
      for (const name of ["once", "always", "deny"]) {
        expect(app.enabled(`id:${id}-${name}`)).toBe(false);
        await pressDisabled(app, `id:${id}-${name}`);
      }
      expect(probeCount(app, `respond:${id}:once`) + probeCount(app, `respond:${id}:always`) + probeCount(app, `respond:${id}:reject`)).toBe(0);
    }
    expect(app.shows("id:permission-card-inline-responding-responding")).toBe(true);
  });

  test("offline: the reconnect note shows and the buttons do nothing", async () => {
    const app = await openUnit("permission-card-offline");
    expect(app.shows("id:permission-card-offline-inline-offline")).toBe(true);
    expect(app.shows("id:permission-card-offline-dock-offline")).toBe(true);
    await pressDisabled(app, "id:permission-card-offline-inline-once");
    expect(app.enabled("id:permission-card-offline-dock-deny")).toBe(false);
    expect(probeCount(app, "respond:permission-card-offline-inline:once")).toBe(0);
  });

  test("shortcut hints show their keys; always shows one only without save patterns", async () => {
    const app = await openUnit("permission-card-shortcuts");
    expect(app.shows("id:permission-card-shortcuts-inline-once-shortcut")).toBe(true);
    expect(app.shows("id:permission-card-shortcuts-inline-always-shortcut")).toBe(true);
    expect(app.shows("id:permission-card-shortcuts-dock-deny-shortcut")).toBe(true);
    expect(app.count("id:permission-card-shortcuts-patterns-always-shortcut")).toBe(0);
    expect(app.texts()).toContain("Y");
  });
});
