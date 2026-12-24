import { signal } from "nsh";
import { expect, test } from "nsh/test";

import { heldFigures } from "../../src/app/chat/held-figures";

const column = () => {
  const session = signal<string | null>("a");
  const own = signal("");
  const timers = new Set<() => void>();
  const { held, settle } = heldFigures(session, (run) => {
    timers.add(run);
    return () => { timers.delete(run); };
  });
  const figures = held(() => `${session()} ${own()}`);
  const read = (value: string) => {
    own.set(value);
    settle(session());
  };
  read("10s");
  figures();
  const open = (id: string | null) => {
    session.set(id);
    own.set("");
    settle(null);
    return figures();
  };
  return { figures, open, read, timers };
};

test("the figures of the chat left stay until those of the next one are read", () => {
  const chat = column();
  expect(chat.figures()).toBe("a 10s");
  expect(chat.open("b")).toBe("a 10s");
  chat.read("20s");
  expect(chat.figures()).toBe("b 20s");
  expect(chat.timers.size).toBe(0);
});

test("clicking through chats does not hold the first one's figures longer", () => {
  const chat = column();
  chat.open("b");
  const [first] = chat.timers;
  expect(chat.open("c")).toBe("a 10s");
  expect([...chat.timers]).toEqual([first]);
  first?.();
  expect(chat.figures()).toBe("c ");
  chat.read("30s");
  expect(chat.open("a")).toBe("c 30s");
});

test("a draft or a working chat shows its own at once", () => {
  const chat = column();
  expect(chat.open(null)).toBe("null ");
});
