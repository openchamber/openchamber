import { expect, test } from "nsh/test";

import { PROBE_KEY } from "../../harness/probe";
import { toolBoundaryAdvance, toolBoundaryId as id } from "../../src/ui/tool-part-error-boundary.states";
import healthyLight from "../../units/tool-part-error-boundary/react.light.layout.json";
import healthyDark from "../../units/tool-part-error-boundary/react.dark.layout.json";
import failedLight from "../../units/tool-part-error-boundary/react.failed-with-message.light.layout.json";
import failedDark from "../../units/tool-part-error-boundary/react.failed-with-message.dark.layout.json";
import sameKeyLight from "../../units/tool-part-error-boundary/react.same-key-healthy-child.light.layout.json";
import sameKeyDark from "../../units/tool-part-error-boundary/react.same-key-healthy-child.dark.layout.json";
import recoveredLight from "../../units/tool-part-error-boundary/react.reset-recovered.light.layout.json";
import recoveredDark from "../../units/tool-part-error-boundary/react.reset-recovered.dark.layout.json";
import updateLight from "../../units/tool-part-error-boundary/react.healthy-update.light.layout.json";
import updateDark from "../../units/tool-part-error-boundary/react.healthy-update.dark.layout.json";
import emptyLight from "../../units/tool-part-error-boundary/react.failed-without-message.light.layout.json";
import emptyDark from "../../units/tool-part-error-boundary/react.failed-without-message.dark.layout.json";
import { headless, openUnit } from "../helpers/open-unit";

const captures = [
  { light: healthyLight, dark: healthyDark, primary: [] },
  { light: failedLight, dark: failedDark, primary: [true] },
  { light: sameKeyLight, dark: sameKeyDark, primary: [true] },
  { light: recoveredLight, dark: recoveredDark, primary: [true, false] },
  { light: updateLight, dark: updateDark, primary: [true, false] },
  { light: emptyLight, dark: emptyDark, primary: [true, false, true] },
];

for (const scheme of ["light", "dark"] as const) {
  test(`isolates the failed tool through every mounted state in ${scheme}`, async () => {
    const app = await openUnit(id, { platform: "linux", colorScheme: scheme });
    const approximateWidths = headless(app);
    for (const [index, capture] of captures.entries()) {
      if (index > 0) await app.host.send(toolBoundaryAdvance);
      const { nodes } = capture[scheme];
      expect(app.texts()).toEqual(nodes.flatMap(node => node.text ? [node.text] : []));
      expect(app.storage()[PROBE_KEY]?.split("\n")).toEqual([
        "peer:true", ...capture.primary.map(failed => `primary:${failed}`),
      ]);
      for (const part of ["output", "fallback", "fallback-icon", "fallback-title", "fallback-description"]) {
        expect(app.shows(`id:${id}-${part}`)).toBe(nodes.some(node => node.testID === `${id}-${part}`));
      }
      for (const node of nodes) {
        const selector = `id:${node.testID}`;
        const actual = app.layout(selector);
        const { x, y, width, height } = node.bounds;
        expect([actual?.y, actual?.height]).toEqual([y, height]);
        if (!approximateWidths || !node.testID.endsWith("-description")) {
          expect(Math.round(actual!.x)).toBe(Math.round(x));
        }
        if (!approximateWidths || !node.text || node.testID.endsWith("-output")) {
          expect(Math.round(actual!.width)).toBe(Math.round(width));
        }
        if (node.text && approximateWidths) {
          const style = app.spanStyle(`${selector} >> text:${node.text}`);
          expect([style.color, style.fontSize, style.lineHeight]).toEqual([node.color, node.font.size, node.font.lineHeight]);
        }
      }
    }
  });
}
