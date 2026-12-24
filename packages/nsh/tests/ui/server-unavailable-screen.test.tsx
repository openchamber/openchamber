import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import reactDark from "../../units/server-unavailable-screen/react.dark.layout.json";
import reactLight from "../../units/server-unavailable-screen/react.light.layout.json";
import { pressOrFocusInput } from "../../scripts/test-build/actions/nsh-driver";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "server-unavailable-screen";
const open = (state: string) => openUnit(unit, {}, { state });
const id = (name: string) => `id:unavailable-${name}`;

for (const [colorScheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`cold recovery fills React's dialog bounds, ${colorScheme}`, async () => {
    const app = await openUnit(unit, { colorScheme });
    const node = reference.nodes.find((item: { testID: string | null }) => item.testID === "unavailable-dialog");
    expect(node).toBeDefined();
    expect(app.layout(id("dialog"))?.width).toBe(node?.bounds.width);
    expectReactBox({ id: node?.testID, height: app.layout(id("dialog"))?.height }, { id: node?.testID, height: node?.bounds.height });
    expectReactBox({ id: "unavailable-dialog", fill: app.viewStyle(id("dialog"))?.backgroundColor ?? null }, {
      id: "unavailable-dialog", fill: node?.background,
    });
  });
}

describe("ServerUnavailableScreen", () => {
  test("cold recovery shows a full alertdialog and the actions for its runtime", async () => {
    const server = await open("server");
    const dialog = server.accessibility(id("dialog"));
    expect({ role: dialog?.role, label: dialog?.label }).toEqual({ role: "alertdialog", label: "OpenChamber isn't answering" });
    expect(server.count(id("restart"))).toBe(0);
    expect(server.enabled(id("retry"))).toBe(true);
    expect(server.enabled(id("logs"))).toBe(true);
    const opencode = await open("opencode");
    expect(opencode.accessibility(id("restart"))?.label).toBe("Restart OpenCode");
    const local = await open("local-desktop");
    expect(local.accessibility(id("restart"))?.label).toBe("Restart OpenChamber");
    const vscode = await open("vscode");
    await vscode.press(id("restart"));
    expect(probeCount(vscode, "restart:vscode")).toBe(1);
    expect(probeCount(vscode, "check:current-runtime")).toBe(1);
  });

  test("a warm-only notice stays hidden until a connection has been reached", async () => {
    const app = await open("hidden");
    expect(app.count(id("dialog"))).toBe(0);
    expect(app.count(id("notice"))).toBe(0);
    expect(app.value("id:draft")).toBe("Unsent reply");
  });

  test("a warm failure keeps the unsent text, updates the announcement and preserves the open disclosure", async () => {
    const app = await open("warm");
    expect(app.count(id("dialog"))).toBe(0);
    expect(app.count(`id:composer-notice >> ${id("notice")}`)).toBe(1);
    expect(app.accessibility(id("status"))?.label).toContain("OpenChamber isn't answering");
    await app.press(id("options"));
    await pressOrFocusInput(app, "id:draft");
    await app.keyboard.press("mod+shift+u");
    await app.keyboard.press("x");
    expect(app.value("id:draft")).toBe("Unsent replyx");
    expect(app.accessibility(id("status"))?.label).toContain("OpenCode isn't answering");
    expect(app.enabled(id("restart"))).toBe(true);
    expect(app.enabled(id("logs"))).toBe(true);
    await app.press(id("retry"));
    expect(probeCount(app, "reprobe:current-runtime")).toBe(1);
    expect(probeCount(app, "check:current-runtime")).toBe(1);
    expect(app.count(id("notice"))).toBe(0);
    expect(app.value("id:draft")).toBe("Unsent replyx");
  });

  test("only a cold native server outage offers the server list for these cold states", async () => {
    const native = await open("native");
    await native.press(id("servers"));
    expect(probeCount(native, "disconnect:mobile-disconnected")).toBe(1);
    expect(native.count("id:server-list")).toBe(1);
    expect(native.count(id("dialog"))).toBe(0);
    for (const state of ["native-opencode", "server", "opencode"]) {
      const app = await open(state);
      expect(app.count(id("servers"))).toBe(0);
    }
  });

  test("checking disables Retry unless a warm recovery can reprobe", async () => {
    const cold = await open("checking");
    expect(cold.enabled(id("retry"))).toBe(false);
    const warm = await open("warm-checking");
    await warm.press(id("options"));
    expect(warm.enabled(id("retry"))).toBe(false);
    const canReprobe = await open("warm-checking-reprobe");
    await canReprobe.press(id("options"));
    expect(canReprobe.enabled(id("retry"))).toBe(true);
  });
});
