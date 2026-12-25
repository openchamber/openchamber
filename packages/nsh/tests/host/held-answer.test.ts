import { expect, test } from "nsh/test";

import { heldAnswer, heldPerDirectory } from "../../src/host/held-answer";
import { withSynced } from "../../src/host/held-settings";

function reads() {
  const waiting: PromiseWithResolvers<string>[] = [];
  let heard = () => {};
  const read = () => {
    const answer = Promise.withResolvers<string>();
    waiting.push(answer);
    heard();
    return answer.promise;
  };
  const asked = (count: number) => new Promise<void>((done) => {
    heard = () => { if (waiting.length >= count) done(); };
    heard();
  });
  return { waiting, read, asked };
}
const answered = async () => { for (let turn = 0; turn < 5; turn++) await Promise.resolve(); };
const follower = (held: ReturnType<typeof heldAnswer<string>>, read: () => Promise<string>) => {
  const seen: string[] = [];
  return { seen, stop: held.follow(read, (value) => { seen.push(value); }, () => { seen.push("failed"); }) };
};

test("the last answer shows at once and a newer one replaces it", async () => {
  const held = heldAnswer<string>();
  const { waiting, read, asked } = reads();
  const first = follower(held, read);
  expect(first.seen).toEqual([]);
  waiting[0]?.resolve("old");
  await answered();
  expect(first.seen).toEqual(["old"]);
  first.stop();
  const second = follower(held, read);
  expect(second.seen).toEqual(["old"]);
  await asked(2);
  waiting[1]?.resolve("new");
  await answered();
  expect(second.seen).toEqual(["old", "new"]);
});

test("a refresh asked before a save does not bring the old value back", async () => {
  const held = heldAnswer<string>();
  held.keep("old");
  const { waiting, read, asked } = reads();
  const view = follower(held, read);
  await asked(1);
  held.keep("saved");
  waiting[0]?.resolve("old");
  await answered();
  expect(view.seen).toEqual(["old", "saved"]);
  expect(follower(held, read).seen).toEqual(["saved"]);
});

test("an answer saved on another server is not kept", () => {
  const held = heldAnswer<string>();
  held.keep("ours");
  held.keep("theirs", "another server");
  expect(follower(held, reads().read).seen).toEqual(["ours"]);
});

test("a failed refresh is reported, and a view that is gone hears nothing", async () => {
  const held = heldAnswer<string>();
  held.keep("old");
  const { waiting, read, asked } = reads();
  const view = follower(held, read);
  await asked(1);
  waiting[0]?.reject(new Error("no answer"));
  await answered();
  expect(view.seen).toEqual(["old", "failed"]);
  const gone = follower(held, read);
  await asked(2);
  gone.stop();
  waiting[1]?.resolve("new");
  await answered();
  expect(gone.seen).toEqual(["old"]);
});

test("after forget the next view waits for a fresh answer", async () => {
  const held = heldAnswer<string>();
  held.keep("old");
  const { waiting, read, asked } = reads();
  const view = follower(held, read);
  await asked(1);
  held.forget();
  waiting[0]?.resolve("asked before");
  await answered();
  expect(view.seen).toEqual(["old", "asked before"]);
  expect(follower(held, read).seen).toEqual([]);
});

test("each directory has its own answer, and forget clears them all", () => {
  const held = heldPerDirectory<string>();
  held.of("/a").keep("from a");
  held.of("/b").keep("from b");
  expect(follower(held.of("/a"), reads().read).seen).toEqual(["from a"]);
  expect(follower(held.of("/c"), reads().read).seen).toEqual([]);
  held.forget();
  expect(follower(held.of("/b"), reads().read).seen).toEqual([]);
});

test("a field cleared by a save goes from the held settings, a device field stays", () => {
  const settings = { defaultModel: "a/b", defaultVariant: "high", desktopLanAccessEnabled: true };
  expect(withSynced(settings, { defaultModel: "c/d" })).toEqual({ defaultModel: "c/d", desktopLanAccessEnabled: true });
});

test("an answer asked for early reaches a view that comes before it, with one request", async () => {
  const held = heldAnswer<string>();
  const { waiting, read } = reads();
  held.prime(read);
  held.prime(read);
  const view = follower(held, read);
  waiting[0]?.resolve("early");
  await answered();
  expect(view.seen).toEqual(["early"]);
  expect(waiting.length).toBe(1);
});

test("an answer asked for early shows at once in a view that comes after it", async () => {
  const held = heldAnswer<string>();
  const { waiting, read } = reads();
  held.prime(read);
  waiting[0]?.resolve("early");
  await answered();
  expect(follower(held, read).seen).toEqual(["early"]);
  expect(waiting.length).toBe(1);
});

test("a save that comes before the early answer wins over it", async () => {
  const held = heldAnswer<string>();
  const { waiting, read } = reads();
  held.prime(read);
  held.keep("saved");
  waiting[0]?.resolve("early");
  await answered();
  expect(follower(held, read).seen).toEqual(["saved"]);
});

test("a view asks again when the early request failed", async () => {
  const held = heldAnswer<string>();
  const { waiting, read } = reads();
  held.prime(read);
  waiting[0]?.reject(new Error("offline"));
  await answered();
  const view = follower(held, read);
  waiting[1]?.resolve("later");
  await answered();
  expect(view.seen).toEqual(["later"]);
});

test("an early request that got no answer for long does not hold back a new one", async () => {
  const held = heldAnswer<string>();
  const { waiting, read } = reads();
  const now = Date.now;
  held.prime(read);
  try {
    Date.now = () => now() + 6000;
    held.prime(read);
    const view = follower(held, read);
    waiting[1]?.resolve("second");
    await answered();
    expect(view.seen).toEqual(["second"]);
    expect(waiting.length).toBe(2);
  } finally {
    Date.now = now;
  }
});
