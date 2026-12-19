import { keymap } from "nsh";
import { expect, test } from "nsh/test";

import { shortcutRegistry } from "@/lib/shortcuts/registry";

import "../../src/host/install";
import { installShortcutBridge } from "../../src/host/shortcut-bridge";

test("a stopped bridge holds no keys, even with a rebind queued or a component leaving after it", async () => {
  const bind = keymap.bind;
  let held = 0;
  Object.defineProperty(keymap, "bind", {
    configurable: true, writable: true,
    value: () => {
      held += 1;
      return () => { held -= 1; };
    },
  });
  try {
    const stop = installShortcutBridge();
    const leave = shortcutRegistry.register("new_chat", () => undefined);
    await Promise.resolve();
    expect(held > 0).toBe(true);
    shortcutRegistry.register("open_settings", () => undefined)();
    stop();
    await Promise.resolve();
    expect(held).toBe(0);
    leave();
    await Promise.resolve();
    expect(held).toBe(0);
  } finally {
    Object.defineProperty(keymap, "bind", { configurable: true, writable: true, value: bind });
  }
});
