import { type JsonObject, type JsonValue } from "../lib/question-input";

const MODELS = '"models":{';
const PROVIDER_HEAD = /^"(?:[^"\\]|\\.)+":\{(?:"id":"(?:[^"\\]|\\.)*",)?$/;
const TEXTS = ["name", "knowledge", "release_date", "last_updated"];
const PARTS = ["cost", "limit"];

function createSharing() {
  const texts = new Map<JsonValue | undefined, JsonValue>();
  const parts = new Map<string, JsonValue>();
  const once = <Key,>(seen: Map<Key, JsonValue>, key: Key, value: JsonValue): JsonValue => {
    const known = seen.get(key);
    if (known !== undefined) return known;
    seen.set(key, value);
    return value;
  };
  return (models: JsonValue): JsonValue => {
    for (const model of Object.values(models ?? {})) {
      if (!model) continue;
      for (const name of TEXTS) if (model[name]) model[name] = once(texts, model[name], model[name]);
      for (const name of PARTS) if (model[name]) model[name] = once(parts, JSON.stringify(model[name]), model[name]);
      const kinds = model.modalities;
      if (kinds?.input) kinds.input = once(parts, JSON.stringify(kinds.input), kinds.input);
      if (kinds?.output) kinds.output = once(parts, JSON.stringify(kinds.output), kinds.output);
    }
    return models;
  };
}

export function readModelList(text: string): JsonValue {
  const list: JsonObject = {};
  const shareValues = createSharing();
  let last: { at: number; models: JsonValue } | undefined;
  let from = 1;
  for (let at = text.indexOf(MODELS); at >= 0;) {
    const next = text.indexOf(MODELS, at + MODELS.length);
    const end = next < 0 ? text.length - 1 : text.lastIndexOf('},"', next) + 1;
    const head = text.slice(from, at);
    if (!PROVIDER_HEAD.test(head) || text.slice(end - 2, end) !== "}}") return JSON.parse(text);
    const [[key, provider]]: [string, JsonObject][] = Object.entries(JSON.parse(`{${head}"models":{}}}`));
    const modelsAt = at + MODELS.length - 1;
    const read = () => {
      try {
        return JSON.parse(text.slice(modelsAt, end - 1));
      } catch {
        return JSON.parse(text)[key]?.models;
      }
    };
    Object.defineProperty(provider, "models", {
      enumerable: true,
      get: () => {
        if (last?.at !== modelsAt) last = { at: modelsAt, models: shareValues(read()) };
        return last.models;
      },
    });
    list[key] = provider;
    from = end + 1;
    at = next;
  }
  return from === text.length && text.startsWith("{") && text.endsWith("}") ? list : JSON.parse(text);
}
