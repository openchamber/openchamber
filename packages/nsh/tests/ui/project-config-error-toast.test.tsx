import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import {
  BROKEN_PROJECT,
  PROJECT_CONFIG_TOAST_UNIT,
  projectConfigErrorToastStates,
} from "../../src/ui/project-config-error-toast.states";
import interactions from "../../units/project-config-error-toast/interactions.json";
import reactDark from "../../units/project-config-error-toast/react.dark.layout.json";
import reactLight from "../../units/project-config-error-toast/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReferenceBoxes } from "../helpers/react-reference";
import type { ReferenceDump } from "../helpers/react-reference";
import { expectReactBox } from "../helpers/react-box";
import { heightAroundTexts } from "../helpers/wrapped-text";

type ToastReference = { nodes: Array<ReferenceDump["nodes"][number] & { text?: string }> };

const [base] = projectConfigErrorToastStates;
const action = `id:${base.id}-action`;
const close = `id:${base.id}-close`;
const toast = `id:${base.id}`;
const retryCalls = (app: App) => ["providers", "agents"].map((kind) => probeCount(app, `${kind}:${BROKEN_PROJECT}:projectConfigError:retry`));

function openToast(unit = PROJECT_CONFIG_TOAST_UNIT) {
  return openUnit(unit, { clock: {} });
}

async function play(app: App, interaction: (typeof interactions)[number]) {
  for (const step of interaction.steps) {
    if ("press" in step && step.press) await app.press(`id:${step.press}`);
    if ("hover" in step) await app.hover(`id:${step.hover}`);
    if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
    if ("waitFor" in step && step.waitFor) await app.waitFor(`id:${step.waitFor}`);
  }
}

describe("ProjectConfigErrorToast", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`matches React's heights, fills and text in ${scheme}`, async () => {
      const app = await openUnit(PROJECT_CONFIG_TOAST_UNIT, { colorScheme: scheme, clock: {} });
      const { nodes }: ToastReference = react;
      const toastNodes = nodes.filter(({ testID }) => testID?.startsWith(base.id) ?? false);
      expect(toastNodes.some(({ testID }) => testID === base.id)).toBe(true);
      const title = `${base.id}-title`;
      expectReferenceBoxes(app, { nodes: toastNodes }, [base.id, title]);
      // The title takes one line in React and two in the host, where every letter has one width.
      const titleHeight = app.layout(`text:${toastNodes.find(({ testID }) => testID === title)?.text}`)?.height;
      for (const id of [base.id, title]) {
        const expected = toastNodes.find(({ testID }) => testID === id)!;
        const style = app.viewStyle(`id:${id}`);
        expectReactBox({ id, height: heightAroundTexts(app.layout(`id:${id}`)?.height, [{ height: titleHeight, line: 20 }]), fill: style?.backgroundColor ?? null }, {
          id, height: expected.bounds.height - 20, fill: expected.background,
        });
        expect({ id, opacity: style?.effectiveOpacity }).toEqual({ id, opacity: Math.fround(expected.effectiveOpacity) });
      }
      for (const node of nodes) if (node.text) expect(app.texts()).toContain(node.text);
    });
  }

  test("stays until dismissed or the current project's error clears", async () => {
    const app = await openToast();
    await app.clock?.runFor(60_000);
    expect(app.count(toast)).toBe(1);
    expect(app.accessibility(toast)?.role).toBe("alert");
    expect(app.accessibility(close)?.role).toBe("button");
    expect(app.accessibility(close)?.name).toBe("Close");
    expect(app.accessibility(action)?.role).toBe("button");
    expect(app.accessibility(action)?.name).toBe("Retry");
  });

  for (const interaction of interactions) {
    test(interaction.id, async () => {
      const app = await openToast(interaction.from);
      await play(app, interaction);
      const outcome = interaction.id.slice(PROJECT_CONFIG_TOAST_UNIT.length + 1);
      switch (outcome) {
        case "retrying":
        case "keyboard-retry":
          expect(app.count(toast)).toBe(1);
          expect(app.accessibility(action)?.name).toBe("Retrying…");
          expect(retryCalls(app)).toEqual([1, 1]);
          break;
        case "retry-failed":
          expect(app.count(toast)).toBe(1);
          expect(app.accessibility(action)?.name).toBe("Retry");
          expect(retryCalls(app)).toEqual([1, 1]);
          await app.press(action);
          expect(retryCalls(app)).toEqual([2, 2]);
          break;
        case "retry-succeeded":
          expect(app.count(toast)).toBe(0);
          expect(retryCalls(app)).toEqual([1, 1]);
          break;
        case "healthy-project":
        case "close":
        case "keyboard-close":
          expect(app.count(toast)).toBe(0);
          expect(retryCalls(app)).toEqual([0, 0]);
          break;
        case "back-to-broken-project":
        case "hover-close":
          expect(app.count(toast)).toBe(1);
          expect(retryCalls(app)).toEqual([0, 0]);
          break;
        default:
          throw new Error(`Missing outcome for ${interaction.id}`);
      }
    });
  }

  for (const state of projectConfigErrorToastStates.slice(1)) {
    test(state.id, async () => {
      const app = await openToast(state.id);
      if (!state.error) {
        expect(app.count(`id:${state.id}`)).toBe(0);
        return;
      }
      await app.waitFor(`id:${state.id}-action`);
      if (state.direction === "rtl") {
        expect(app.accessibility(`id:${state.id}-action`)?.name).toBe("إعادة المحاولة");
        expect(app.accessibility(`id:${state.id}-close`)?.name).toBe("إغلاق");
      }
      if (!state.error.path) expect(app.texts()).toContain("Project config");
      const message = `id:${state.id}-message`;
      expect(app.count(message)).toBe(state.error.message ? 1 : 0);
      if (state.width < base.width) {
        expect(app.layout(message)?.height).toBe(160);
        const content = `text:${state.error.message}`;
        const top = app.layout(content)!.y;
        const action = `id:${state.id}-action`;
        const actionTop = app.layout(action)!.y;
        await app.scroll(message, 100);
        expect(app.layout(content)!.y).toBeLessThan(top);
        expect(app.layout(action)?.y).toBe(actionTop);
      }
    });
  }
});
