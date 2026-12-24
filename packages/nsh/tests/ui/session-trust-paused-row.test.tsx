import { describe, expect, test } from "nsh/test";

import { sessionTrustPausedRowStates } from "../../src/ui/session-trust-paused-row.states";
import interactions from "../../units/session-trust-paused-row/interactions.json";
import reactDark from "../../units/session-trust-paused-row/react.dark.layout.json";
import reactLight from "../../units/session-trust-paused-row/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactBox } from "../helpers/react-box";
import { expectHeightsAndFills } from "../helpers/reference-a";

const unit = "session-trust-paused-row";
const [base, narrow, root, rtl, windows, drive, empty] = sessionTrustPausedRowStates;
const resumeProbe = (state: typeof base) => `resume:${state.id}:${state.props.directory}`;
const scenarios: readonly {
  id: string;
  from: string;
  steps: readonly { press?: string; hover?: string; key?: string; waitFor?: string }[];
}[] = interactions;

describe("SessionTrustPausedRow", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`matches React's height, fill, and text in ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      await app.waitFor(`id:${base.id}-action`);
      expectHeightsAndFills(app, react);
      for (const { id } of sessionTrustPausedRowStates) {
        expect(app.layout(`id:${id}`)).not.toBeNull();
        expect(react.nodes.some((node: { testID: string | null }) => node.testID === id)).toBe(true);
      }
      for (const expected of react.nodes) {
        if (expected.text) expect(app.accessibility(`id:${expected.testID}`)?.name).toBe(expected.text);
      }
    });
  }

  for (const { id, from, steps } of scenarios) {
    test(id, async () => {
      const app = await openUnit(unit, { platform: "linux", colorScheme: "light" });
      const action = `id:${base.id}-action`;
      await app.waitFor(action);
      const restingFill = app.viewStyle(action)?.backgroundColor ?? null;
      for (const step of steps) {
        if (step.press) await app.press(`id:${step.press}`);
        if (step.hover) await app.hover(`id:${step.hover}`);
        if (step.key) await app.keyboard.press(step.key.toLowerCase());
        if (step.waitFor) await app.waitFor(`id:${step.waitFor}`);
      }
      for (const state of sessionTrustPausedRowStates) {
        expect(probeCount(app, resumeProbe(state))).toBe(state.id === from && steps.some((step) => step.waitFor) ? 1 : 0);
      }
      if (id.endsWith("-focused")) expect(app.viewStyle(action)?.backgroundColor ?? null).not.toBe(restingFill);
      if (id.endsWith("-hovered")) {
        const expected = reactLight.nodes.find((node: { testID: string }) => node.testID === `${base.id}-action`);
        if (!expected?.text) throw new Error("Missing review action text in the React reference");
        expectReactBox({ id: `${base.id}-action`, hover: app.viewStyle(action)?.backgroundColor ?? null }, {
          id: `${base.id}-action`, hover: expected.states.hover.background,
        });
        expect(app.spanStyle(`${action} >> text:${expected.text}`).color).toBe(expected.states.hover.color);
      }
    });
  }

  test("exposes each review action by name and keeps the warning icon decorative", async () => {
    const app = await openUnit(unit, {}, { locale: "en" });
    for (const { id } of sessionTrustPausedRowStates) {
      expect(app.accessibility(`id:${id}`)?.role).toBe("group");
      expect(app.accessibility(`id:${id}-icon`)).toBeNull();
      expect(app.accessibility(`id:${id}-action`)).toMatchObject({ role: "button", name: "Review and trust" });
      expect(app.enabled(`id:${id}-action`)).toBe(true);
    }
    expect(app.accessibility(`id:${narrow.id}-text`)?.name).toContain("a-long-project-directory-with-several-parts until");
    expect(app.accessibility(`id:${root.id}-text`)?.name).toContain("in / until");
    expect(app.accessibility(`id:${windows.id}-text`)?.name).toContain("in c:\\projects\\Archive\\ until");
    expect(app.accessibility(`id:${drive.id}-text`)?.name).toContain("in c:\\ until");
    expect(app.accessibility(`id:${empty.id}-text`)?.name).toContain("in / until");
    expect(app.layout(`id:${rtl.id}-icon`)!.x).toBeGreaterThan(app.layout(`id:${rtl.id}-action`)!.x);
  });

  test("Space activates review and passes the unmodified directory", async () => {
    const app = await openUnit(unit, { platform: "linux" }, { locale: "en" });
    await app.keyboard.press("tab");
    await app.keyboard.press("tab");
    await app.keyboard.press("space");
    await app.waitFor(`id:${narrow.id}-requested`);
    expect(probeCount(app, resumeProbe(narrow))).toBe(1);
    expect(probeCount(app, resumeProbe(base))).toBe(0);
  });

  test("shows the full path on hover when the row text is truncated", async () => {
    const app = await openUnit(unit, { platform: "linux", clock: {} }, { locale: "en" });
    await app.hover(`id:${narrow.id}-text`);
    await app.waitUntil(() => app.texts().includes(narrow.props.directory));
    await app.hover(`id:${narrow.id}-action`);
    await app.waitUntil(() => !app.texts().includes(narrow.props.directory));
  });

  test("a press without a host callback leaves the folder paused", async () => {
    const app = await openUnit(unit, {}, { locale: "en", withoutResume: "true" });
    await app.press(`id:${base.id}-action`);
    expect(app.shows(`id:${base.id}`)).toBe(true);
    expect(app.shows(`id:${base.id}-requested`)).toBe(false);
    expect(probeCount(app, resumeProbe(base))).toBe(0);
  });
});
