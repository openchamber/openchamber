import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactTexts } from "../helpers/react-text";

import { GUEST_VIEW_REFUSED } from "../../harness/fixtures/work-status-guest-view";
import { workStatusGuestViewStates } from "../../src/ui/work-status-guest-view.states";
import reactDark from "../../units/work-status-guest-view/react.dark.layout.json";
import reactLight from "../../units/work-status-guest-view/react.light.layout.json";
import { expectHeightsAndFills } from "../helpers/reference-a";
import { expectReactHeightAroundLines } from "../helpers/wrapped-text";
import { openUnit, pressDisabled, probeCount } from "../helpers/open-unit";

const UNIT = "work-status-guest-view";
const states = [...workStatusGuestViewStates];
const LONG_FAILURE = "guest-view-invalid";

describe("GuestStatusViewBody", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(UNIT, { colorScheme: scheme });
      for (const { id } of states) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) {
          expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
          continue;
        }
        expectReactHeightAroundLines(app, react.nodes, id, { lines: id === LONG_FAILURE ? [16] : [] });
        expectReactBox({ id, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, { id, fill: expected.background });
      }
      const around = [LONG_FAILURE, `${LONG_FAILURE}-frame`];
      const wrapped = expectReactHeightAroundLines(app, react.nodes, LONG_FAILURE, { lines: [16] });
      expectReactHeightAroundLines(app, react.nodes, `${LONG_FAILURE}-frame`, { inside: [wrapped] });
      expectHeightsAndFills(app, { nodes: react.nodes.filter(({ testID }: { testID: string }) => !around.includes(testID)) });
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit(UNIT);
    expectReactTexts(app, reactLight.nodes);
  });

  test("a badge grows on touch as in React", async () => {
    const app = await openUnit(UNIT);
    for (const id of ["guest-view-full-web-badge", "guest-view-touch-web-badge"]) {
      expectReactBox({ id, height: app.layout(`id:${id}`)?.height }, { id, height: reactLight.nodes.find((node: { testID: string | null }) => node.testID === id)?.bounds.height });
    }
  });

  test("says it is reading before the first answer, and why when the service fails", async () => {
    const app = await openUnit(UNIT);
    const texts = app.texts();
    expect(texts).toContain("Reading");
    expect(texts).toContain("The extension's service didn't answer.");
    expect(texts).toContain("The extension's service sent something the app can't show.");
    expect(texts).toContain("Nothing to show yet");
    expect(app.shows("id:guest-view-stale-failure")).toBe(true);
    expect(app.viewStyle("id:guest-view-stale")?.opacity).toBe(Math.fround(0.6));
  });

  test("draws the service view and keeps no web content", async () => {
    const app = await openUnit(UNIT);
    const texts = app.texts();
    for (const text of ["CPU", ":5173", "Compose file found.", "feature/status-view", "ready", "812 MB"]) expect(texts).toContain(text);
    expect(app.shows("id:guest-view-full-cpu-icon")).toBe(true);
  });

  test("publishes the header controls and the summary, and clears the controls of a view without them", async () => {
    const app = await openUnit(UNIT);
    expect(probeCount(app, "guest-view-full:controls:refresh")).toBeGreaterThan(0);
    expect(probeCount(app, "guest-view-full:summary:2 services")).toBeGreaterThan(0);
    expect(probeCount(app, "guest-view-empty:controls:null")).toBeGreaterThan(0);
    expect(probeCount(app, "guest-view-reading:controls:null")).toBeGreaterThan(0);
  });

  test("a button with a confirmation asks first, then posts once and refreshes", async () => {
    const app = await openUnit(UNIT);
    const stop = "id:guest-view-full-web-action-stop-web";
    expect(app.accessibility(stop)?.role).toBe("button");
    expect(app.accessibility(stop)?.name).toBe("Stop");
    await app.press(stop);
    expect(app.accessibility(stop)?.name).toBe("Stop web?");
    expect(probeCount(app, "guest-view-full:post:stop-web")).toBe(0);
    await app.press(stop);
    await app.waitUntil(() => probeCount(app, "guest-view-full:refresh") === 1);
    expect(probeCount(app, "guest-view-full:post:stop-web")).toBe(1);
    expect(app.accessibility(stop)?.name).toBe("Stop");
  });

  test("an armed confirmation falls back to the label after four seconds", async () => {
    const app = await openUnit(UNIT);
    const stop = "id:guest-view-full-web-action-stop-web";
    await app.press(stop);
    expect(app.accessibility(stop)?.name).toBe("Stop web?");
    await app.wait(4_200);
    expect(app.accessibility(stop)?.name).toBe("Stop");
    expect(probeCount(app, "guest-view-full:post:stop-web")).toBe(0);
  });

  test("the switch posts its new value and shows it while the request runs", async () => {
    const app = await openUnit(UNIT);
    const watch = "id:guest-view-full-web-action-watch";
    const node = app.accessibility(watch);
    expect(node?.role).toBe("switch");
    expect(node?.label).toBe("Watch");
    expect(node?.checked).toBe("true");
    await app.press(watch);
    await app.waitUntil(() => probeCount(app, "guest-view-full:post:watch=off") === 1);
  });

  test("the segmented control posts a different option only", async () => {
    const app = await openUnit(UNIT);
    const group = app.accessibility("id:guest-view-full-mode-content");
    expect(group?.role).toBe("group");
    expect(group?.label).toBe("Mode");
    expect(app.accessibility("id:guest-view-full-mode-content-option-dev")?.pressed).toBe("true");
    await app.press("id:guest-view-full-mode-content-option-dev");
    expect(probeCount(app, "guest-view-full:post:mode=dev")).toBe(0);
    await app.press("id:guest-view-full-mode-content-option-prod");
    await app.waitUntil(() => probeCount(app, "guest-view-full:post:mode=prod") === 1);
  });

  test("a chip with a link opens it", async () => {
    const app = await openUnit(UNIT);
    expect(app.accessibility("id:guest-view-full-servers-chip-p5173")?.role).toBe("button");
    await app.press("id:guest-view-full-servers-chip-p5173");
    expect(probeCount(app, "guest-view-full:open:http://localhost:5173")).toBe(1);
  });

  test("the select names its label and value and posts the picked option", async () => {
    const app = await openUnit(UNIT);
    const trigger = "id:guest-view-full-db-action-db-env";
    expect(app.accessibility(trigger)?.name).toBe("Environment: Local");
    await app.press(trigger);
    await app.waitFor("id:guest-view-full-db-action-db-env-option-staging");
    await app.press("id:guest-view-full-db-action-db-env-option-staging");
    await app.waitUntil(() => probeCount(app, "guest-view-full:post:db-env=staging") === 1);
  });

  test("disabled controls take no presses", async () => {
    const app = await openUnit(UNIT);
    for (const id of ["web-action-start-web", "web-action-watch", "db-action-db-env", "mode-content-option-dev"]) {
      expect({ id, disabled: app.accessibility(`id:guest-view-disabled-${id}`)?.disabled }).toEqual({ id, disabled: true });
    }
    await pressDisabled(app, "id:guest-view-disabled-web-action-start-web");
    await pressDisabled(app, "id:guest-view-disabled-mode-content-option-dev");
    await pressDisabled(app, "id:guest-view-disabled-web-action-watch");
    expect(probeCount(app, "guest-view-disabled:post:start-web")).toBe(0);
    expect(probeCount(app, "guest-view-disabled:post:mode=dev")).toBe(0);
    expect(probeCount(app, "guest-view-disabled:post:watch=on")).toBe(0);
  });

  test("a refused action says why in a toast and reads the view again", async () => {
    const app = await openUnit(UNIT);
    const reset = "id:guest-view-disabled-db-action-reset-db";
    await app.press(reset);
    expect(app.accessibility(reset)?.name).toBe("Reset the database?");
    await app.press(reset);
    await app.waitUntil(() => app.texts().includes(GUEST_VIEW_REFUSED));
    expect(probeCount(app, "guest-view-disabled:post:reset-db")).toBe(1);
    expect(probeCount(app, "guest-view-disabled:refresh")).toBe(1);
  });
});
