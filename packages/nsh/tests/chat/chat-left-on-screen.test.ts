import { signal } from "nsh";
import { expect, test } from "nsh/test";

import { chatLeftOnScreen, mountedChats, waitBeforeSkeleton } from "../../src/app/chat/chat-left-on-screen";

const opened = () => {
  const session = signal<string | null>(null);
  const findingPlace = signal(false);
  const mayCover = signal(false);
  const left = chatLeftOnScreen({ session, findingPlace, mayCover });
  const open = (id: string, hasRows: boolean) => {
    findingPlace.set(true);
    left();
    mayCover.set(hasRows);
    session.set(id);
    return left();
  };
  const place = () => {
    findingPlace.set(false);
    return left();
  };
  return { left, open, place, mayCover };
};

test("the chat just left covers the next one until that is placed", () => {
  const chat = opened();
  expect(chat.open("a", true)).toBeNull();
  expect(chat.place()).toBeNull();
  expect(chat.open("b", true)).toBe("a");
  expect(chat.place()).toBeNull();
  expect(chat.open("a", true)).toBe("b");
});

test("a chat left does not come back after a skeleton or an empty chat", () => {
  const chat = opened();
  chat.open("a", true);
  chat.place();
  expect(chat.open("b", false)).toBeNull();
  chat.mayCover.set(true);
  expect(chat.left()).toBeNull();
});

test("a chat passed through before it was placed never covers the next one", () => {
  const chat = opened();
  chat.open("a", true);
  chat.place();
  expect(chat.open("b", true)).toBe("a");
  expect(chat.open("c", true)).toBe("a");
});

test("the chat left goes once its text is no longer kept, however fast the next ones are passed", () => {
  const chat = opened();
  chat.open("a", true);
  chat.place();
  expect(["b", "c", "d", "e"].map((id) => chat.open(id, true))).toEqual(["a", "a", "a", null]);
  chat.place();
  expect(chat.open("f", true)).toBe("e");
});

test("only the open chat and the one just left stay mounted, the left one until the next is placed", () => {
  const chat = opened();
  chat.open("a", true);
  expect(mountedChats("a", chat.place())).toEqual(["a"]);
  expect(mountedChats("b", chat.open("b", true))).toEqual(["a", "b"]);
  expect(mountedChats("c", chat.open("c", true))).toEqual(["a", "c"]);
  expect(mountedChats("a", chat.open("a", true))).toEqual(["a"]);
  chat.open("b", true);
  expect(mountedChats("b", chat.place())).toEqual(["b"]);
  expect(mountedChats(null, null)).toEqual([]);
});

test("a skeleton waits for a quick read, but not for the first chat or once its rows came", async () => {
  const sessionId = signal<string | null>("a");
  const pending = signal(true);
  let timeIsUp = () => {};
  const waiting = waitBeforeSkeleton({ sessionId, pending }, (done) => {
    timeIsUp = done;
    return () => {};
  });
  expect(waiting()).toBe(false);
  sessionId.set("b");
  expect(waiting()).toBe(true);
  pending.set(false);
  expect(waiting()).toBe(false);
  pending.set(true);
  await Promise.resolve();
  timeIsUp();
  expect(waiting()).toBe(false);
  sessionId.set("a");
  expect(waiting()).toBe(true);
});
