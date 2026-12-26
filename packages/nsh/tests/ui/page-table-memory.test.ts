import { expect, test } from "bun:test";

import { createTableMemory } from "../../src/web/page/markdown/table-memory";

test("a table that comes back finds its columns until a font loads", () => {
  const memory = createTableMemory();
  memory.remember("a", { natural: [40, 60], available: 300 }, memory.fonts());
  expect(memory.find("a")).toEqual({ natural: [40, 60], available: 300 });
  memory.fontsLoaded();
  expect(memory.find("a")).toBeUndefined();
});

test("columns read before a font loaded are not kept after it", () => {
  const memory = createTableMemory();
  const before = memory.fonts();
  memory.fontsLoaded();
  memory.remember("a", { natural: [40, 60], available: 300 }, before);
  expect(memory.find("a")).toBeUndefined();
});

test("a table that was not on the screen is not kept", () => {
  const memory = createTableMemory();
  memory.remember("a", { natural: [1, 0], available: 300 }, memory.fonts());
  memory.remember("b", { natural: [40], available: 0 }, memory.fonts());
  memory.remember("", { natural: [40], available: 300 }, memory.fonts());
  expect([memory.find("a"), memory.find("b"), memory.find("")]).toEqual([undefined, undefined, undefined]);
});

test("the tables used longest ago go first", () => {
  const memory = createTableMemory();
  for (let i = 0; i < 201; i++) memory.remember(String(i), { natural: [40], available: 300 }, memory.fonts());
  expect(memory.find("0")).toBeUndefined();
  expect(memory.find("200")).toBeDefined();
});
