import { expect, open, test } from "nsh/test";

const openPanel = async () => {
  const calls: string[] = [];
  const app = await open("./btw-handover-app.tsx", {
    platform: "macos", width: 1280, height: 800,
    modules: {
      "openchamber-native": {
        "Data.followSide": (inPanel: boolean, id: string) => { calls.push(`follow:${inPanel ? "panel" : "btw"}:${id}`); },
        "Data.closeSide": (inPanel: boolean) => { calls.push(`close:${inPanel ? "panel" : "btw"}`); },
      },
    },
  });
  await app.waitUntil(() => app.texts().includes("body holds"));
  await app.waitUntil(() => calls.length === 1);
  return { app, calls };
};

test("a fork shown while its question is still being sent keeps its transcript when the send ends", async () => {
  const { app, calls } = await openPanel();
  await app.press("id:created");
  await app.press("id:sent");
  await app.waitUntil(() => app.texts().includes("creating=false pending=false boundary=msg_a"));
  await app.wait(100);
  expect(calls).toEqual(["follow:btw:ses_fork"]);
});

test("a body made again takes the side session over without closing it", async () => {
  const { app, calls } = await openPanel();
  await app.press("id:boundary");
  await app.waitUntil(() => calls.length > 1);
  await app.wait(100);
  expect(calls).toEqual(["follow:btw:ses_fork", "follow:btw:ses_fork"]);
  expect(app.texts()).toContain("body holds");
});

test("the side session closes once its panel is gone", async () => {
  const { app, calls } = await openPanel();
  await app.press("id:gone");
  await app.waitUntil(() => calls.includes("close:btw"));
  expect(calls).toEqual(["follow:btw:ses_fork", "close:btw"]);
});
