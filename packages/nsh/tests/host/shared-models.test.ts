import { expect, test } from "nsh/test";

import "../../src/host/install";
import "@/stores/useConfigStore";
import { ensureModelsMetadataFetch, resolveModelMetadata } from "@/stores/config/metadata";
import type { ModelMetadata } from "@/types";

import { ModelMap } from "../../src/host/shared-models";

const answer = {
  First: { id: "OpenAI", models: {
    a: { id: "other", name: "A", cost: null, limit: { context: 5 }, tool_call: "yes", reasoning: false, knowledge: "2025-09" },
    bad: { modalities: { input: [1] } },
    half: { modalities: { input: ["text"], output: null }, extra: 1, last_updated: "2026-01-02" },
  } },
  Second: { models: { "x/y": {}, a: { release_date: "2026-03-04" } } },
  third: { id: "third" },
};
const TEXTS = [
  ["openai/a", '{"id":"other","providerId":"OpenAI","name":"A","cost":null,"limit":{"context":5},"reasoning":false,"knowledge":"2025-09"}'],
  ["openai/half", '{"id":"half","providerId":"OpenAI","modalities":{"input":["text"]},"last_updated":"2026-01-02"}'],
  ["second/a", '{"id":"a","providerId":"Second","release_date":"2026-03-04"}'],
  ["second/x/y", '{"id":"x/y","providerId":"Second"}'],
];
const source = () => {
  const asked: string[] = [];
  const texts = new Map(TEXTS.map(([key, text]) => [key, text]));
  const map = new ModelMap({
    size: () => texts.size,
    keys: () => [...texts.keys()],
    model: (key: string) => {
      asked.push(key);
      return texts.get(key) ?? null;
    },
  });
  return { asked, map };
};

test("the shared list of models holds what packages/ui makes of the server's answer", async () => {
  const before = globalThis.fetch;
  globalThis.fetch = async () => Response.json(answer);
  const made = await new Promise<Map<string, ModelMetadata>>((resolve) => { ensureModelsMetadataFetch(() => new Map(), resolve); });
  globalThis.fetch = before;
  const { map } = source();
  expect([...made.keys()].sort()).toEqual([...map].map(([key]) => key));
  expect(map.size).toBe(made.size);
  for (const [key, model] of made) expect(JSON.parse(JSON.stringify(map.get(key)))).toEqual(JSON.parse(JSON.stringify(model)));
});

test("a window parses only the models it asks for, each once", () => {
  const { asked, map } = source();
  expect(map.get("openai/a")).toBe(map.get("openai/a"));
  expect(map.get("openai/none")).toBe(undefined);
  expect(map.has("openai/none")).toBe(false);
  expect(asked).toEqual(["openai/a", "openai/none"]);
});

test("a model of an unknown provider takes its dates from the only one with its name", () => {
  const { asked, map } = source();
  const model = { id: "half", modelID: "half", name: "Half", cost: [], capabilities: { tools: true, input: [], output: [] }, limit: { context: 1, output: 1 } };
  // SAFETY: resolveModelMetadata reads only these fields of a provider and its model.
  const providers = [{ id: "mine", models: [model] }] as never;
  expect(resolveModelMetadata(map, providers, "mine", "half")?.last_updated).toBe("2026-01-02");
  expect(asked).toEqual(["mine/half", "openai/half"]);
});
