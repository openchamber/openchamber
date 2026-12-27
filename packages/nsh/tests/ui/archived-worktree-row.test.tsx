import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { isolateInsertedText } from "@/lib/i18n/textDirection";

import { literal } from "../helpers/selector";

import { archivedWorktreeRowStates } from "../../src/ui/archived-worktree-row.states";
import interactions from "../../units/archived-worktree-row/interactions.json";
import reactDark from "../../units/archived-worktree-row/react.dark.layout.json";
import reactLight from "../../units/archived-worktree-row/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReferenceBoxes } from "../helpers/react-reference";

const unit = "archived-worktree-row";
const base = `${unit}-base`;
const touch = `${unit}-touch`;
const deleteButton = `id:${base}-delete`;
const tooltip = `${deleteButton}-tooltip`;

type Step = { press: string } | { hover: string } | { key: string } | { waitFor: string };
const paths: { id: string; from: string; steps: Step[] }[] = interactions;
const activations = new Map([
  ["restore-enter", `${base}:onRestore`],
  ["delete-space", `${base}:onDelete`],
  ["restore-press", `${base}:onRestore`],
  ["delete-press", `${base}:onDelete`],
  ["touch-restore-press", `${touch}:onRestore`],
  ["touch-delete-press", `${touch}:onDelete`],
  ["tab-past-disabled", `${touch}:onRestore`],
  ["touch-delete-keyboard", `${touch}:onDelete`],
]);
const openTooltip = ["delete-hover", "delete-keyboard"];
const showDelete = ["row-hover", "delete-hover", "delete-keyboard", "delete-escape"];

async function play(app: App, step: Step) {
  if ("press" in step) await app.press(`id:${step.press}`);
  else if ("hover" in step) await app.hover(`id:${step.hover}`);
  else if ("key" in step) await app.keyboard.press(step.key.toLowerCase());
  else await app.waitFor(`id:${step.waitFor}`);
}

describe("ArchivedWorktreeRow", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`each state and both controls match React's height, fill, opacity and text (${scheme})`, async () => {
      const app = await openUnit(unit, { platform: "linux", colorScheme: scheme });
      await app.waitFor(`id:${base}`);
      for (const { id } of archivedWorktreeRowStates) {
        for (const testID of [id, `${id}-restore`, `${id}-delete`]) {
          expect(react.nodes.filter((node: { testID: string }) => node.testID === testID)).toHaveLength(1);
          expect(app.count(`id:${testID}`)).toBe(1);
        }
      }
      expectReferenceBoxes(app, react);
      const texts = app.texts();
      for (const node of react.nodes) if (node.text) expect(texts).toContain(node.text);
    });
  }

  test("renders the archive's title, branch, path and date with named controls", async () => {
    const app = await openUnit(unit, { platform: "linux" });
    await app.waitFor(`id:${base}`);
    for (const { id, archive, label, dateLabel, busy } of archivedWorktreeRowStates) {
      expect(app.accessibility(`id:${id}-label`)?.name ?? "").toBe(label);
      const meta = archive.branch && archive.branch !== label ? `${archive.branch} · ${dateLabel}` : dateLabel;
      expect(app.accessibility(`id:${id}-meta`)?.name).toBe(meta);
      expect(app.count(`id:${id}-spinner`)).toBe(busy ? 1 : 0);
      const spoken = isolateInsertedText(label, false);
      for (const [action, name] of [
        ["restore", `Restaurer le worktree ${spoken}`],
        ["delete", `Supprimer le worktree archivé ${spoken}`],
      ] as const) {
        const control = `id:${id}-${action}`;
        expect(app.accessibility(control)).toMatchObject({ role: "button", name, disabled: busy });
        if (busy) await expect(app.press(control)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
      }
      expect(probeCount(app, `${id}:onRestore`)).toBe(0);
      expect(probeCount(app, `${id}:onDelete`)).toBe(0);
    }
  });

  for (const { id, from, steps } of paths) {
    test(id, async () => {
      const app = await openUnit(unit, { platform: "linux", clock: {} });
      await app.waitFor(`id:${from}`);
      expect(app.viewStyle(deleteButton)?.opacity).toBe(0);
      expect(app.shows(tooltip)).toBe(false);
      for (const step of steps) await play(app, step);
      if (openTooltip.includes(id)) {
        expect(app.texts()).toContain("Supprimer définitivement");
        expect(app.accessibility(deleteButton)?.description).toBe("Supprimer définitivement");
        const anchor = app.layout(deleteButton);
        const popup = app.layout(tooltip);
        expect(anchor && popup ? anchor.y - popup.y - popup.height : null).toBe(4);
      } else {
        await app.waitUntil(() => !app.shows(tooltip));
      }
      if (showDelete.includes(id)) expect(app.viewStyle(deleteButton)?.opacity).toBe(1);
      if (id === "delete-hover-exit" || id === "tab-past-disabled") expect(app.viewStyle(deleteButton)?.opacity).toBe(0);
      expect(app.shows(`id:${touch}-delete-tooltip`)).toBe(false);
      for (const row of archivedWorktreeRowStates) {
        for (const action of ["onRestore", "onDelete"]) {
          const call = `${row.id}:${action}`;
          expect(probeCount(app, call)).toBe(activations.get(id) === call ? 1 : 0);
        }
      }
    });
  }

  test("only the desktop label shows the full path on hover", async () => {
    const app = await openUnit(unit, { platform: "linux", clock: {} });
    await app.waitFor(`id:${base}`);
    const path = "/workspace/worktrees/release";
    await app.hover(`id:${base}-label`);
    await app.waitFor(`text:${literal(path)}`);
    await app.hover(`id:${touch}-label`);
    await app.waitUntil(() => !app.texts().includes(path));
    await app.wait(600);
    expect(app.texts()).not.toContain(path);
  });

  test("holding Delete in a desktop row on a touchscreen shows its hint without deleting", async () => {
    const app = await openUnit(unit, { platform: "android", clock: {} });
    await app.waitFor(`id:${base}`);
    await app.touch([{ id: 1, actions: [{ type: "down", target: deleteButton }] }]);
    await app.clock?.runFor(600);
    await app.waitFor(tooltip);
    expect(app.texts()).toContain("Supprimer définitivement");
    await app.touch([{ id: 1, actions: [{ type: "up" }] }]);
    expect(probeCount(app, `${base}:onDelete`)).toBe(0);
    await app.waitUntil(() => !app.shows(tooltip));
    await app.press(deleteButton);
    expect(probeCount(app, `${base}:onDelete`)).toBe(1);
  });
});
