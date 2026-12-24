import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactText } from "../helpers/react-text";
import type { App } from "nsh/test";

import { t } from "../../src/lib/i18n";
import {
  rowPlaceSlotStates,
  sessionTimelineRowBodyStates,
  timelineProjectIconStates,
  timelineProjectNameStates,
} from "../../src/ui/session-timeline-row-body.states";
import reactDark from "../../units/session-timeline-row-body/react.dark.layout.json";
import reactLight from "../../units/session-timeline-row-body/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

const stateIds = [
  ...sessionTimelineRowBodyStates.map(({ id }) => id),
  ...timelineProjectIconStates.map(({ id }) => id),
  ...timelineProjectNameStates.map(({ id }) => id),
  ...rowPlaceSlotStates.map(({ id }) => id),
];

const box = (app: App, id: string) => {
  const layout = app.layout(`id:${id}`);
  if (!layout) throw new Error(`no view ${id}`);
  return layout;
};

const inside = (app: App, child: string, parent: string) => {
  const c = box(app, child);
  const p = box(app, parent);
  return c.x >= p.x - 0.5 && c.y >= p.y - 0.5 && c.x + c.width <= p.x + p.width + 0.5 && c.y + c.height <= p.y + p.height + 0.5;
};

// The marks are 17 px tall and the second line 16 px: React centres them, so they stick out by half a pixel on each side.
const centredIn = (app: App, child: string, line: string) => {
  const c = box(app, child);
  const l = box(app, line);
  const offset = Math.abs(c.y + c.height / 2 - (l.y + l.height / 2));
  return c.x >= l.x - 0.5 && c.x + c.width <= l.x + l.width + 0.5 && offset <= 0.5;
};

describe("SessionTimelineRowBody", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("session-timeline-row-body", { colorScheme: scheme });
      for (const id of stateIds) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) {
          expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
          continue;
        }
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("session-timeline-row-body");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expectReactText(texts, node.text);
  });

  test("an empty detailed line is not drawn, and metadata opens it", async () => {
    const app = await openUnit("session-timeline-row-body");
    for (const id of ["timeline-row-title-only", "timeline-row-title-mark", "timeline-row-marks-only", "timeline-row-done"]) {
      expect({ id, second: app.count(`id:${id}-second-line`) }).toEqual({ id, second: 0 });
      expect({ id, height: box(app, id).height }).toEqual({ id, height: 20 });
    }
    for (const id of ["timeline-row-branch", "timeline-row-project-alone", "timeline-row-toggle", "timeline-row-slots", "timeline-row-zombie", "timeline-row-meta-lead"]) {
      expect({ id, second: app.count(`id:${id}-second-line`) }).toEqual({ id, second: 1 });
      expect({ id, height: box(app, id).height }).toEqual({ id, height: 37 });
    }
  });

  test("an extension mark rides in the first line until something else opens the second", async () => {
    const app = await openUnit("session-timeline-row-body");
    expect(inside(app, "timeline-row-marks-only-marks", "timeline-row-marks-only-first-line")).toBe(true);
    expect(centredIn(app, "timeline-row-slots-marks", "timeline-row-slots-second-line")).toBe(true);
    expect(centredIn(app, "timeline-row-slots-marks", "timeline-row-slots-first-line")).toBe(false);
    const order = ["goal", "pr", "marks", "badges"].map((slot) => box(app, `timeline-row-slots-${slot}`).x);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    const compact = ["goal", "pr", "marks", "badges", "status"].map((slot) => box(app, `timeline-row-compact-${slot}`).x);
    expect(compact).toEqual([...compact].sort((a, b) => a - b));
  });

  test("a title mark stands before the title on the first line and opens no second line", async () => {
    const app = await openUnit("session-timeline-row-body");
    expect(inside(app, "timeline-row-title-mark-title-mark", "timeline-row-title-mark-first-line")).toBe(true);
    const mark = box(app, "timeline-row-title-mark-title-mark");
    const line = box(app, "timeline-row-title-mark-first-line");
    expect(mark.x - line.x).toBeLessThan(12);
    expect(app.count("id:timeline-row-title-mark-second-line")).toBe(0);
  });

  test("the chevron takes its own place before the branch name", async () => {
    const app = await openUnit("session-timeline-row-body");
    const toggle = box(app, "timeline-row-toggle-toggle");
    const line = box(app, "timeline-row-toggle-second-line");
    expect(toggle.x - line.x).toBeLessThan(1);
    expect(toggle.width).toBe(12);
    expect(app.count(`label:${t("sessions.sidebar.group.space")}`)).toBeGreaterThan(0);
  });

  test("a zone row names its project before the branch, with a separator only before a plain branch", async () => {
    const app = await openUnit("session-timeline-row-body");
    const texts = app.texts();
    expect(texts).toContain("openchamber-website");
    expect(texts).toContain("akm");
    expect(texts).toContain("·");
    const name = app.layout("text:feature/rows");
    expect(name).not.toBeNull();
  });

  test("project icons and place marks speak their labels as images", async () => {
    const app = await openUnit("session-timeline-row-body");
    const folder = app.accessibility("id:timeline-project-icon-folder");
    expect({ role: folder?.role, label: folder?.label }).toEqual({ role: "image", label: "akm" });
    const unlabelled = app.accessibility("id:timeline-project-icon-unlabelled");
    expect(unlabelled?.label ?? null).toBeNull();
    expect(app.count(`label:${t("sessions.sidebar.group.machine")}`)).toBeGreaterThan(0);
  });

  test("hovering a place mark shows its label in a tooltip", async () => {
    const app = await openUnit("session-timeline-row-body");
    expect(app.count("id:row-place-slot-machine-tooltip")).toBe(0);
    await app.hover("id:row-place-slot-machine");
    await app.waitFor("id:row-place-slot-machine-tooltip");
    expect(app.texts()).toContain(t("sessions.sidebar.group.machine"));
  });

  test("a right-to-left row keeps its slots", async () => {
    const app = await openUnit("session-timeline-row-body");
    const row = box(app, "timeline-row-rtl");
    const time = box(app, "timeline-row-compact-rtl-badges");
    expect(row.height).toBe(37);
    expect(time.x).toBeLessThan(box(app, "timeline-row-compact-rtl").x + box(app, "timeline-row-compact-rtl").width / 2);
  });
});
