import { expectReactBox } from "../helpers/react-box";
import { expect, test } from "nsh/test";

import dictionary from "../../src/lib/i18n/catalogs/uk.json";
import { machineStatusStates } from "../../src/ui/machine-status.states";
import reactDark from "../../units/machine-status/react.dark.layout.json";
import reactLight from "../../units/machine-status/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`machine status matches React in every ${scheme} frame`, async () => {
    const app = await openUnit("machine-status", { colorScheme: scheme });
    const texts: string[] = [];
    for (const { id, message, direction } of machineStatusStates) {
      const frame = app.layout(`id:${id}-frame`);
      for (const part of ["frame", "mark", "line"]) {
        const testID = `${id}-${part}`;
        const selector = `id:${testID}`;
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === testID);
        const present = part === "frame" || message !== null;
        expect({ testID, reference: expected !== undefined, count: app.count(selector) })
          .toEqual({ testID, reference: present, count: Number(present) });
        if (!present || !expected) continue;
        expectReactBox({ testID, height: app.layout(selector)?.height, fill: app.viewStyle(selector)?.backgroundColor ?? null }, { testID, height: expected.bounds.height, fill: expected.background });
        if (part === "line" && message) {
          expect(expected.text).toBe(dictionary[message]);
          expect(app.spanStyle(`${selector} >> text:${dictionary[message]}`).color).toBe(expected.color);
        }
      }
      if (message) {
        const text = dictionary[message];
        texts.push(text);
        const selector = `id:${id}-mark`;
        expect(app.accessibility(selector)).toMatchObject({ role: "image", name: text, children: [] });
        const mark = app.layout(selector);
        expect(mark?.width).toBe(12);
        expect(mark?.x).toBe(frame && (direction === "rtl" ? frame.x + frame.width - 12 : frame.x));
      }
    }
    expect(app.texts()).toEqual(texts);
    expect(app.count("role:button")).toBe(0);
  });
}
