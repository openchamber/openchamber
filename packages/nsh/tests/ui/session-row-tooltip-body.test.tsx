import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactText } from "../helpers/react-text";

import { sessionRowTooltipBodyStates } from "../../src/ui/session-row-tooltip-body.states";
import reactDark from "../../units/session-row-tooltip-body/react.dark.layout.json";
import reactLight from "../../units/session-row-tooltip-body/react.light.layout.json";
import { t } from "../../src/lib/i18n";
import { openUnit } from "../helpers/open-unit";

const PARTS = ["title", "updated", "project", "branch", "machine", "recap"];

describe("SessionRowTooltipBody", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("session-row-tooltip-body", { colorScheme: scheme });
      let compared = 0;
      const ids = sessionRowTooltipBodyStates.flatMap((state) => [
        state.id,
        ...PARTS.map((name) => `${state.id}-${name}`),
      ]);
      for (const id of ids) {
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
      expect(compared).toBeGreaterThan(sessionRowTooltipBodyStates.length * 2);
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("session-row-tooltip-body");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expectReactText(texts, node.text);
  });

  test("shows only the lines it has: a space branch, a machine, a recap", async () => {
    const app = await openUnit("session-row-tooltip-body");
    expect(app.count("id:session-row-tooltip-body-base-branch")).toBe(0);
    expect(app.count("id:session-row-tooltip-body-space-machine")).toBe(0);
    expect(app.count("id:session-row-tooltip-body-machine-machine")).toBe(1);
    expect(app.count("id:session-row-tooltip-body-recap-recap")).toBe(1);
    expect(app.texts()).toContain("Build server");
  });

  test("the space and machine marks are images named as React names them", async () => {
    const app = await openUnit("session-row-tooltip-body");
    const named = (id: string, label: string) =>
      JSON.stringify(app.accessibility(`id:${id}`)).includes(JSON.stringify(label));
    expect(named("session-row-tooltip-body-space-branch", t("sessions.sidebar.group.space"))).toBe(true);
    expect(named("session-row-tooltip-body-machine-machine", t("sessions.sidebar.group.machine"))).toBe(true);
  });

  test("a machine line needs a machine name, and no project drops the project line", async () => {
    const app = await openUnit("session-row-tooltip-body");
    expect(app.count("id:session-row-tooltip-body-machine-unnamed-machine")).toBe(0);
    expect(app.count("id:session-row-tooltip-body-machine-unnamed-branch")).toBe(1);
    expect(app.count("id:session-row-tooltip-body-no-project-project")).toBe(0);
  });

  test("guest marks get a line each with the guest's name and text", async () => {
    const app = await openUnit("session-row-tooltip-body");
    expect(app.texts()).toContain(t("sessions.sidebar.session.guestMark.label", { name: "Review bot", text: "2 comments to answer" }));
    expect(app.texts()).toContain(t("sessions.sidebar.session.guestMark.label", { name: "Deploy", text: "Preview is live" }));
  });

  test("the updated time carries the full label for assistive technology", async () => {
    const app = await openUnit("session-row-tooltip-body");
    expect(app.texts()).toContain("2h");
    expect(JSON.stringify(app.accessibility("id:session-row-tooltip-body-base-updated"))).toContain("Updated March 12, 2026 at 14:05");
  });
});
