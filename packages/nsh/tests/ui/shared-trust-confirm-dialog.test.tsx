import { describe, expect, test } from "nsh/test";

import { SHARED_TRUST_OPEN, SHARED_TRUST_UNIT, sharedTrustConfirmDialogStates, sharedTrustState } from "../../src/ui/shared-trust-confirm-dialog.states";
import interactions from "../../units/shared-trust-confirm-dialog/interactions.json";
import reactDark from "../../units/shared-trust-confirm-dialog/react.dark.layout.json";
import reactLight from "../../units/shared-trust-confirm-dialog/react.light.layout.json";
import { oneLayer } from "../helpers/focus-layer";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactBox } from "../helpers/react-box";
import type { ReferenceNode } from "../helpers/reference-a";

type CapturedNode = ReferenceNode & { text?: string | null };

const references = { light: reactLight, dark: reactDark };
const base = `${SHARED_TRUST_UNIT}-base`;
const layered = `${SHARED_TRUST_UNIT}-layered`;
const title = "Run the commands stored in this repository?";
const choices = ["cancel", "skip", "trust"] as const;
const outcomes = new Map<string, (typeof choices)[number]>([
  ["skip-press", "skip"],
  ["trust-press", "trust"],
  ["worktree-escape", "cancel"],
  ["space-escape", "skip"],
  ["safe-initial-focus", "skip"],
  ["keyboard-trust", "trust"],
  ["return-to-sheet", "skip"],
]);

const openState = (id: string, colorScheme: "light" | "dark" = "light") => {
  const { width, height } = sharedTrustState(id);
  return openUnit(id, { width, height, colorScheme });
};

