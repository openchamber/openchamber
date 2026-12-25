import { expect, open, test } from "nsh/test";

import { probeCount } from "../helpers/open-unit";

test("after a turn that failed without ever showing as working, Turn stats marks its figures as the previous turn's", async () => {
  const app = await open("./chat-app.tsx", { platform: "macos", width: 1454, height: 800, host: { params: { case: "work-status-turns" } } });
  const shows = (...parts: string[]) => app.texts().some((text) => parts.every((part) => text.includes(part)));
  await app.waitUntil(() => shows("$0.022"));
  expect(shows("Previous turn")).toBe(false);
  await app.press("id:fail-turn");
  await app.waitUntil(() => shows("Previous turn", "$0.022"));
  expect(probeCount(app, "transcript.busy")).toBe(0);
  expect(probeCount(app, "workStatus.messages:child")).toBe(2);
});

test("the end of a turn that reaches the session's row after the work stopped does not read the messages again", async () => {
  const app = await open("./chat-app.tsx", { platform: "macos", width: 1454, height: 800, host: { params: { case: "work-status-turns" } } });
  const shows = (text: string) => app.texts().some((shown) => shown.includes(text));
  await app.waitUntil(() => shows("$0.022"));
  await app.press("id:start-turn");
  await app.waitUntil(() => shows("Previous turn"));
  await app.press("id:end-turn");
  await app.waitUntil(() => !shows("Previous turn"));
  await app.press("id:end-row");
  await app.waitUntil(() => probeCount(app, "row.ended") === 1);
  expect(probeCount(app, "workStatus.messages:child")).toBe(2);
  await app.press("id:fail-turn");
  await app.waitUntil(() => shows("Previous turn"));
  expect(probeCount(app, "workStatus.messages:child")).toBe(3);
});
