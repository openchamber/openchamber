import { blockButtonCount, blockFields, blockQuestions, parseUiBlock } from '../uiBlocks/catalog';
import type { PageQuestions } from './received/answerReview';

export function sharePageQuestions(source: string): string[] {
  const parsed = parseUiBlock(source, true);
  return parsed.kind === 'ready' ? blockQuestions(parsed.root) : [];
}

export function sharePageForm(source: string): PageQuestions | null {
  const parsed = parseUiBlock(source, true);
  if (parsed.kind !== 'ready') return null;
  const questions = blockQuestions(parsed.root);
  const fields = blockFields(parsed.root).map((field, index) => ({ ...field, label: questions[index] ?? field.label }));
  return { fields, buttonCount: blockButtonCount(parsed.root) };
}
