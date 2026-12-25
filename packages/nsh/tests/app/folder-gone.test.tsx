import { describe, expect, open, test } from "nsh/test";

import { CHECKOUT, MOVES } from "./folder-gone-keys";

const ROW = "id:composer-folder-missing";
const ACTION = "id:composer-folder-missing-action";
const openRow = async (params: Record<string, string> = {}) => {
  const app = await open("./folder-gone-app.tsx", { width: 900, height: 700, host: { params } });
  await app.waitFor(ROW);
  return app;
};

describe("a chat whose folder is gone", () => {
  test("on another machine it names the machine and moves the chat with its subchats to the checkout there", async () => {
    const app = await openRow();
    expect(app.texts()).toContain("Folder lost-worktree no longer exists on Build server");
    expect(app.accessibility(ACTION)).toMatchObject({ role: "button", name: "Move to the main checkout", disabled: false });
    await app.press("id:busy");
    expect(app.accessibility(ACTION)?.disabled).toBe(true);
    await app.press("id:busy");
    await app.press(ACTION);
    await app.waitUntil(() => app.accessibility(ACTION)?.disabled === true);
    await app.press("id:answer");
    await app.waitUntil(() => app.texts().includes("Session moved"));
    const moves: string[] = JSON.parse(app.storage()[MOVES] ?? "[]");
    expect([...moves].sort()).toEqual([`child ${CHECKOUT}`, `grandchild ${CHECKOUT}`, `root ${CHECKOUT}`]);
  });

  test("with two checkouts of its project on the machine there is no button", async () => {
    const app = await openRow({ checkouts: "2" });
    expect(app.texts()).toContain("Folder lost-worktree no longer exists on Build server");
    expect(app.count(ACTION)).toBe(0);
  });

  test("the button appears once the checkout becomes known", async () => {
    const app = await openRow({ checkouts: "later" });
    expect(app.count(ACTION)).toBe(0);
    await app.press("id:settle");
    await app.waitFor(ACTION);
  });

  test("on this computer the button opens the Move session dialog, which stays open when the chat starts working", async () => {
    const app = await openRow({ place: "local" });
    expect(app.texts()).toContain("Folder lost-worktree no longer exists");
    await app.press(ACTION);
    await app.waitUntil(() => app.texts().includes("The session continues in the chosen folder. Files stay where they are."));
    expect(app.storage()[MOVES]).toBeUndefined();
    expect(app.accessibility(ACTION)?.disabled).toBe(false);
    await app.setViewport(880, 700);
    await app.waitUntil(() => app.accessibility(ACTION)?.disabled === true);
    expect(app.texts()).toContain("The session continues in the chosen folder. Files stay where they are.");
  });
});
