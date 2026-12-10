export type AskedOption = { label: string };

export type AskedQuestion = {
  question: string;
  header?: string | undefined;
  options: AskedOption[];
};

export type QuestionListResult = { success: true; data: unknown[] } | { success: false };

type JsonObject = { [key: string]: unknown };

function isObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isPlainObject(value: unknown): value is JsonObject {
  if (!isObject(value)) return false;
  const constructor: unknown = value.constructor;
  if (typeof constructor !== "function") return true;
  const prototype: unknown = constructor.prototype;
  return isObject(prototype) && Object.prototype.hasOwnProperty.call(prototype, "isPrototypeOf");
}

function recordCopy(value: JsonObject): JsonObject | null {
  const copy: JsonObject = {};
  for (const key of Reflect.ownKeys(value)) {
    if (key === "__proto__" || !Object.prototype.propertyIsEnumerable.call(value, key)) continue;
    if (typeof key !== "string") return null;
    copy[key] = value[key];
  }
  return copy;
}

const notJson = Symbol("not JSON");

function jsonValue(value: unknown): unknown {
  if (typeof value === "string" || typeof value === "boolean" || value === null) return value;
  if (typeof value === "number") return Number.isFinite(value) ? value : notJson;
  if (Array.isArray(value)) {
    const items: unknown[] = [];
    for (const item of value) {
      const parsed = jsonValue(item);
      if (parsed === notJson) return notJson;
      items.push(parsed);
    }
    return items;
  }
  if (!isPlainObject(value)) return notJson;
  const record = recordCopy(value);
  if (!record) return notJson;
  for (const key of Object.keys(record)) {
    const parsed = jsonValue(record[key]);
    if (parsed === notJson) return notJson;
    record[key] = parsed;
  }
  return record;
}

function decodeJsonText(value: unknown): unknown {
  if (typeof value !== "string") return value;
  try {
    const parsed = jsonValue(JSON.parse(value));
    return parsed === notJson ? value : parsed;
  } catch {
    return value;
  }
}

export function parseQuestionList(value: unknown): QuestionListResult {
  const decoded = decodeJsonText(value);
  if (Array.isArray(decoded)) return { success: true, data: [...decoded] };
  if (!isPlainObject(decoded)) return { success: false };
  const record = recordCopy(decoded);
  return record ? { success: true, data: [record] } : { success: false };
}

function askedOptions(value: unknown): AskedOption[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((option) => (
    isObject(option) && typeof option.label === "string" ? [{ label: option.label }] : []
  ));
}

function askedQuestion(item: unknown): AskedQuestion | null {
  if (!isObject(item)) return null;
  const question = typeof item.question === "string" ? item.question : "";
  const options = askedOptions(item.options);
  if (!("header" in item)) return { question, options };
  return { question, header: typeof item.header === "string" ? item.header : undefined, options };
}

export function askedQuestions(input: unknown): AskedQuestion[] {
  if (!isObject(input)) return [];
  const list = parseQuestionList(input.questions);
  if (!list.success) return [];
  return list.data.flatMap((item) => {
    const question = askedQuestion(item);
    return question ? [question] : [];
  });
}
