import { Text, View } from "nsh";
import type { JSX } from "nsh";

import { hasRightToLeftText, isolateInsertedText } from "@/lib/i18n/textDirection";


const PROJECT_PLACEHOLDER = "{project}";
const NO_BREAK_SPACE = "\u00a0";
const WORD_JOINER = "\u2060";

export const keepTrailingSpace = (text: string): string => text.replace(/ $/, `${NO_BREAK_SPACE}${WORD_JOINER}`);

export function renderDraftTitle(
  template: string,
  projectLabel: string | null,
  options?: { testID?: string },
): JSX.Element {
  const projectIndex = template.indexOf(PROJECT_PLACEHOLDER);
  if (!projectLabel || projectIndex === -1) return template ? <Text>{template}</Text> : null;

  const prefix = template.slice(0, projectIndex);
  const suffix = template.slice(projectIndex + PROJECT_PLACEHOLDER.length);
  const id = (part: string) => options?.testID ? `${options.testID}-${part}` : undefined;
  const label = isolateInsertedText(projectLabel, hasRightToLeftText(template));
  // One text, as React's span: separate Text nodes are block elements in NSH, so their innerText
  // puts line breaks where React has the spaces around the project name.
  return (
    <Text testID={id("prefix")} class="max-w-full text-center">{`${prefix}${label}${suffix}`}</Text>
  );
}
