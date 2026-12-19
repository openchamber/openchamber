import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { collapsedActivityIndicatorStates, collapsedSessionActivityStates } from "../../src/ui/collapsed-activity-indicator.states";
import reactDark from "../../units/collapsed-activity-indicator/react.dark.layout.json";
import reactLight from "../../units/collapsed-activity-indicator/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

const states = [...collapsedActivityIndicatorStates, ...collapsedSessionActivityStates];

describe("CollapsedActivityIndicator", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("collapsed-activity-indicator", { colorScheme: scheme });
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

  test("a permission or a pending question is a warning mark named for what waits", async () => {
    const app = await openUnit("collapsed-activity-indicator");
    for (const [id, key] of [
      ["permission", "sessions.sidebar.session.status.permissionRequired"],
      ["form", "sessions.sidebar.session.status.questionPending"],
      ["rtl", "sessions.sidebar.session.status.permissionRequired"],
      ["session-permission", "sessions.sidebar.session.status.permissionRequired"],
      ["session-form", "sessions.sidebar.session.status.questionPending"],
    ] as const) {
      const node = app.accessibility(`id:collapsed-activity-indicator-${id}`);
      expect({ id, role: node?.role, label: node?.label }).toEqual({ id, role: "image", label: t(key) });
    }
  });

  test("no collapsed activity draws nothing", async () => {
    const app = await openUnit("collapsed-activity-indicator");
    expect(app.count("id:collapsed-activity-indicator-none")).toBe(0);
  });

  test("a session group draws the mark its resolved activity names, and a running or unread group draws the activity dot, not a warning", async () => {
    const app = await openUnit("collapsed-activity-indicator");
    for (const id of ["session-active", "session-unread"]) {
      expect(app.count(`id:collapsed-activity-indicator-${id}`)).toBe(1);
      expect(app.accessibility(`id:collapsed-activity-indicator-${id}`)?.label).not.toBe(t("sessions.sidebar.session.status.permissionRequired"));
    }
  });
});
