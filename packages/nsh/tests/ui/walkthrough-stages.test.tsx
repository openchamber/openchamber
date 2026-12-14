import { describe, expect, test } from "nsh/test";

import { walkthroughStagesStates } from "../../src/ui/walkthrough-stages.states";
import reactDark from "../../units/walkthrough-stages/react.dark.layout.json";
import reactLight from "../../units/walkthrough-stages/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";
import { expectReferenceBoxes } from "../helpers/react-reference";
import type { ReferenceDump } from "../helpers/react-reference";

const LABELS = ["Raccolta delle modifiche", "In attesa del modello", "Composizione del percorso guidato"];

const MARKERS = {
  idle: ["pending", "pending", "pending"],
  collecting: ["active", "pending", "pending"],
  asking: ["done", "active", "pending"],
  assembling: ["done", "done", "active"],
  complete: ["done", "done", "done"],
  "completed-active": ["done", "pending", "pending"],
  narrow: ["done", "done", "active"],
  rtl: ["done", "active", "pending"],
};

describe("WalkthroughStages", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("walkthrough-stages", { colorScheme: scheme });
      await app.waitFor("id:walkthrough-stages-idle");
      const { nodes }: ReferenceDump = react;
      const ids = nodes.map((node) => node.testID);
      for (const { id } of walkthroughStagesStates) {
        expect(ids).toContain(id);
        LABELS.forEach((_, index) => {
          expect(ids).toContain(`${id}-${index}`);
        });
      }
      for (const [state, markers] of Object.entries(MARKERS)) {
        markers.forEach((marker, index) => {
          expect(ids).toContain(`walkthrough-stages-${state}-${index}-${marker}`);
        });
      }
      expectReferenceBoxes(app, react);
    });
  }

  test("keeps the translated steps in list order and the markers decorative", async () => {
    const app = await openUnit("walkthrough-stages");
    await app.waitFor("id:walkthrough-stages-idle");
    const texts = app.texts();
    for (const label of LABELS) expect(texts).toContain(label);
    const nodes: { text: string | null }[] = reactLight.nodes;
    for (const node of nodes) if (node.text) expect(texts).toContain(node.text);

    for (const { id } of walkthroughStagesStates) {
      const list = app.accessibility(`id:${id}`);
      expect(list?.role).toBe("list");
      expect(list?.children.map(({ role, name }) => ({ role, name }))).toEqual(
        LABELS.map((name) => ({ role: "group", name })),
      );
    }
    expect(app.count("role:button")).toBe(0);
  });

  test("shows just one marker per step, with completion taking precedence over activity", async () => {
    const app = await openUnit("walkthrough-stages");
    await app.waitFor("id:walkthrough-stages-idle");
    for (const [state, markers] of Object.entries(MARKERS)) {
      markers.forEach((marker, index) => {
        const row = `id:walkthrough-stages-${state}-${index}`;
        for (const kind of ["pending", "active", "done"]) {
          expect({ row, kind, count: app.count(`${row}-${kind}`) }).toEqual({
            row, kind, count: kind === marker ? 1 : 0,
          });
        }
      });
    }
  });

  test("puts the marker at the logical start of each row", async () => {
    const app = await openUnit("walkthrough-stages");
    await app.waitFor("id:walkthrough-stages-rtl");
    for (const [state, inset] of [["asking", 1], ["rtl", 305]] as const) {
      const row = `id:walkthrough-stages-${state}-0`;
      const rowLeft = app.layout(row)?.x ?? Number.NaN;
      const markerLeft = app.layout(`${row}-done`)?.x ?? Number.NaN;
      expect(markerLeft - rowLeft).toBe(inset);
    }
  });
});
