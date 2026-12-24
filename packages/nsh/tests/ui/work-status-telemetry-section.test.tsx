import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactTexts } from "../helpers/react-text";

import { TELEMETRY_LIVE_ID, telemetryRowKeys, workStatusTelemetrySectionStates } from "../../src/ui/work-status-telemetry-section.states";
import reactDark from "../../units/work-status-telemetry-section/react.dark.layout.json";
import reactLight from "../../units/work-status-telemetry-section/react.light.layout.json";
import { headless, openUnit, probeCount } from "../helpers/open-unit";

const states = [...workStatusTelemetrySectionStates];
const rowIDs = states.flatMap(({ id, props }) => telemetryRowKeys(props.stats).map((key) => `${id}-${key}`));

describe("WorkStatusTelemetrySection", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("work-status-telemetry-section", { colorScheme: scheme });
      for (const state of states) {
        const id = `${state.id}-frame`;
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        expect(expected?.bounds.width).toBe(state.width);
        // A frame around a section that draws nothing has no height, and NSH lays out no box for it.
        expect(app.layout(`id:${id}`)?.width).toBe(expected?.bounds.height === 0 ? undefined : state.width);
      }
      for (const id of [...states.filter((state) => state.sessionId).map((state) => state.id), ...rowIDs]) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) throw new Error(`Missing React layout for ${id}`);
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("work-status-telemetry-section");
    expectReactTexts(app, reactLight.nodes);
  });

  test("a free turn shows response speed and time in its heading, and its actual token values", async () => {
    const app = await openUnit("work-status-telemetry-section");
    const section = "id:work-status-telemetry-section-free";
    expect(app.count(`${section} >> text:Turn stats`)).toBe(1);
    expect(app.count(`${section} >> text:~10 tok/s · 6.0s`)).toBe(1);
    expect(app.count(`${section} >> text:~6 tok/s`)).toBe(1);
    expect(app.count(`${section} >> text:100 ↑ · 30 ↓`)).toBe(1);
    expect(app.count(`${section} >> text:29%`)).toBe(1);
    expect(app.count(`${section} >> text:$0`)).toBe(1);
    expect(app.count("id:work-status-telemetry-section-free-steps")).toBe(0);
    expect(app.count("id:work-status-telemetry-section-free-first-output")).toBe(0);
  });

  test("a paid turn shows time and cost in its heading, and the step count of a turn with several steps", async () => {
    const app = await openUnit("work-status-telemetry-section");
    const section = "id:work-status-telemetry-section-base";
    expect(app.count(`${section} >> text:9.0s · $0.022`)).toBe(1);
    expect(app.count(`${section} >> text:~107 tok/s`)).toBe(1);
    expect(app.count(`${section} >> text:1.5K ↑ · 450 ↓`)).toBe(1);
    expect(app.count("id:work-status-telemetry-section-base-steps >> text:2")).toBe(1);
    expect(app.count("id:work-status-telemetry-section-base-first-output >> text:0.4s")).toBe(1);
  });

  test("while the session works, the previous complete turn is shown and named", async () => {
    const app = await openUnit("work-status-telemetry-section");
    expect(app.count("id:work-status-telemetry-section-previous >> text:Previous turn · 6.0s · $0.01")).toBe(1);
    expect(app.count("id:work-status-telemetry-section-previous-elapsed >> text:6.0s")).toBe(1);
  });

  test("without a completed turn the section shows only its title", async () => {
    const app = await openUnit("work-status-telemetry-section");
    expect(app.count("id:work-status-telemetry-section-no-stats >> text:Turn stats")).toBe(1);
    expect(app.count("id:work-status-telemetry-section-no-stats >> text:Elapsed")).toBe(0);
    expect(app.count("id:work-status-telemetry-section-no-stats >> text:Whole turn")).toBe(0);
  });

  test("without a session nothing is drawn and the section reports itself absent", async () => {
    const app = await openUnit("work-status-telemetry-section");
    expect(app.count("id:work-status-telemetry-section-no-session")).toBe(0);
    expect(probeCount(app, "work-status-telemetry-section-no-session:presence:telemetry:false")).toBe(1);
    expect(probeCount(app, "work-status-telemetry-section-no-session:presence:telemetry:true")).toBe(0);
    expect(probeCount(app, "work-status-telemetry-section-base:presence:telemetry:true")).toBe(1);
  });

  test("each row is a focus stop that explains its figure", async () => {
    const app = await openUnit("work-status-telemetry-section");
    await app.hover("id:work-status-telemetry-section-base-elapsed");
    await app.waitFor("text:Wall-clock time from the first user message to the final assistant response. Includes model waiting, tool execution, compaction, and other gaps.");
  });

  test("the whole-turn speed is never substituted for missing response speed", async () => {
    const app = await openUnit("work-status-telemetry-section");
    const section = "id:work-status-telemetry-section-sparse";
    expect(app.count(`${section} >> text:~6 tok/s`)).toBe(1);
    expect(app.count(`${section} >> text:~6 tok/s · 6.0s`)).toBe(0);
    expect(app.count(`${section} >> text:6.0s`)).toBe(2);
    expect(app.count("id:work-status-telemetry-section-sparse-response")).toBe(0);
    expect(app.count("id:work-status-telemetry-section-unknown-speed")).toBe(0);
  });

  test("a folded heading reacts to authoritative stats, busy and retry, corrections and scope changes", async () => {
    const app = await openUnit(TELEMETRY_LIVE_ID);
    const heading = `id:${TELEMETRY_LIVE_ID}-toggle`;
    const step = (next: string) => app.press(`id:telemetry-${next}`);
    const response = `id:${TELEMETRY_LIVE_ID}-response`;
    expect(app.accessibility(heading)?.role).toBe("button");
    expect(app.accessibility(heading)?.expanded).toBe(false);
    expect(app.count(response)).toBe(0);
    await step("ready");
    await app.waitFor("text:~10 tok/s · 6.0s");
    expect(app.count(response)).toBe(0);
    for (const status of ["busy", "retry"]) {
      await step(status);
      await app.waitFor("text:Previous turn · ~10 tok/s · 6.0s");
      expect(app.count(response)).toBe(0);
    }
    await step("corrected");
    await app.waitFor("text:~20 tok/s · 6.0s");
    await app.press(heading);
    expect(app.accessibility(heading)?.expanded).toBe(true);
    expect(app.count(`${response} >> text:~20 tok/s`)).toBe(1);
    for (const status of ["invalidated", "empty", "other-session", "other-directory", "waiting"]) {
      await step(status);
      expect(app.count(response)).toBe(0);
      expect(app.texts()).not.toContain("~20 tok/s · 6.0s");
      expect(app.accessibility(heading)?.expanded).toBe(true);
      await step("corrected");
      await app.waitFor(`${response} >> text:~20 tok/s`);
    }
  });

  test("keyboard focus after the heading exposes the response explanation", async () => {
    const app = await openUnit("work-status-telemetry-section");
    if (headless(app)) return;
    await app.keyboard.press("tab");
    await app.keyboard.press("tab");
    await app.waitUntil(() => app.texts().some((text) => text.includes("How fast the final text arrived")));
  });
});
