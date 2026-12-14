import { expect, open, test } from "nsh/test";

import { isOlderHistoryPrependCommit } from "../../../../../src/ported/components/chat/hooks/useChatTimelineController";
import { probeCount } from "../../../../helpers/open-unit";

const fixture = (scenario: string) => open("./useChatTimelineController-app.tsx", { host: { params: { scenario } }, clock: {} });

test("only older rows above the existing last message count as a prepend", () => {
  const before = { previousOldestId: "msg_3", previousNewestId: "msg_4" };
  expect(isOlderHistoryPrependCommit({ ...before, currentOldestId: "msg_1", currentNewestId: "msg_4" })).toBe(true);
  expect(isOlderHistoryPrependCommit({ ...before, currentOldestId: "msg_3", currentNewestId: "msg_5" })).toBe(false);
  expect(isOlderHistoryPrependCommit({ ...before, currentOldestId: "msg_1", currentNewestId: "msg_5" })).toBe(false);
});

for (const scenario of ["search", "unmounted-row"]) {
  test(`history search pages until the ${scenario === "search" ? "target" : "cached but unmounted"} row arrives`, async () => {
    const app = await fixture(scenario);
    await app.press(scenario === "search" ? "id:search" : "id:cached");
    await app.waitFor("text:true");
    expect(probeCount(app, "load:A:up")).toBe(2);
  });
}

for (const [scenario, count] of [["limit", 3], ["complete", 0], ["cancel", 1]] as const) {
  test(`history search stops at ${scenario}`, async () => {
    const app = await fixture(scenario);
    await app.press("id:absent");
    await app.waitFor("text:false");
    expect(probeCount(app, "load:A:up")).toBe(count);
  });
}

test("search waits for the initial catalog before deciding cached history is complete", async () => {
  const app = await fixture("initial");
  await app.press("id:search");
  expect(probeCount(app, "load:A:up")).toBe(0);
  await app.press("id:initial");
  await app.waitFor("text:true");
  expect(probeCount(app, "load:A:up")).toBe(1);
});

test("duplicate paging while a batch is pending issues no second load", async () => {
  const app = await fixture("held");
  await app.press("id:earlier");
  await app.press("id:earlier");
  expect(probeCount(app, "load:A:up")).toBe(1);
  await app.press("id:finish-a");
  await app.clock?.runFor(250);
  await app.waitFor("text:Idle");
});

test("changing the timeline retires its search and permits a fresh load even on return to its key", async () => {
  const app = await fixture("held");
  await app.press("id:search");
  await app.press("id:move");
  await app.press("id:return");
  await app.press("id:finish-a");
  await app.waitFor("text:false");
  await app.press("id:earlier");
  expect(probeCount(app, "load:A:up")).toBe(2);
});

test("an old batch cannot reset the new timeline's loading flag or restore its anchor", async () => {
  const app = await fixture("held");
  await app.press("id:earlier");
  await app.press("id:move");
  await app.press("id:earlier");
  await app.press("id:finish-a");
  expect(app.texts()).toContain("Loading");
  expect(probeCount(app, "restore:anchor-A:11")).toBe(0);
  expect(probeCount(app, "restore:anchor-B:11")).toBe(0);
  await app.press("id:prepend");
  await app.waitFor("text:Idle");
  expect(probeCount(app, "load:B:up")).toBe(1);
  expect(probeCount(app, "restore:anchor-B:11")).toBe(1);
});
