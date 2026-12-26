import { batch, signal } from "nsh";
import { expect, test } from "nsh/test";

import { placeholderUntilPlaced } from "../../src/app/chat/chat-placeholder";

const opened = (first = "b loads") => {
  const chat = { input: signal(first), findingPlace: signal(true), open: signal(true), covered: signal(false), hasRows: signal(false) };
  const drawn = placeholderUntilPlaced({
    ...chat,
    needed: (value) => value.endsWith("loads") || value.endsWith("empty"),
    outdated: (value) => !value.endsWith("loads") && !chat.open(),
    isLoading: (value) => value.endsWith("loads") || value.endsWith("loading"),
    loading: (value) => `${value}, loading`,
  });
  return { ...chat, drawn };
};

test("a skeleton stays until the next chat found its place, and does not come back while a later one looks for its own", () => {
  const { input, findingPlace, open, hasRows, drawn } = opened();
  expect(drawn()).toBe("b loads");
  open.set(false);
  input.set("a looks empty");
  expect(drawn()).toBe("b loads");
  batch(() => {
    open.set(true);
    hasRows.set(true);
    input.set("a has rows");
  });
  expect(drawn()).toBe("b loads");
  findingPlace.set(false);
  expect(drawn()).toBe("a has rows");
  findingPlace.set(true);
  input.set("c has rows");
  expect(drawn()).toBe("c has rows");
});

test("a skeleton gives way to an empty chat and to one that has messages but no rows", () => {
  const { input, drawn } = opened();
  expect(drawn()).toBe("b loads");
  input.set("a has only a model change");
  expect(drawn()).toBe("a has only a model change");
  input.set("c loads");
  expect(drawn()).toBe("c loads");
  input.set("c is empty");
  expect(drawn()).toBe("c is empty");
});

test("a skeleton that the chat before still covered is not drawn over the next one", () => {
  const { input, covered, hasRows, drawn } = opened();
  covered.set(true);
  expect(drawn()).toBe("b loads");
  batch(() => {
    covered.set(false);
    hasRows.set(true);
    input.set("c has rows");
  });
  expect(drawn()).toBe("c has rows");
});

test("a chat that counts as loaded a moment before its rows come has a skeleton again until it found its place", () => {
  const { input, findingPlace, hasRows, drawn } = opened();
  input.set("b is empty");
  batch(() => {
    hasRows.set(true);
    input.set("b has rows");
  });
  expect(drawn()).toBe("b has rows, loading");
  findingPlace.set(false);
  expect(drawn()).toBe("b has rows");
});

test("the first message of a new chat, which began with nothing to load, brings no skeleton", () => {
  const { input, hasRows, drawn } = opened("new is empty");
  batch(() => {
    hasRows.set(true);
    input.set("new has rows");
  });
  expect(drawn()).toBe("new is empty");
});
