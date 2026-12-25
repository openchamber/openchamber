import { describe, expect, open, test } from "nsh/test";

import { DESTINATION, MOVES } from "./move-session-keys";

const openDialog = async () => {
  const app = await open("./move-session-app.tsx", { width: 900, height: 700 });
  await app.press("id:open");
  await app.waitFor("id:move-project-beta");
  return app;
};

describe("moving a chat to another project", () => {
  test("the dialog lists the app's projects in sidebar order with the current one disabled", async () => {
    const app = await openDialog();
    expect(app.accessibility("id:move-project-beta")).toMatchObject({ name: "Second project ~/beta", disabled: false });
    expect(app.accessibility("id:move-project-alpha")).toMatchObject({ name: "alpha ~/alpha", disabled: true });
    const beta = app.layout("id:move-project-beta");
    const alpha = app.layout("id:move-project-alpha");
    if (!beta || !alpha) throw new Error("Missing project rows");
    expect(beta.y).toBeLessThan(alpha.y);
  });

  test("choosing a project moves the root chat with its subchats, though the caller forgets the chat on close", async () => {
    const app = await openDialog();
    await app.press("id:move-project-beta");
    await app.waitUntil(() => app.texts().includes("Session moved"));
    expect(app.shows("id:move")).toBe(false);
    const moves: string[] = JSON.parse(app.storage()[MOVES] ?? "[]");
    expect(moves.at(-1)).toBe(`root ${DESTINATION}`);
    expect([...moves].sort()).toEqual([`child ${DESTINATION}`, `grandchild ${DESTINATION}`, `root ${DESTINATION}`]);
  });
});
