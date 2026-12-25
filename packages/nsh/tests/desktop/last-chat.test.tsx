import { describe, expect, open, test } from "nsh/test";

async function start(steps: string[], storage: Record<string, string> = {}) {
  const app = await open("./last-chat-app.tsx", { platform: "macos", storage, host: { params: { steps: JSON.stringify(steps) } } });
  await app.waitUntil(() => /(opened|failed):/.test(app.texts().join("\n")));
  return app;
}

async function chatAfterRestart(steps: string[]): Promise<string> {
  const before = await start(steps);
  expect(before.texts()).toEqual(["opened:none"]);
  const after = await start([], before.storage());
  return after.texts().join("\n");
}

const TWO = ["main chat-a", "window-1 opens", "window-1 chat-b"];

describe("the chat a restart opens", () => {
  test("is the main window's, though the second one chose last", async () => {
    expect(await chatAfterRestart(TWO)).toBe("opened:chat-a");
    expect(await chatAfterRestart([...TWO, "window-1 closes"])).toBe("opened:chat-a");
    expect(await chatAfterRestart([...TWO, "main chat-c", "window-1 chat-d"])).toBe("opened:chat-c");
  });

  test("stays the main window's when quitting closes it before the second one", async () => {
    expect(await chatAfterRestart([...TWO, "app quits", "main closes", "window-1 closes"])).toBe("opened:chat-a");
  });

  test("is the remaining window's once the main one is closed", async () => {
    expect(await chatAfterRestart([...TWO, "main closes"])).toBe("opened:chat-b");
    expect(await chatAfterRestart([...TWO, "main closes", "window-1 chat-c", "window-1 closes"])).toBe("opened:chat-c");
    expect(await chatAfterRestart([...TWO, "main closes", "main chat-c"])).toBe("opened:chat-b");
    expect(await chatAfterRestart(["main chat-a", "main closes", "window-1 opens", "window-1 chat-b"])).toBe("opened:chat-b");
  });
});
