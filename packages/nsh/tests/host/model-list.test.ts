import { expect, test } from "nsh/test";

import { readModelList } from "../../src/host/model-list";
import { isJsonObject, type JsonObject, type JsonValue } from "../../src/lib/question-input";

const model = (id: string, more: JsonObject = {}) => ({
  id, name: `Name "${id}" },"models":{ ї`, tool_call: true, modalities: { input: ["text", "image"], output: ["text"] },
  cost: { input: 1.25, output: 10 }, limit: { context: 200000, output: 32000 }, release_date: "2026-01-02", ...more,
});
const list = {
  openai: { id: "openai", models: { "gpt-6": model("gpt-6"), "gpt-6-mini": model("gpt-6-mini", { cost: null, knowledge: "2025-09" }) } },
  empty: { id: "empty", models: {} },
  Router: { models: { "openai/gpt-6": model("openai/gpt-6"), "{odd}": model("{odd}", { structured_output: false }) } },
};
const same = (value: JsonValue) => expect(readModelList(JSON.stringify(value))).toEqual(value);

test("the list of models reads as JSON.parse reads it", () => same(list));

test("the list of models parses a provider's models only when they are read", () => {
  const read = Object.entries(readModelList(JSON.stringify(list)) ?? {});
  expect(read.map(([, provider]) => Object.getOwnPropertyDescriptor(provider, "models")?.get !== undefined)).toEqual([true, true, true]);
});

test("the list of models keeps equal values of different providers once", () => {
  // SAFETY: the text above has this shape.
  const read = readModelList(JSON.stringify(list)) as typeof list;
  const first = read.openai.models["gpt-6"];
  const other = read.Router.models["openai/gpt-6"];
  expect(first.limit).toBe(other.limit);
  expect(first.modalities.input).toBe(other.modalities.input);
  expect(read.openai.models["gpt-6"]).toEqual(first);
});

test("the list of models finds every model where its cuts miss", () => {
  const modelsOf = (value: JsonValue) => Object.entries(value ?? {})
    .flatMap(([key, provider]) => (isJsonObject(provider) && provider.models !== undefined ? [[key, provider.models]] : []));
  for (const value of [
    { after: { id: "after", models: { a: model("a") }, extra: { k: 1 } } },
    { first: { id: "first", models: { a: model("a") } }, second: { id: "second", extra: { k: { z: 1 } } } },
    { first: { models: { a: model("a"), b: { id: "b", models: { q: { z: 1 } } } } } },
  ]) expect(modelsOf(readModelList(JSON.stringify(value)))).toEqual(modelsOf(value));
});

test("the list of models reads other shapes whole", () => {
  same({});
  same(null);
  same([1]);
  same({ first: { id: "first" }, second: { id: "second", models: { a: model("a") } } });
  same({ after: { models: { a: model("a") }, doc: "last" }, next: { models: {} } });
  same({ nested: { id: "nested", models: { models: { id: "models", models: { a: 1 } }, b: model("b") } }, next: { models: { c: 1 } } });
  expect(JSON.stringify(readModelList(JSON.stringify(list, null, 2)))).toBe(JSON.stringify(list));
  expect(() => readModelList("{")).toThrow();
});
