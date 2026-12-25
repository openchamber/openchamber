import { expect, test } from "nsh/test";

import "../../src/host/install";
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
const same = async (value: JsonValue) => expect(await readModelList(JSON.stringify(value))).toEqual(value);

test("the list of models reads as JSON.parse reads it", () => same(list));

test("the list of models lets other work run while it is read", async () => {
  const long = Object.fromEntries(Array.from({ length: 100 }, (_, at) => [`p${at}`, {
    id: `p${at}`, models: Object.fromEntries(Array.from({ length: 200 }, (__, id) => [`m${id}`, model(`m${id}`)])),
  }]));
  let done = false;
  const reading = readModelList(JSON.stringify(long)).finally(() => { done = true; });
  for (let turn = 0; turn < 20; turn += 1) await Promise.resolve();
  expect(done).toBe(false);
  const read = await reading;
  expect(Object.keys(read ?? {}).length).toBe(100);
});

test("the list of models keeps equal values of different providers once", async () => {
  // SAFETY: the text above has this shape.
  const read = await readModelList(JSON.stringify(list)) as typeof list;
  const first = read.openai.models["gpt-6"];
  const other = read.Router.models["openai/gpt-6"];
  expect(first.limit).toBe(other.limit);
  expect(first.modalities.input).toBe(other.modalities.input);
});

test("the list of models finds every model where its cuts miss", async () => {
  const modelsOf = (value: JsonValue) => Object.entries(value ?? {})
    .flatMap(([key, provider]) => (isJsonObject(provider) && provider.models !== undefined ? [[key, provider.models]] : []));
  for (const value of [
    { after: { id: "after", models: { a: model("a") }, extra: { k: 1 } } },
    { first: { id: "first", models: { a: model("a") } }, second: { id: "second", extra: { k: { z: 1 } } } },
    { first: { models: { a: model("a"), b: { id: "b", models: { q: { z: 1 } } } } } },
  ]) expect(modelsOf(await readModelList(JSON.stringify(value)))).toEqual(modelsOf(value));
});

test("the list of models reads other shapes whole", async () => {
  await same({});
  await same(null);
  await same([1]);
  await same({ first: { id: "first" }, second: { id: "second", models: { a: model("a") } } });
  await same({ after: { models: { a: model("a") }, doc: "last" }, next: { models: {} } });
  await same({ nested: { id: "nested", models: { models: { id: "models", models: { a: 1 } }, b: model("b") } }, next: { models: { c: 1 } } });
  expect(JSON.stringify(await readModelList(JSON.stringify(list, null, 2)))).toBe(JSON.stringify(list));
  expect(await readModelList("{").catch(() => "refused")).toBe("refused");
});
