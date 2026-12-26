import { signal, Text, View } from "nsh";

import type { ReleaseNotesContent, ReleaseNotesGroupKey } from "@/components/update/releaseNotes";

import { t } from "../lib/i18n";
import { SimpleMarkdownRenderer } from "./markdown-renderer";

export type { ReleaseNotesContent };

const GROUP_PREVIEW = 3;

const GROUP_LABEL_KEYS = {
  new: "releaseNotes.group.new",
  improvements: "releaseNotes.group.improvements",
  fixes: "releaseNotes.group.fixes",
  sdk: "releaseNotes.group.sdk",
  misc: "releaseNotes.group.misc",
} as const satisfies Record<ReleaseNotesGroupKey, string>;

const MARKDOWN_CLASS = "text-[14px] leading-[23px] text-foreground";
// React's release notes force every markdown link to the primary accent rather than the markdown link color.
const MARKDOWN_LINK_CLASS = "text-primary-base hover:text-primary-base";
const GROUP_HEADING_CLASS = "mb-1.5 text-[12px] leading-[16px] font-medium uppercase tracking-wide text-muted-foreground";
const TEXT_BUTTON_CLASS = "text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-primary-base hover:underline";

const linkReleaseNoteMentions = (content: string) => content.replace(/(^|[^a-zA-Z0-9])@([a-zA-Z0-9-]+)/g, "$1[@$2](https://github.com/$2)");

function Markdown(props: { content: string }) {
  return <SimpleMarkdownRenderer content={linkReleaseNoteMentions(props.content)} linkClassName={MARKDOWN_LINK_CLASS} disableLinkSafety enableFileReferences={false} />;
}

function ReleaseGroup(props: { group: ReleaseNotesContent["groups"][number]; testID?: string }) {
  const expanded = signal(false);
  const hidden = () => props.group.bullets.length - GROUP_PREVIEW;
  const shown = () => (expanded() || hidden() <= 0 ? props.group.bullets : props.group.bullets.slice(0, GROUP_PREVIEW));
  const toggleLabel = () => (expanded() ? t("updateDialog.changelog.showLess") : t("updateDialog.changelog.showMore", { count: hidden() }));
  return (
    <View testID={props.testID}>
      <Text role="header" class={GROUP_HEADING_CLASS}>{t(GROUP_LABEL_KEYS[props.group.key])}</Text>
      <Markdown content={shown().map((bullet) => `- ${bullet}`).join("\n")} />
      {hidden() > 0 ? (
        <View
          testID={props.testID ? `${props.testID}-toggle` : undefined}
          role="button"
          accessibilityLabel={toggleLabel()}
          onPress={() => expanded.set(!expanded())}
          class="mt-1 mb-0.5 max-[1025px]:pointer-coarse:mb-0 max-[1025px]:pointer-coarse:min-h-9 max-[1025px]:pointer-coarse:justify-center self-start"
        >
          <Text class={TEXT_BUTTON_CLASS}>{toggleLabel()}</Text>
        </View>
      ) : null}
    </View>
  );
}

export type ReleaseNotesBodyProps = {
  notes: ReleaseNotesContent;
  folded: boolean;
  testID?: string;
};

export function ReleaseNotesBody(props: ReleaseNotesBodyProps) {
  const unfolded = signal(false);
  const foldGroups = () => props.folded && !unfolded() && props.notes.groups.length > 1;
  const groups = () => (foldGroups() ? props.notes.groups.slice(0, 1) : props.notes.groups);
  const part = (name: string) => (props.testID ? `${props.testID}-${name}` : undefined);
  return (
    <View testID={props.testID}>
      {props.notes.title ? <Text class="mb-2 text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] font-semibold text-foreground">{props.notes.title}</Text> : null}
      <View class={`gap-4 ${MARKDOWN_CLASS}`}>
        {props.notes.intro ? <Markdown content={props.notes.intro} /> : null}
        {groups().map((group) => <ReleaseGroup testID={part(`group-${group.key}`)} group={group} />)}
      </View>
      {foldGroups() ? (
        <View testID={part("folded")} class="mt-3 flex-row flex-wrap items-center gap-x-2 gap-y-1">
          {props.notes.groups.slice(1).map((group, index) => (
            <>
              {index > 0 ? <Text accessibilityElementsHidden class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">·</Text> : null}
              <Text class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">{`${t(GROUP_LABEL_KEYS[group.key])} ${group.bullets.length}`}</Text>
            </>
          ))}
          <View testID={part("show-all")} role="button" accessibilityLabel={t("releaseNotes.showAll")} onPress={() => unfolded.set(true)} class="max-[1025px]:pointer-coarse:min-h-9 max-[1025px]:pointer-coarse:justify-center">
            <Text class={TEXT_BUTTON_CLASS}>{t("releaseNotes.showAll")}</Text>
          </View>
        </View>
      ) : null}
    </View>
  );
}
