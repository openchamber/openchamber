import { Scroll, Text, View } from "nsh";
import type { JSX } from "nsh";

import { hasRightToLeftText, isolateInsertedText } from "@/lib/i18n/textDirection";

import { template } from "../lib/i18n";
import { cx } from "./class-names";
import { DraftPresetChips } from "./draft-preset-chips";
import { DraftProjectName } from "./draft-project-name";

const PROJECT_PLACEHOLDER = "{project}";
const HEADING = "w-full text-balance text-center text-[30px] leading-[36px] font-normal tracking-tight text-foreground";

type Starter = { submitText: string; ref: { type: "command" | "skill" } };

export type DraftWelcomeProps = {
  exiting?: boolean;
  startersHidden?: boolean;
  projectLabel?: string | null;
  draftHeading?: string;
  requestPresetSubmit?: (text: string, type: "command" | "skill") => void;
  draftStarters?: Parameters<typeof DraftPresetChips>[0]["draftStarters"];
  deviceIsMobile?: boolean;
  testID?: string;
};


const renderDraftTitle = (heading: string, projectLabel: string | null, testID: string | undefined): JSX.Element => {
  if (!projectLabel) return <Text class={HEADING}>{heading}</Text>;
  const projectIndex = heading.indexOf(PROJECT_PLACEHOLDER);
  if (projectIndex === -1) return <Text class={HEADING}>{heading}</Text>;
  return (
    <View class={`flex-row flex-wrap items-baseline justify-center ${HEADING}`}>
      {/* The spaces beside the project are margins (a quarter of the 30px heading), not characters:
          NSH does not measure a text's edge spaces, so "in" and the project ran together. */}
      <Text class={`min-w-0 shrink ${/\s$/.test(heading.slice(0, projectIndex)) ? "me-[0.46875rem]" : ""}`}>{heading.slice(0, projectIndex).trimEnd()}</Text>
      <DraftProjectName
        testID={testID}
        label={isolateInsertedText(projectLabel, hasRightToLeftText(heading))}
        trailingText={heading.slice(projectIndex + PROJECT_PLACEHOLDER.length)}
      />
    </View>
  );
};

export function DraftWelcome(props: DraftWelcomeProps) {
  const id = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);
  const projectLabel = () => props.projectLabel ?? null;
  const heading = () => props.draftHeading
    ?? (projectLabel() ? template("chat.emptyState.draftTitleWithProject") : template("chat.emptyState.draftTitle"));

  return (
    <Scroll
      testID={props.testID}
      class={cx(
        "min-h-0 flex-1 transition-opacity duration-[120ms] ease-out motion-reduce:transition-none",
        props.exiting && "pointer-events-none opacity-0",
      )}
      contentClass="min-h-full flex-col items-center justify-center px-6"
    >
      <View testID={id("heading")} role="header" class="w-full items-center">
        {renderDraftTitle(heading(), projectLabel(), id("project"))}
      </View>
      <View class={cx("w-full items-center", props.startersHidden && "hidden")} accessibilityElementsHidden={props.startersHidden ? true : undefined}>
        <DraftPresetChips
          testID={id("starters")}
          onSubmit={(starter: Starter) => props.requestPresetSubmit?.(starter.submitText, starter.ref.type)}
          draftStarters={props.draftStarters}
          deviceIsMobile={props.deviceIsMobile}
          class="mt-8 max-w-md"
        />
      </View>
    </Scroll>
  );
}
