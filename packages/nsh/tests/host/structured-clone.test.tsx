import "../../src/host/install";

import { expect, test } from "nsh/test";

import { parseBindingResponse } from "../../../web/server/lib/source-control/binding-contract";

test("structuredClone copies nested values, dates, maps and cycles, and refuses a function", () => {
  const source = { list: [1, { deep: "value" }], at: new Date(5), map: new Map([["key", { n: 1 }]]), missing: undefined };
  const copy = structuredClone(source);
  expect(copy).toEqual(source);
  expect(copy.list === source.list).toBe(false);
  expect(copy.map.get("key") === source.map.get("key")).toBe(false);

  const loop = new Map<string, object>();
  loop.set("self", loop);
  const copied = structuredClone(loop);
  expect(copied.get("self") === copied).toBe(true);
  expect(() => structuredClone({ run: () => undefined })).toThrow("could not be cloned");
});

test("a repository binding the server sends is read", () => {
  const binding = { repositoryId: "repo", configRevision: "cfg", revision: 1, state: "bound" as const, auxiliary: [], remotes: [], providers: [] };
  expect(parseBindingResponse(binding)).toEqual(binding);
});
