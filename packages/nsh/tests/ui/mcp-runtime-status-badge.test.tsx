import { expectReactBox } from "../helpers/react-box";
import { expect, test } from "nsh/test";

import { mcpRuntimeStatusBadgeStates } from "../../src/ui/mcp-runtime-status-badge.states";
import reactDark from "../../units/mcp-runtime-status-badge/react.dark.layout.json";
import reactLight from "../../units/mcp-runtime-status-badge/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

const unit = "mcp-runtime-status-badge";
const reference = { light: reactLight, dark: reactDark };

for (const scheme of ["light", "dark"] as const) {
  test(`matches React labels, colors and vertical geometry in ${scheme}`, async () => {
    const app = await openUnit(unit, { colorScheme: scheme });
    const nodes = reference[scheme].nodes;

    for (const { id } of mcpRuntimeStatusBadgeStates) {
      const row = nodes.find((node) => node.testID === `${id}-row`);
      const rowLayout = app.layout(`id:${id}-row`);
      expectReactBox({ id: `${id}-row`, height: rowLayout?.height ?? 0 }, { id: `${id}-row`, height: row?.bounds.height });

      const expected = nodes.find((node) => node.testID === id);
      const selector = `id:${id}`;
      if (!expected?.text) {
        expect(app.layout(selector)).toBe(null);
        continue;
      }

      const label = `${selector} >> text:${expected.text}`;
      expect(app.shows(label)).toBe(true);
      const layout = app.layout(selector);
      expectReactBox({ id, y: layout?.y, height: layout?.height, hidden: layout?.hidden }, {
        id, y: expected.bounds.y, height: expected.bounds.height, hidden: false,
      });
      expectReactBox({ id, color: app.spanStyle(label).color, fill: app.viewStyle(selector)?.backgroundColor ?? null }, {
        id, color: expected.color, fill: expected.background,
      });
    }
  });
}

test("updates status, variant, label callback and visibility on one mounted badge", async () => {
  const app = await openUnit(unit, { colorScheme: "light" }, { mode: "live" });
  const badge = "id:live-badge";
  const next = () => app.press("id:next");

  expect(app.shows(`${badge} >> text:● Connected`)).toBe(true);
  await next();
  expect(app.shows(`${badge} >> text:● Failed`)).toBe(true);
  expect(app.spanStyle(`${badge} >> text:● Failed`).color).toBe(reactLight.nodes.find((node) => node.testID === "compact-failed")?.color);
  expect(app.viewStyle(badge)?.backgroundColor ?? null).toBe(null);
  await next();
  expect(app.shows(`${badge} >> text:● failed`)).toBe(true);
  expectReactBox({ id: "pill-failed", fill: app.viewStyle(badge)?.backgroundColor ?? null }, {
    id: "pill-failed", fill: reactLight.nodes.find((node) => node.testID === "pill-failed")?.background,
  });
  await next();
  expect(app.layout(badge)).toBe(null);
  await next();
  expect(app.layout(badge)).toBe(null);
  await next();
  expect(app.shows(`${badge} >> text:● connected`)).toBe(true);
  expectReactBox({ id: "pill-connected", fill: app.viewStyle(badge)?.backgroundColor ?? null }, {
    id: "pill-connected", fill: reactLight.nodes.find((node) => node.testID === "pill-connected")?.background,
  });
});
