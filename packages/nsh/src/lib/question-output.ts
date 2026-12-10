import { askedQuestions } from "./question-input";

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

function isStringList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

function recordedAnswers(metadata: unknown): string[][] | null {
  if (typeof metadata !== "object" || metadata === null || Array.isArray(metadata)) return null;
  const answers = "answers" in metadata ? metadata.answers : undefined;
  return Array.isArray(answers) && answers.every(isStringList) ? answers : null;
}

function answerText(answer: readonly string[], unansweredLabel: string): string {
  const picked = answer.filter((value) => value.length > 0);
  return picked.length > 0 ? picked.join(", ") : unansweredLabel;
}

export function questionAnswersForCall(
  metadata: unknown,
  input: unknown,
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
