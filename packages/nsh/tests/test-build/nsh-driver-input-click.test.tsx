import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { inputFieldOf, pressOrFocusInput } from "../../scripts/test-build/actions/nsh-driver";
import { SESSION_SEARCH_LIVE_ID } from "../../src/ui/session-search-input.states";
import { openUnit } from "../helpers/open-unit";

type Call = { method: string; args: unknown[] };

// An App that records every call: the driver's click on a text input must be the
// mouse's down and up on the field (a drag that does not move, with no hold the
// agents would refuse) and the empty paste, nothing else.
function recordingApp(options: { pressable: boolean; innerFields: number }): { app: App; calls: Call[] } {
  const calls: Call[] = [];
  const app = new Proxy({}, {
    get: (_, key: string | symbol) => {
      const method = String(key);
      if (method === "keyboard") throw new Error("the driver's click touched the keyboard");
      return (...args: unknown[]) => {
        calls.push({ method, args });
        if (method === "count") return options.innerFields;
        if (method === "press" && !options.pressable) return Promise.reject(new Error("no pressable view matches `id:field`; on screen: []"));
        return Promise.resolve();
      };
    },
  }) as unknown as App;
  return { app, calls };
}

describe("the test build's click on a text input", () => {
  test("is a mouse down and up on the field inside the target, then an empty paste", async () => {
    const { app, calls } = recordingApp({ pressable: false, innerFields: 1 });
    await pressOrFocusInput(app, "id:field");
    expect(calls).toEqual([
      { method: "press", args: ["id:field"] },
      { method: "count", args: ["id:field >> role:textbox"] },
      { method: "drag", args: ["id:field >> role:textbox", {}] },
      { method: "paste", args: ["id:field >> role:textbox", { text: "" }] },
    ]);
  });

  test("targets what the selector names when it is the field itself", async () => {
    const { app, calls } = recordingApp({ pressable: false, innerFields: 0 });
    expect(inputFieldOf(app, "label:Search sessions")).toBe("label:Search sessions");
    await pressOrFocusInput(app, "label:Search sessions");
    expect(calls.filter((call) => call.method === "drag" || call.method === "paste")).toEqual([
      { method: "drag", args: ["label:Search sessions", {}] },
      { method: "paste", args: ["label:Search sessions", { text: "" }] },
    ]);
  });

  test("a pressable target is only pressed", async () => {
    const { app, calls } = recordingApp({ pressable: true, innerFields: 1 });
    await pressOrFocusInput(app, "id:field");
    expect(calls).toEqual([{ method: "press", args: ["id:field"] }]);
  });

  test("focuses the field so typing goes in, with no other effect", async () => {
    const app = await openUnit("session-search-input", { clock: {} });
    const live = SESSION_SEARCH_LIVE_ID;
    const input = `id:${live}-input`;
    const filledBefore = app.value("id:session-search-input-filled-input");
    await pressOrFocusInput(app, `id:${live}`);
    expect(app.value(input)).toBe("");
    await app.keyboard.press("a");
    await app.keyboard.press("b");
    expect(app.value(input)).toBe("ab");
    await app.wait(100);
    const probes = (app.storage().__probe__ ?? "").split("\n").filter(Boolean);
    expect(probes).toEqual([`${live}:search:ab`]);
    expect(app.value("id:session-search-input-filled-input")).toBe(filledBefore);
    expect(app.count("role:dialog")).toBe(0);
    expect(app.count("role:menu")).toBe(0);
  });
});
