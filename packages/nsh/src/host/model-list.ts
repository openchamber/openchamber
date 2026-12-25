import { isJsonObject, type JsonObject, type JsonValue } from "../lib/question-input";

const MODELS = '"models":{';
const PROVIDER_HEAD = /^"(?:[^"\\]|\\.)+":\{(?:"id":"(?:[^"\\]|\\.)*",)?$/;
const TEXTS = ["name", "knowledge", "release_date", "last_updated"];
const PARTS = ["cost", "limit"];
const SLICE_MS = 4;
const PAUSE_MS = 16;

function createSharing() {
  const texts = new Map<JsonValue | undefined, JsonValue>();
  const parts = new Map<string, JsonValue>();
  const once = <Key,>(seen: Map<Key, JsonValue>, key: Key, value: JsonValue): JsonValue => {
    const known = seen.get(key);
    if (known !== undefined) return known;
    seen.set(key, value);
    return value;
  };
  return (models: JsonValue | undefined): void => {
    for (const model of Object.values(models ?? {})) {
      if (!model) continue;
      for (const name of TEXTS) if (model[name]) model[name] = once(texts, model[name], model[name]);
      for (const name of PARTS) if (model[name]) model[name] = once(parts, JSON.stringify(model[name]), model[name]);
      const kinds = model.modalities;
      if (kinds?.input) kinds.input = once(parts, JSON.stringify(kinds.input), kinds.input);
      if (kinds?.output) kinds.output = once(parts, JSON.stringify(kinds.output), kinds.output);
    }
  };
}

const pause = () => new Promise<void>((resolve) => { setTimeout(resolve, PAUSE_MS); });

export async function readModelList(text: string): Promise<JsonValue> {
  const list: JsonObject = {};
  const shareValues = createSharing();
  let began = Date.now();
  let from = 1;
  for (let at = text.indexOf(MODELS); at >= 0;) {
    const next = text.indexOf(MODELS, at + MODELS.length);
    const end = next < 0 ? text.length - 1 : text.lastIndexOf('},"', next) + 1;
    const head = text.slice(from, at);
    if (!PROVIDER_HEAD.test(head) || text.slice(end - 2, end) !== "}}") return JSON.parse(text);
    let entry: JsonObject;
    try {
      entry = JSON.parse(`{${text.slice(from, end)}}`);
    } catch {
      return JSON.parse(text);
    }
    for (const [key, provider] of Object.entries(entry)) {
      shareValues(isJsonObject(provider) ? provider.models : null);
      list[key] = provider;
    }
    from = end + 1;
    at = next;
    if (!document.hidden && Date.now() - began >= SLICE_MS) {
      await pause();
      began = Date.now();
    }
  }
  return from === text.length && text.startsWith("{") && text.endsWith("}") ? list : JSON.parse(text);
}
