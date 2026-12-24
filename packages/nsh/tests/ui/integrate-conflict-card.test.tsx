import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { integrateConflictCardStates, machineRoot } from "../../src/ui/integrate-conflict-card.states";
import interactions from "../../units/integrate-conflict-card/interactions.json";
import reactDark from "../../units/integrate-conflict-card/react.dark.layout.json";
import reactLight from "../../units/integrate-conflict-card/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { heightAroundTexts } from "../helpers/wrapped-text";

const unit = "integrate-conflict-card";
const base = `${unit}-base`;
const narrow = `${unit}-narrow`;
const currentTooltip = `id:${base}-current-tooltip`;

async function play(app: App, id: string) {
  const interaction = interactions.find((item) => item.id === `${unit}-${id}`);
  if (!interaction) throw new Error(`Unknown interaction: ${id}`);
  for (const step of interaction.steps) {
    if ("hover" in step && step.hover) await app.hover(`id:${step.hover}`);
    else if ("press" in step) await app.press(`id:${step.press}`);
    else if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
    else if ("waitFor" in step && step.waitFor) await app.waitFor(`id:${step.waitFor}`);
  }
}

describe("IntegrateConflictCard", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      for (const { id } of integrateConflictCardStates) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) {
          expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
          continue;
        }
        const message = `${id}-message`;
        const reactMessage = react.nodes.find((node: { testID: string | null }) => node.testID === message);
        const around = (height: number | undefined, text: number | undefined) =>
          id === narrow ? heightAroundTexts(height, [{ height: text, line: 18 }]) : height;
        expectReactBox({
          id,
          height: around(app.layout(`id:${id}`)?.height, id === narrow ? app.layout(`id:${message}`)?.height : undefined),
          fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null,
        }, { id, height: around(expected.bounds.height, reactMessage?.bounds.height), fill: expected.background });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit(unit);
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("exposes the names and disabled states of the available actions", async () => {
    const app = await openUnit(unit);
    for (const { id, conflict, acting } of integrateConflictCardStates) {
      const finished = Boolean(conflict.state.finish);
      const resolving = !finished && conflict.details.unmergedFiles.length > 0;
      const buttons = [
        { part: "abort", name: "Abort", shown: !finished, disabled: acting === true },
        { part: "current", name: "Current session", shown: resolving, disabled: false },
        { part: "new", name: "New session", shown: resolving, disabled: false },
        { part: "continue", name: "Continue", shown: true, disabled: acting === true },
      ];
      for (const { part, name, shown, disabled } of buttons) {
        const selector = `id:${id}-${part}`;
        if (shown) expect(app.accessibility(selector)).toMatchObject({ role: "button", name, disabled });
        else expect(app.count(selector)).toBe(0);
      }
    }

    for (const action of ["abort", "continue"]) {
      const busy = `${unit}-acting`;
      await expect(app.press(`id:${busy}-${action}`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
      expect(probeCount(app, `${busy}:${action}`)).toBe(0);
    }
  });

  test("aborts and continues once per press, then reports settlement and refresh", async () => {
    const app = await openUnit(unit);
    for (const action of ["abort", "continue"]) {
      await app.press(`id:${base}-${action}`);
      expect(probeCount(app, `${base}:${action}`)).toBe(1);
    }
    expect(probeCount(app, `${base}:onSettled`)).toBe(2);
    expect(probeCount(app, `${base}:onActed`)).toBe(2);
  });

  test("Tab and Enter activate the first action once", async () => {
    const app = await openUnit(unit);
    await play(app, "abort-by-keyboard");
    expect(probeCount(app, `${base}:abort`)).toBe(1);
    expect(probeCount(app, `${base}:onActed`)).toBe(1);
  });

  test("keyboard focus shows the action tooltip", async () => {
    const app = await openUnit(unit, { clock: {} });
    await play(app, "keyboard-focus");
    expect(app.texts()).toContain("Stop and undo this operation");
  });

  test("hover shows the resolution tooltip and Escape dismisses it", async () => {
    const app = await openUnit(unit, { clock: {} });
    expect(app.shows(currentTooltip)).toBe(false);
    await play(app, "hover");
    expect(app.texts()).toContain("Resolve conflicts in the current session");

    const dismiss = await openUnit(unit, { clock: {} });
    await play(dismiss, "tooltip-dismissed");
    await dismiss.waitUntil(() => !dismiss.shows(currentTooltip));
  });

  test("replaces current input and adds synthetic conflict context once", async () => {
    const app = await openUnit(unit);
    await app.press(`id:${base}-current`);
    await app.waitUntil(() => app.storage()[`${base}:parts`] !== undefined);
    expect(probeCount(app, `${base}:input:replace`)).toBe(1);
    expect(probeCount(app, `${base}:parts`)).toBe(1);
    expect(probeCount(app, `${base}:draft`)).toBe(0);
    expect(app.storage()[`${base}:prompt`]).toBe("Resolve c41f9de2788 on main.");
  });

  test("opens a draft on the machine with machine-local paths in the conflict prompt", async () => {
    const app = await openUnit(unit);
    await play(app, "no-active-session");
    await app.waitUntil(() => app.storage()[`${base}:draft`] !== undefined);
    const repoRoot = `${machineRoot}/home/dev/project`;
    expect(probeCount(app, `${base}:draft`)).toBe(1);
    expect(probeCount(app, `${base}:conflicts:${repoRoot}`)).toBe(1);
    expect(probeCount(app, `${base}:prompts:${repoRoot}`)).toBe(1);

    const draft: {
      directoryOverride: string;
      preserveDirectoryOverride: boolean;
      syntheticParts: Array<{ text: string; synthetic: boolean }>;
    } = JSON.parse(app.storage()[`${base}:draft`]);
    expect(draft).toMatchObject({
      directoryOverride: `${machineRoot}/home/dev/integrate`,
      preserveDirectoryOverride: true,
      syntheticParts: [
        { text: "Repo root: /home/dev/project\nTemp target worktree: /home/dev/integrate", synthetic: true },
        { synthetic: true },
      ],
    });
    expect(draft.syntheticParts[1]?.text).toContain('"repoRoot": "/home/dev/project"');
    expect(draft.syntheticParts[1]?.text).toContain('"tempWorktreePath": "/home/dev/integrate"');
    expect(draft.syntheticParts[0]?.text).not.toContain("/nodes/");
    const current = `id:${base}-current`;
    expect(app.accessibility(current)).toMatchObject({ role: "button", name: "Current session", disabled: true });
    await expect(app.press(current)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, `${base}:input:replace`)).toBe(0);
  });
});
