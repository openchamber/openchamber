import { signal } from "nsh";
import { expect, test } from "nsh/test";

import { chatLeftOnScreen } from "../../src/app/chat/chat-left-on-screen";

const opened = () => {
  const session = signal<string | null>(null);
  const findingPlace = signal(false);
  const placeholder = signal(false);
  const rows = signal(false);
  const left = chatLeftOnScreen({ session, findingPlace, showsPlaceholder: placeholder, hasRows: rows });
  const open = (id: string, hasRows: boolean) => {
    findingPlace.set(true);
    left();
    placeholder.set(!hasRows);
    rows.set(hasRows);
    session.set(id);
    return left();
  };
  const place = () => {
    findingPlace.set(false);
    return left();
  };
  return { left, open, place, placeholder, rows };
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
  chat.placeholder.set(false);
  expect(chat.left()).toBeNull();
  chat.rows.set(true);
  expect(chat.left()).toBeNull();
});

test("a chat passed through before it was placed never covers the next one", () => {
  const chat = opened();
  chat.open("a", true);
  chat.place();
  expect(chat.open("b", true)).toBe("a");
  expect(chat.open("c", true)).toBe("a");
});
