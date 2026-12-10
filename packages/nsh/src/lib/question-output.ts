import { askedQuestions, isJsonObject, isJsonString, type JsonValue } from "./question-input";

export type QuestionAnswer = { question: string; answer: string };

export function parseQuestionOutput(output: string): QuestionAnswer[] | null {
  const match = output.match(/^User has answered your questions:\s*(.+?)\.\s*You can now/s);
  if (!match) return null;

  const pairs: QuestionAnswer[] = [];
  const pairRegex = /"([^"]+)"="([^"]*(?:[^"\\]|\\.)*)"/g;
  let pairMatch: RegExpExecArray | null;
  while ((pairMatch = pairRegex.exec(match[1])) !== null) {
    pairs.push({ question: pairMatch[1], answer: pairMatch[2] });
  }

  return pairs.length > 0 ? pairs : null;
}

function stringList(value: JsonValue | undefined): string[] | null {
  if (!Array.isArray(value)) return null;
  const list: string[] = [];
  for (const item of value) {
    if (!isJsonString(item)) return null;
    list.push(item);
  }
  return list;
}

function recordedAnswers(metadata: JsonValue | undefined): string[][] | null {
  if (!isJsonObject(metadata)) return null;
  const answers = metadata.answers;
  if (!Array.isArray(answers)) return null;
  const recorded: string[][] = [];
  for (const answer of answers) {
    const list = stringList(answer);
    if (!list) return null;
    recorded.push(list);
  }
  return recorded;
}

function answerText(answer: readonly string[], unansweredLabel: string): string {
  const picked = answer.filter((value) => value.length > 0);
  return picked.length > 0 ? picked.join(", ") : unansweredLabel;
}

export function questionAnswersForCall(
  metadata: JsonValue | undefined,
  input: JsonValue | undefined,
  output: string,
  unansweredLabel: string,
): QuestionAnswer[] | null {
  const recorded = recordedAnswers(metadata);
  const questions = askedQuestions(input).map((question) => question.question);
  if (recorded && questions.length > 0 && recorded.length === questions.length) {
    return questions.map((question, index) => ({ question, answer: answerText(recorded[index], unansweredLabel) }));
  }
  return parseQuestionOutput(output);
}
