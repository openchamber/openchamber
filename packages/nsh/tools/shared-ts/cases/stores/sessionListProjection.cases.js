import { describe, expect, test } from "bun:test";
import { memoizeSessionListProjection } from "@/stores/sessionListProjection";

describe("memoizeSessionListProjection", () => {
  test("same inputs reuse the result", () => {
    const calls = [];
    const list = [1, 2, 3];
    const project = memoizeSessionListProjection((items, factor) => {
      calls.push([items, factor]);
      return items.map((item) => item * factor);
    });
    const first = project(list, 2);
    const second = project(list, 2);
    expect([first, second, first === second, calls.length]);
  });
  test("equal but new array recomputes", () => {
    let count = 0;
    const project = memoizeSessionListProjection((items) => {
      count += 1;
      return items.length;
    });
    project([1]);
    project([1]);
    expect(count);
  });
  test("changed primitive recomputes then caches only the latest", () => {
    const seen = [];
    const project = memoizeSessionListProjection((a) => {
      seen.push(a);
      return a.toUpperCase();
    });
    expect([project("x"), project("y"), project("x"), project("x")]);
    expect(seen);
  });
  test("NaN and signed zero use Object.is", () => {
    let count = 0;
    const project = memoizeSessionListProjection((value) => {
      count += 1;
      return value;
    });
    project(Number.NaN);
    project(Number.NaN);
    project(0);
    project(-0);
    expect(count);
  });
  test("no inputs", () => {
    let count = 0;
    const project = memoizeSessionListProjection(() => {
      count += 1;
      return { n: count };
    });
    expect([project(), project(), count]);
  });
  test("undefined inputs", () => {
    let count = 0;
    const project = memoizeSessionListProjection((a, b) => {
      count += 1;
      return [a, b];
    });
    project(undefined, null);
    project(undefined, null);
    project(null, undefined);
    expect(count);
  });
  test("undefined result is cached", () => {
    let count = 0;
    const project = memoizeSessionListProjection((key) => {
      count += 1;
      return key ? undefined : null;
    });
    expect([project("a"), project("a"), count]);
  });
});
