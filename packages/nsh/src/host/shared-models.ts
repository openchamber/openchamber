import { platform } from "nsh";
import { SharedModels, type ModelList } from "openchamber-native";

import type { ModelMetadata } from "@/types";

import type { JsonObject } from "../lib/question-input";

type Source = Pick<ModelList, "keys" | "model" | "size">;

const FIELDS: ReadonlyArray<keyof ModelMetadata> = [
  "id", "providerId", "name", "tool_call", "reasoning", "temperature", "attachment", "structured_output",
  "modalities", "cost", "limit", "knowledge", "release_date", "last_updated",
];

type Later = { list: ModelMap; key: string };
const LATER = Object.defineProperties({}, Object.fromEntries(FIELDS.map((name) => [name, {
  get(this: Later) { return this.list.get(this.key)?.[name]; },
}])));

function modelLater(list: ModelMap, key: string): ModelMetadata {
  const later = Object.create(LATER);
  later.list = list;
  later.key = key;
  return later;
}

export class ModelMap extends Map<string, ModelMetadata> {
  readonly #list: Source;
  readonly #asked = new Map<string, ModelMetadata | undefined>();
  #walk: Array<[string, ModelMetadata]> | undefined;

  constructor(list: Source) {
    super();
    this.#list = list;
  }

  override get size(): number {
    return this.#list.size();
  }

  override get(key: string): ModelMetadata | undefined {
    if (this.#asked.has(key)) return this.#asked.get(key);
    const text = this.#list.model(key);
    const model: ModelMetadata | undefined = text ? JSON.parse(text) : undefined;
    this.#asked.set(key, model);
    return model;
  }

  override has(key: string): boolean {
    return this.get(key) !== undefined;
  }

  override entries(): MapIterator<[string, ModelMetadata]> {
    this.#walk ??= this.#list.keys().map((key) => [key, modelLater(this, key)]);
    return this.#walk.values();
  }

  override [Symbol.iterator](): MapIterator<[string, ModelMetadata]> {
    return this.entries();
  }
}

const PLACEHOLDER = "openchamber-shared-list";
const waiting = new Map<string, ModelMap>();
let taken = 0;
let adopted = false;

export const adoptSharedModels = (): void => { adopted = true; };

export async function sharedModelList(expectedBase: string | null): Promise<JsonObject | null> {
  if (!adopted || platform.os === "web") return null;
  const list = await SharedModels.load(expectedBase).catch(() => null);
  if (!list) return null;
  taken += 1;
  waiting.set(`${PLACEHOLDER}/${taken}`, new ModelMap(list));
  return { [PLACEHOLDER]: { models: { [taken]: {} } } };
}

export function sharedModelsBehind(metadata: ReadonlyMap<string, ModelMetadata>): ModelMap | null {
  if (metadata.size !== 1) return null;
  const [key = ""] = metadata.keys();
  const list = waiting.get(key) ?? null;
  if (list) waiting.clear();
  return list;
}
