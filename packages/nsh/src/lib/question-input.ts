export type JsonValue = null | string | number | boolean | JsonValue[] | JsonObject;
export type JsonObject = { [key: string]: JsonValue | undefined };

type QuestionListInput = JsonValue | symbol | (() => void) | undefined;

export type AskedOption = { label: string };

export type AskedQuestion = {
  question: string;
  header?: string | undefined;
  options: AskedOption[];
};

export type QuestionListResult = { success: true; data: JsonValue[] } | { success: false };

type DecodedJson = { ok: true; value: JsonValue } | { ok: false };

const stringValueOf = String.prototype.valueOf;

export function isJsonString(value: QuestionListInput): value is string {
  try {
    return stringValueOf.call(value) === value;
  } catch {
    return false;
  }
}

export function isJsonObject(value: QuestionListInput): value is JsonObject {
  return value !== undefined && value !== null && !Array.isArray(value)
    && Object(value) === value && !(value instanceof Function);
}

function isPlainObject(value: JsonObject): boolean {
  const constructor = value.constructor;
  if (!(constructor instanceof Function)) return true;
  const prototype = constructor.prototype;
  return isJsonObject(prototype) && Object.prototype.hasOwnProperty.call(prototype, "isPrototypeOf");
}

function recordCopy(value: JsonObject): JsonObject | null {
  if (!isPlainObject(value)) return null;
  if (Object.getOwnPropertySymbols(value).some((key) => Object.prototype.propertyIsEnumerable.call(value, key))) return null;
  const copy: JsonObject = {};
  for (const [key, item] of Object.entries(value)) {
    if (key !== "__proto__") copy[key] = item;
  }
  return copy;
}

function finiteJson(value: JsonValue | undefined): DecodedJson {
  if (Array.isArray(value)) {
    const items: JsonValue[] = [];
    for (const item of value) {
      const decoded = finiteJson(item);
      if (!decoded.ok) return decoded;
      items.push(decoded.value);
    }
    return { ok: true, value: items };
  }
  if (isJsonObject(value)) {
    const record = recordCopy(value);
    if (!record) return { ok: false };
    for (const [key, item] of Object.entries(record)) {
      const decoded = finiteJson(item);
      if (!decoded.ok) return decoded;
      record[key] = decoded.value;
    }
    return { ok: true, value: record };
  }
  if (value === null || value === true || value === false || isJsonString(value)) return { ok: true, value };
  return value !== undefined && Number.isFinite(value) ? { ok: true, value } : { ok: false };
}

function decodeJsonText(text: string): JsonValue {
  try {
    const parsed: JsonValue = JSON.parse(text);
    const decoded = finiteJson(parsed);
    return decoded.ok ? decoded.value : text;
  } catch {
    return text;
  }
}

export function parseQuestionList(value: QuestionListInput): QuestionListResult {
  const list = isJsonString(value) ? decodeJsonText(value) : value;
  if (Array.isArray(list)) return { success: true, data: [...list] };
  const record = isJsonObject(list) ? recordCopy(list) : null;
  return record ? { success: true, data: [record] } : { success: false };
}

function askedOptions(value: JsonValue | undefined): AskedOption[] {
  if (!Array.isArray(value)) return [];
  const options: AskedOption[] = [];
  for (const option of value) {
    if (!isJsonObject(option)) continue;
    const label = option.label;
    if (isJsonString(label)) options.push({ label });
  }
  return options;
}

function askedQuestion(item: JsonValue | undefined): AskedQuestion | null {
  if (!isJsonObject(item)) return null;
  const text = item.question;
  const question = isJsonString(text) ? text : "";
  const options = askedOptions(item.options);
  if (!("header" in item)) return { question, options };
  const header = item.header;
  return { question, header: isJsonString(header) ? header : undefined, options };
}

export function askedQuestions(input: JsonValue | undefined): AskedQuestion[] {
  if (!isJsonObject(input)) return [];
  const list = parseQuestionList(input.questions);
  if (!list.success) return [];
  const questions: AskedQuestion[] = [];
  for (const item of list.data) {
    const question = askedQuestion(item);
    if (question) questions.push(question);
  }
  return questions;
}
