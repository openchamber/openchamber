import { expect, test } from "nsh/test";

import { trackReadableServer } from "../../src/state/readable-server";

const SERVER = "http://127.0.0.1:3000";
const settled = () => new Promise<void>((resolve) => queueMicrotask(() => queueMicrotask(resolve)));

test("lists can be read before the event stream opens, and while it is refused from the start", () => {
  const readable = trackReadableServer(SERVER);
  expect(readable.server()).toBe(SERVER);
  readable.follow("down", SERVER);
  expect(readable.server()).toBe(SERVER);
});

test("the first opening after a refusal has everything read again", async () => {
  const readable = trackReadableServer(SERVER);
  readable.follow("down", SERVER);
  expect(readable.follow("open", SERVER)).toBe(true);
  expect(readable.server()).toBe(null);
  await settled();
  expect(readable.server()).toBe(SERVER);
});

test("a break stops the reads until the stream is back, and a second break in the same turn wins", async () => {
  const readable = trackReadableServer(SERVER);
  expect(readable.follow("open", SERVER)).toBe(false);
  readable.follow("down", SERVER);
  expect(readable.server()).toBe(null);
  readable.follow("open", SERVER);
  readable.follow("down", SERVER);
  await settled();
  expect(readable.server()).toBe(null);
});
