import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { UNIT } from "../../src/ui/render-vs-code-app.states";
import reactDark from "../../units/render-vs-code-app/react.dark.layout.json";
import reactLight from "../../units/render-vs-code-app/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const id = (name: string) => `id:${UNIT}-${name}`;
const open = (name: string) => openUnit(`${UNIT}-${name}`);

describe("renderVSCodeApp", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`the extension root and compatibility gate occupy the React webview bounds, ${scheme}`, async () => {
      const app = await openUnit(UNIT, { colorScheme: scheme });
      await app.waitFor(id("compatibility"));
      const expected = react.nodes.find((node: { testID: string | null }) => node.testID === UNIT);
      expect(expected).toBeDefined();
      const bounds = app.layout(`id:${UNIT}`);
      expectReactBox({ id: expected?.testID, height: bounds?.height, width: bounds?.width, fill: app.viewStyle(`id:${UNIT}`)?.backgroundColor ?? null }, {
        id: expected?.testID, height: expected?.bounds.height, width: expected?.bounds.width, fill: expected?.background,
      });
      expect(react.nodes.some((node: { text: string | null }) => node.text?.startsWith("Update OpenCode"))).toBe(true);
      expect(app.texts()).toContain("Update OpenCode");
      expect(app.count(id("outage-dialog"))).toBe(0);
    });
  }

  test("one startup per root and one compatibility refresh per connection event", async () => {
    const app = await openUnit(`${UNIT}-recheck`, {}, { scenario: "lifecycle" });
    expect(probeCount(app, "install-pen")).toBe(1);
    expect(probeCount(app, "preferences:[vscode-main]")).toBe(1);
    expect(probeCount(app, "preload-markdown")).toBe(1);
    expect(probeCount(app, "watch-recovery")).toBe(1);
    expect(probeCount(app, "initial-compatibility")).toBe(1);
    await app.press(id("change"));
    expect(probeCount(app, "recheck-compatibility")).toBe(1);
    await app.waitFor(id("compatibility"));
    await app.press(id("toggle"));
    expect(probeCount(app, "release-connection")).toBe(1);
    expect(probeCount(app, "release-pen")).toBe(1);
    expect(probeCount(app, "release-recovery")).toBe(1);
    await app.press(id("change"));
    expect(probeCount(app, "recheck-compatibility")).toBe(1);
    await app.press(id("toggle"));
    expect(probeCount(app, "initial-compatibility")).toBe(2);
  });

  test("the outage is present outside the compatibility gate, with the VS Code restart action", async () => {
    const app = await open("cold-opencode");
    expect(app.count(id("outage-dialog"))).toBe(1);
    expect(app.accessibility(id("outage-restart"))?.role).toBe("button");
    await app.press(id("outage-restart"));
    expect(probeCount(app, "restart-opencode")).toBe(1);
    expect(probeCount(app, "check-availability")).toBe(1);
    expect(app.count(id("outage-dialog"))).toBe(0);
    expect(app.texts()).toContain("Update OpenCode");
  });

  test("a warm outage leaves the underlying compatibility screen mounted and offers options", async () => {
    const app = await open("warm-outage");
    expect(app.count(id("outage-dialog"))).toBe(0);
    expect(app.accessibility(id("outage-options"))?.expanded).toBe(false);
    await app.press(id("outage-options"));
    expect(app.accessibility(id("outage-options"))?.expanded).toBe(true);
    expect(app.accessibility(id("outage-retry"))?.role).toBe("button");
    expect(app.texts()).toContain("Update OpenCode");
  });

  test("compatibility retry disables the control while in flight and permits a retry after failure", async () => {
    const pending = await open("recovery-pending");
    await pending.press(id("compatibility-check"));
    expect(probeCount(pending, "recover:reconnect")).toBe(1);
    expect(pending.accessibility(id("compatibility-check"))?.disabled).toBe(true);
    const failed = await open("recovery-failed");
    await failed.press(id("compatibility-check"));
    expect(failed.texts()).toContain("Could not complete the operation. Try again, or follow the installation guide and reconnect.");
    await failed.press(id("compatibility-check"));
    expect(probeCount(failed, "recover:reconnect")).toBe(2);
  });
});
