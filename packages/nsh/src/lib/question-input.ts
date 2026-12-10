export type AskedOption = { label: string };

export type AskedQuestion = {
  question: string;
  header?: string;
  options: AskedOption[];
};

export type QuestionListResult = { success: true; data: unknown[] } | { success: false };

type JsonObject = { [key: string]: unknown };

function isObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isPlainObject(value: unknown): value is JsonObject {
  if (!isObject(value)) return false;
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function decodeJsonText(value: unknown): unknown {
  if (typeof value !== "string") return value;
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
}

function recordCopy(value: JsonObject): JsonObject {
  const copy: JsonObject = {};
  for (const key of Object.keys(value)) {
    if (key !== "__proto__") copy[key] = value[key];
  }
  return copy;
}

export function parseQuestionList(value: unknown): QuestionListResult {
  const decoded = decodeJsonText(value);
  if (Array.isArray(decoded)) return { success: true, data: [...decoded] };
  if (isPlainObject(decoded)) return { success: true, data: [recordCopy(decoded)] };
  return { success: false };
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
  return typeof item.header === "string"
    ? { question, header: item.header, options }
    : { question, options };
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
