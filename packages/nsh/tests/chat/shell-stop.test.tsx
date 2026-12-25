import { expect, open, test } from "nsh/test";

const WAITED = "id:tool-stop-sh_waited";
const MOVED = "id:tool-stop-sh_moved";
const openChat = async () => {
  const app = await open("./shell-stop-app.tsx", {
    platform: "macos", width: 1280, height: 1100, host: { params: { fixtures: "tests/fixtures/transcript-running-shells" } },
  });
  await app.waitUntil(() => app.texts().includes("All are watched."), { timeout: 10_000 });
  if (app.count(MOVED) === 0) await app.press("text:Worked · >> nth=0");
  await app.waitFor(MOVED);
  return app;
};

test("only commands that still run get Stop, and the others say how they ended", async () => {
  const app = await openChat();
  expect(app.accessibility(MOVED)?.name).toBe("Stop command");
  expect(app.accessibility(WAITED)?.name).toBe("Stop command");
  for (const name of ["halted", "failed", "left", "cut", "own"]) expect(app.count(`id:tool-stop-sh_${name}`)).toBe(0);
  expect(app.texts().filter((text) => text === "in background")).toHaveLength(3);
  expect(app.texts().filter((text) => text === "stopped")).toHaveLength(2);
});

test("Stop on a command the agent waits for moves it to the background first, then stops it", async () => {
  const app = await openChat();
  await app.press(WAITED);
  await app.waitFor(WAITED, { state: "gone" });
  await app.waitUntil(() => app.texts().includes("move ses_shells /project"));
  await app.press("id:settle");
  await app.waitUntil(() => app.texts().includes("move ses_shells /project, stop ses_shells /project shell_waited /project/inner watch waited"));
  expect(app.count(MOVED)).toBe(1);
});

test("a refused Stop comes back with a toast", async () => {
  const app = await openChat();
  await app.press(MOVED);
  await app.waitFor(MOVED, { state: "gone" });
  expect(app.texts()).toContain("stop ses_shells /project shell_moved /project/inner watch moved");
  await app.press("id:fail");
  await app.waitFor(MOVED);
  await app.waitUntil(() => app.texts().includes("Couldn't stop the command"));
});

test("an opened row shows what the command prints, and why it ended", async () => {
  const app = await openChat();
  await app.press("text:Shell >> nth=2");
  await app.waitUntil(() => app.texts().join(" ").includes("shell_moved prints"));
  await app.press("text:Shell >> nth=4");
  await app.waitUntil(() => app.texts().join(" ").includes("exited (3)"));
  expect(app.texts().join(" ")).toContain("it broke");
  expect(app.texts().join(" ")).not.toContain("You will be notified automatically");
  await app.press("text:Shell >> nth=6");
  await app.waitUntil(() => app.texts().join(" ").includes("printed before the stop"));
  expect(app.texts().join(" ")).not.toContain("The user stopped this command.");
});