describe("SharedTrustConfirmDialog", () => {
  for (const scheme of ["light", "dark"] as const) {
    test(`matches the captured React heights, fills and text in ${scheme}`, async () => {
      const reference: { nodes: CapturedNode[] } = references[scheme];
      for (const state of sharedTrustConfirmDialogStates) {
        const nodes = reference.nodes.filter((node) => node.testID === state.id || node.testID.startsWith(`${state.id}-`));
        if (nodes.length === 0 && state.id !== base) continue;
        const app = await openState(state.id, scheme);
        if (state.id === base) expect(nodes.map((node) => node.testID)).toContain(base);
        if (state.behindWorktreeSheet) await app.press(`id:${SHARED_TRUST_OPEN}`);
        await app.waitFor(`id:${state.id}`);
        const texts = app.texts().join("");
        for (const node of nodes) {
          const selector = `id:${node.testID}`;
          const height = app.layout(selector)?.height;
          // The browser makes a line with a monospace command a pixel taller than its line height.
          const commands = node.testID === base || node.testID.startsWith(`${base}-actions`) && node.testID !== `${base}-actions-caption`;
          // React's reference has the keyboard focus on this button, and with it the focus fill.
          const focused = node.testID === `${base}-skip`;
          expectReactBox({ id: node.testID, height, fill: focused ? node.background : app.viewStyle(selector)?.backgroundColor ?? null }, {
            id: node.testID, height: node.bounds.height, fill: node.background,
          }, commands ? 3 : 1);
          if (node.text && node.testID !== state.id) expect(texts).toContain(node.text);
        }
      }
    });

    for (const interaction of interactions) {
      test(`${interaction.id} in ${scheme}`, async () => {
        const app = await openState(interaction.from, scheme);
        const start = interaction.from === layered ? SHARED_TRUST_OPEN : interaction.from;
        await app.waitFor(`id:${start}`);
        for (const step of interaction.steps) {
          if ("press" in step && step.press) await app.press(`id:${step.press}`);
          if ("hover" in step) {
            const node = references[scheme].nodes.find(({ testID }) => testID === step.hover);
            await app.hover(`id:${step.hover}`);
            const hover = node?.states?.hover?.background;
            expectReactBox({ id: step.hover, hover: app.viewStyle(`id:${step.hover}`)?.backgroundColor ?? null }, {
              id: step.hover, hover: step.hover?.endsWith("-skip") ? oneLayer(hover) : hover ?? null,
            });
          }
          if ("key" in step) await app.keyboard.press(step.key.toLowerCase());
          if ("waitFor" in step && step.waitFor) await app.waitFor(`id:${step.waitFor}`);
        }
        const name = interaction.id.slice(SHARED_TRUST_UNIT.length + 1);
        const choice = outcomes.get(name);
        if (choice) {
          await app.waitFor(`id:${interaction.from}`, { state: "gone" });
          if (interaction.from !== layered) await app.keyboard.press("escape");
        }
        for (const candidate of choices) {
          expect(probeCount(app, `shared-trust:${candidate}`)).toBe(candidate === choice ? 1 : 0);
        }
        if (interaction.from === layered) {
          if (choice) {
            await app.keyboard.press("enter");
            await app.waitFor(`id:${layered}`);
          }
          expect(app.accessibility(`label:${title}`)?.role).toBe("dialog");
          expect(probeCount(app, "worktree:close")).toBe(0);
          await app.keyboard.press("escape");
          await app.waitFor(`id:${layered}`, { state: "gone" });
          expect(probeCount(app, "shared-trust:cancel")).toBe(1);
          expect(probeCount(app, "worktree:close")).toBe(0);
          expect(app.shows(`id:${SHARED_TRUST_OPEN}`)).toBe(true);
        }
      });
    }
  }

  test("announces the active dialog and labels all three controls", async () => {
    const app = await openState(base);
    const dialog = app.accessibility("role:dialog");
    expect(dialog?.name).toBe(title);
    expect(dialog?.description).toContain("on this machine");
    for (const [selector, name] of [
      [`id:${base}-skip`, "Not this time"],
      [`id:${base}-trust`, "Trust and run"],
      ["label:Close", "Close"],
    ]) {
      const control = app.accessibility(selector);
      expect({ role: control?.role, name: control?.name }).toEqual({ role: "button", name });
    }
  });

  test("names the isolated space instead of this machine when the request targets it", async () => {
    const app = await openState(`${SHARED_TRUST_UNIT}-space`);
    const description = app.accessibility("role:dialog")?.description;
    expect(description).toContain("run in the isolated space");
    expect(description).not.toContain("on this machine");
  });

  test("lists each shared item without including personal setup commands", async () => {
    const app = await openState(base);
    const texts = app.texts().join("\n");
    for (const command of ["bun install", "bun run prepare", "bun run clean", "bun run reset", "bun run build", "bun run preview"]) {
      expect(texts).toContain(command);
    }
    expect(texts).not.toContain("cp .env.example .env");
  });

  for (const dismiss of ["close", "backdrop"] as const) {
    test(`${dismiss} cancels a worktree request without choosing skip or trust`, async () => {
      const app = await openState(base);
      if (dismiss === "close") await app.press("label:Close");
      else await app.press(`id:${base}-backdrop`, { position: { x: 8, y: 8 } });
      await app.waitFor(`id:${base}`, { state: "gone" });
      expect(probeCount(app, "shared-trust:cancel")).toBe(1);
      expect(probeCount(app, "shared-trust:skip")).toBe(0);
      expect(probeCount(app, "shared-trust:trust")).toBe(0);
    });
  }

  test("without a request there are no active controls or decisions", async () => {
    const app = await openState(`${SHARED_TRUST_UNIT}-closed`);
    expect(app.count("role:button")).toBe(0);
    await app.keyboard.press("enter");
    await app.keyboard.press("escape");
    for (const choice of choices) expect(probeCount(app, `shared-trust:${choice}`)).toBe(0);
  });

  test("an empty request omits every list and still allows a decision", async () => {
    const id = `${SHARED_TRUST_UNIT}-empty`;
    const app = await openState(id);
    for (const group of ["setup", "teardown", "actions"]) expect(app.count(`id:${id}-${group}`)).toBe(0);
    await app.press(`id:${id}-skip`);
    expect(probeCount(app, "shared-trust:skip")).toBe(1);
  });

  test("the translated RTL prompt keeps shell commands intact", async () => {
    const id = `${SHARED_TRUST_UNIT}-rtl`;
    const app = await openState(id);
    await app.waitFor(`id:${id}-skip`);
    expect(app.accessibility(`id:${id}-skip`)?.name).toBe("ليس هذه المرة");
    expect(app.texts()).toContain("bun install");
  });
});
