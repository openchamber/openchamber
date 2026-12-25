import { describe, expect, test } from "nsh/test";
import type { OpenOptions } from "nsh/test";

import { nestedRepoResolutionRows } from "../../src/ui/nested-repo-resolution-states.states";
import interactions from "../../units/nested-repo-resolution-states/interactions.json";
import reactDark from "../../units/nested-repo-resolution-states/react.dark.layout.json";
import reactLight from "../../units/nested-repo-resolution-states/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactBox } from "../helpers/react-box";
import { expectHeightsAndFills } from "../helpers/reference-a";
import type { ReferenceNode } from "../helpers/reference-a";

const unit = "nested-repo-resolution-states";
const absent = ["unprobed", "root-repository", "resolved"];
const discovering = "Suche nach Git-Repositories...";
const failure = "Git-Repositories konnten nicht durchsucht werden";
const notRepo = "Dieses Verzeichnis ist kein Git-Repository";
const description = "Initialisieren Sie Git in diesem Verzeichnis oder öffnen Sie ein Repository.";
const retry = "Erneut versuchen";
const titleByState = {
  discovering,
  failed: failure,
  checking: "Repository wird überprüft...",
  unsupported: notRepo,
  empty: notRepo,
  initialize: notRepo,
  "protected-root": notRepo,
  narrow: notRepo,
  low: notRepo,
  rtl: failure,
};

async function openResolution(options?: Omit<OpenOptions, "host">) {
  const app = await openUnit(unit, options);
  await app.waitFor(`id:${unit}-failed-retry`);
  return app;
}

describe("NestedRepoResolutionStates", () => {
  test("renders nothing until the root is known to be outside Git and whenever the operating directory is a repository", async () => {
    const app = await openResolution();
    for (const name of absent) {
      expect(app.count(`id:${unit}-${name}-frame`)).toBe(1);
      expect(app.count(`id:${unit}-${name}`)).toBe(0);
    }
  });

  test("distinguishes discovery, failure, found repositories, unsupported discovery and an empty scan", async () => {
    const app = await openResolution();
    for (const [name, title] of Object.entries(titleByState)) {
      const state = `${unit}-${name}`;
      expect(app.accessibility(`id:${state}-title`)?.name).toBe(title);
      if (title === notRepo) expect(app.accessibility(`id:${state}-description`)?.name).toBe(description);
      else expect(app.count(`id:${state}-description`)).toBe(0);

      if (title === failure) {
        expect(app.accessibility(`id:${state}-retry`)).toMatchObject({ role: "button", name: retry, disabled: false });
      } else {
        expect(app.count(`id:${state}-retry`)).toBe(0);
      }
    }
  });

  test("only offers initialization for the eligible directory and renders the footer after it", async () => {
    const app = await openResolution();
    const initialize = `id:${unit}-initialize-initialize`;
    const footer = `id:${unit}-initialize-footer`;
    expect(app.accessibility(initialize)).toMatchObject({ role: "button", name: "Git initialisieren", disabled: false });
    expect(app.accessibility(footer)?.name).toBe("Worktree-Funktionen sind in diesem Arbeitsbereichsmodus nicht verfügbar.");
    expect(app.layout(footer)!.y).toBeGreaterThan(app.layout(initialize)!.y);
    for (const { id } of nestedRepoResolutionRows.flat()) {
      if (id !== `${unit}-initialize`) {
        expect(app.count(`id:${id}-initialize`)).toBe(0);
        expect(app.count(`id:${id}-footer`)).toBe(0);
      }
    }
  });

  for (const [scheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`matches React's frame and control heights, fills and text in ${scheme}`, async () => {
      const app = await openResolution({ colorScheme: scheme });
      const ids = nestedRepoResolutionRows.flat().map(({ id }) => `${id}-frame`);
      for (const [name, title] of Object.entries(titleByState)) {
        ids.push(`${unit}-${name}`);
        if (title === notRepo) ids.push(`${unit}-${name}-icon`);
        if (title === failure) ids.push(`${unit}-${name}-retry`, `${unit}-${name}-retry-icon`);
      }
      ids.push(`${unit}-initialize-initialize`);

      const nodes: Array<ReferenceNode & { text: string | null }> = reference.nodes;
      for (const id of ids) {
        expect(nodes.filter((node) => node.testID === id)).toHaveLength(1);
        expect(app.count(`id:${id}`)).toBe(1);
      }
      for (const name of absent) {
        expect(nodes.some((node) => node.testID === `${unit}-${name}`)).toBe(false);
      }
      expectHeightsAndFills(app, reference, ids);
      const textNodes = nodes.filter((node) => node.text !== null);
      expect(textNodes.length).toBeGreaterThan(Object.keys(titleByState).length);
      for (const node of textNodes) {
        expect({ id: node.testID, shown: app.shows(`id:${node.testID}`), text: app.accessibility(`id:${node.testID}`)?.name })
          .toEqual({ id: node.testID, shown: true, text: node.text });
        expect(app.texts()).toContain(node.text);
      }
    });

    for (const { id, from, steps } of interactions) {
      test(`${id} in ${scheme}`, async () => {
        const app = await openResolution({ colorScheme: scheme });
        const button = `id:${from}-retry`;
        for (const step of steps) {
          if ("press" in step) await app.press(`id:${step.press}`);
          else if ("hover" in step) await app.hover(`id:${step.hover}`);
          else await app.keyboard.press(step.key.toLowerCase());
        }

        if (id.endsWith("-hover") || id.endsWith("-focus")) {
          const expected = reference.nodes.find((node: ReferenceNode) => node.testID === `${from}-retry`);
          expect(expected?.states?.hover?.background).toBeTruthy();
          expectReactBox({ id: `${from}-retry`, hover: app.viewStyle(button)?.backgroundColor ?? null }, {
            id: `${from}-retry`, hover: expected?.states?.hover?.background,
          });
          expect(probeCount(app, `${from}:retry`)).toBe(0);
          return;
        }

        expect(probeCount(app, `${from}:retry`)).toBe(1);
        expect(app.accessibility(`id:${from}-title`)?.name).toBe(failure);
        expect(app.enabled(button)).toBe(true);
        const untouched = `${unit}-${from.endsWith("-rtl") ? "failed" : "rtl"}`;
        expect(probeCount(app, `${untouched}:retry`)).toBe(0);
        expect(app.accessibility(`id:${untouched}-title`)?.name).toBe(failure);
      });
    }
  }

  test("the empty state's icon gives up its height when the panel is too low, as in React", async () => {
    const app = await openResolution();
    const icon = `${unit}-low-icon`;
    const height = reactLight.nodes.find((node: ReferenceNode) => node.testID === icon)!.bounds.height;
    expect(height).toBeLessThan(24);
    expectReactBox({ id: icon, height: app.layout(`id:${icon}`)?.height }, { id: icon, height });
    expect(app.layout(`id:${unit}-empty-icon`)?.height).toBe(24);
  });
});
