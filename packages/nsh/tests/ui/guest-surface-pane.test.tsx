import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactText } from "../helpers/react-text";

import { guestSurfacePaneStates } from "../../src/ui/guest-surface-pane.states";
import reactDark from "../../units/guest-surface-pane/react.dark.layout.json";
import reactLight from "../../units/guest-surface-pane/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const states = [...guestSurfacePaneStates];

describe("GuestSurfacePane", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("guest-surface-pane", { colorScheme: scheme });
      for (const { id } of states) {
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
    const app = await openUnit("guest-surface-pane");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expectReactText(texts, node.text);
  });

  test("a guest missing from the store draws nothing", async () => {
    const app = await openUnit("guest-surface-pane");
    expect(app.count("id:guest-surface-pane-missing")).toBe(0);
  });

  test("a disabled guest says the view is unavailable and draws no header", async () => {
    const app = await openUnit("guest-surface-pane");
    expect(app.shows("id:guest-surface-pane-unavailable")).toBe(true);
    expect(app.count("id:guest-surface-pane-unavailable-header")).toBe(0);
    expect(app.texts()).toContain("This extension's view is unavailable. Check that it is enabled and approved in Settings → Extensions.");
  });

  test("the status follows the connection and the control", async () => {
    const app = await openUnit("guest-surface-pane");
    const status = (id: string) => app.accessibility(`id:guest-surface-pane-${id}-status`)?.name;
    expect(status("connecting")).toBe("Connecting…");
    expect(status("reconnecting")).toBe("Connection lost. Reconnecting…");
    expect(status("ended")).toBe("The extension is unavailable. Check Settings → Extensions.");
    expect(status("ready")).toBe("Click or type to take control");
    expect(status("agent")).toBe("Agent is working");
    expect(status("you")).toBe("You have control");
    expect(status("other")).toBe("Another device has control");
  });

  test("the title is the frame's title, else the guest's name", async () => {
    const app = await openUnit("guest-surface-pane");
    expect(app.accessibility("id:guest-surface-pane-agent-title")?.name).toBe("Docs");
    expect(app.accessibility("id:guest-surface-pane-ready-title")?.name).toBe("Browser");
  });

  test("the overlay covers the pane until a frame arrives on an open connection", async () => {
    const app = await openUnit("guest-surface-pane");
    expect(app.shows("id:guest-surface-pane-connecting-overlay")).toBe(true);
    expect(app.shows("id:guest-surface-pane-ended-overlay")).toBe(true);
    expect(app.count("id:guest-surface-pane-ready-overlay")).toBe(0);
    expect(app.shows("id:guest-surface-pane-ready-canvas")).toBe(true);
    expect(app.count("id:guest-surface-pane-connecting-canvas")).toBe(0);
  });

  test("hand back shows only while this device has control and releases once", async () => {
    const app = await openUnit("guest-surface-pane");
    expect(app.count("id:guest-surface-pane-other-hand-back")).toBe(0);
    expect(app.count("id:guest-surface-pane-ready-hand-back")).toBe(0);
    const button = app.accessibility("id:guest-surface-pane-you-hand-back");
    expect({ role: button?.role, name: button?.name }).toEqual({ role: "button", name: "Hand back to agent" });
    await app.press("id:guest-surface-pane-you-hand-back");
    expect(probeCount(app, "release:guest-surface-pane-you")).toBe(1);
  });

  test("try again shows only after the connection ended and retries once", async () => {
    const app = await openUnit("guest-surface-pane");
    expect(app.count("id:guest-surface-pane-ready-retry")).toBe(0);
    const button = app.accessibility("id:guest-surface-pane-ended-retry");
    expect({ role: button?.role, name: button?.name }).toEqual({ role: "button", name: "Try again" });
    await app.press("id:guest-surface-pane-ended-retry");
    expect(probeCount(app, "retry:guest-surface-pane-ended")).toBe(1);
  });

  test("the pane is named as the guest's live view", async () => {
    const app = await openUnit("guest-surface-pane");
    expect(app.accessibility("id:guest-surface-pane-ready-pane")?.label).toBe("Live view of Browser");
  });

  test("focusing the pane says typing controls the surface, and keys go to the surface in one batch", async () => {
    const app = await openUnit("guest-surface-pane", { platform: "linux" });
    await app.drag("id:guest-surface-pane-ready-pane", { x: 0, y: 0 });
    await app.waitUntil(() => app.accessibility("id:guest-surface-pane-ready-status")?.name === "Type to control the surface; click outside to leave");
    await app.keyboard.press("a");
    await app.waitUntil(() => (app.storage()["__probe__"] ?? "").includes("input:guest-surface-pane-ready:"));
    expect((app.storage()["__probe__"] ?? "")).toContain("key-down-a");
  });

  test("keys before a frame are not sent", async () => {
    const app = await openUnit("guest-surface-pane", { platform: "linux" });
    await app.drag("id:guest-surface-pane-connecting-pane", { x: 0, y: 0 });
    await app.keyboard.press("a");
    await app.wait(300);
    expect(app.storage()["__probe__"] ?? "").not.toContain("input:guest-surface-pane-connecting:");
  });
});
