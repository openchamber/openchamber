import { describe, expect, test } from "bun:test";
import {
  insertTodoBeforeCompleted,
  sortTodosWithCompletedLast,
  unfinishedDependencies,
  withTodoCompleted
} from "@/components/session/project-context/todoList";
const todo = (id, completed, dependsOn) => {
  const value = { id, text: `Todo ${id}`, completed, createdAt: 1 };
  if (dependsOn)
    value.dependsOn = dependsOn;
  return value;
};
const items = [todo("a", true), todo("b", false), todo("c", true), todo("d", false)];

describe("sortTodosWithCompletedLast", () => {
  test("mixed", () => {
    expect(sortTodosWithCompletedLast(items));
  });
  test("empty", () => {
    expect(sortTodosWithCompletedLast([]));
  });
  test("all completed", () => {
    expect(sortTodosWithCompletedLast([todo("x", true), todo("y", true)]));
  });
});

describe("insertTodoBeforeCompleted", () => {
  test("before first completed", () => {
    expect(insertTodoBeforeCompleted([todo("b", false), todo("a", true)], todo("n", false)));
  });
  test("no completed appends", () => {
    expect(insertTodoBeforeCompleted([todo("b", false)], todo("n", false)));
  });
  test("empty list", () => {
    expect(insertTodoBeforeCompleted([], todo("n", false)));
  });
  test("first is completed", () => {
    expect(insertTodoBeforeCompleted([todo("a", true), todo("b", false)], todo("n", false)));
  });
});

describe("withTodoCompleted", () => {
  test("complete moves to end", () => {
    expect(withTodoCompleted([todo("b", false), todo("d", false), todo("a", true)], "b", true));
  });
  test("uncomplete moves before completed", () => {
    expect(withTodoCompleted([todo("b", false), todo("a", true), todo("c", true)], "c", false));
  });
  test("already in state", () => {
    expect(withTodoCompleted(items, "a", true));
  });
  test("unknown id", () => {
    expect(withTodoCompleted(items, "zzz", true));
  });
  test("empty list", () => {
    expect(withTodoCompleted([], "a", false));
  });
});

describe("unfinishedDependencies", () => {
  const byId = new Map(items.map((item) => [item.id, item]));
  test("no dependsOn", () => {
    expect(unfinishedDependencies(todo("x", false), byId));
  });
  test("mixed dependencies", () => {
    expect(unfinishedDependencies(todo("x", false, ["a", "b", "missing", "d"]), byId));
  });
  test("all finished", () => {
    expect(unfinishedDependencies(todo("x", false, ["a", "c"]), byId));
  });
  test("empty dependsOn", () => {
    expect(unfinishedDependencies(todo("x", false, []), byId));
  });
});
