import { Text, View } from "nsh";
import type { JSX } from "nsh";

import { hasRightToLeftText, isolateInsertedText } from "@/lib/i18n/textDirection";


const PROJECT_PLACEHOLDER = "{project}";
const NO_BREAK_SPACE = "\u00a0";
const WORD_JOINER = "\u2060";

export const keepTrailingSpace = (text: string): string => text.replace(/ $/, `${NO_BREAK_SPACE}${WORD_JOINER}`);

function splitDraftTitle(template: string, projectLabel: string | null) {
  const projectIndex = template.indexOf(PROJECT_PLACEHOLDER);
  if (!projectLabel || projectIndex === -1) return { prefix: template, project: "", suffix: "" };
  return {
    prefix: template.slice(0, projectIndex),
    project: isolateInsertedText(projectLabel, hasRightToLeftText(template)),
    suffix: template.slice(projectIndex + PROJECT_PLACEHOLDER.length),
  };
}

/** The whole heading for its accessible name: a view inside a text is not part of the text's own. */
export function draftTitleLabel(template: string, projectLabel: string | null): string {
  const { prefix, project, suffix } = splitDraftTitle(template, projectLabel);
  return `${prefix}${project}${suffix}`;
}

export function renderDraftTitle(
  template: string,
  projectLabel: string | null,
  options?: { testID?: string },
): JSX.Element {
  const { prefix, project, suffix } = splitDraftTitle(template, projectLabel);
  if (!project) return template ? <Text>{template}</Text> : null;

  const id = (part: string) => options?.testID ? `${options.testID}-${part}` : undefined;
  // The name is a view of its own inside the text, as React's inline block: it never breaks and is cut at the column's edge.
  return (
    <Text testID={id("prefix")} class="max-w-full text-center">
      {prefix}<View testID={id("project")} class="max-w-full overflow-hidden" copyText={project}><Text class="whitespace-nowrap font-medium">{project}</Text></View>{suffix}
    </Text>
  );
}
