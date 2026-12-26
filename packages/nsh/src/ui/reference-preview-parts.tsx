import { Text, View, type JSX } from "nsh";

import { REFERENCE_META_TEXT } from "@/components/references/referencePickerItems";
import type { RepositoryReference } from "@/lib/api/types";

import { t } from "../lib/i18n";
import { Icon } from "./icon";
import { part, tokenOf, type StateLookIcon } from "./reference-preview-model";
import { ScrollableOverlay } from "./scrollable-overlay";
import { useReferenceImagePreview } from "./use-reference-image-preview";

const lookIcon = (icon: StateLookIcon) => {
  switch (icon) {
    case "record-circle":
      return <Icon name="record-circle" class="size-3.5" />;
    case "checkbox-circle":
      return <Icon name="checkbox-circle" class="size-3.5" />;
    case "close-circle":
      return <Icon name="close-circle" class="size-3.5" />;
    case "file-copy":
      return <Icon name="file-copy" class="size-3.5" />;
    case "git-merge":
      return <Icon name="git-merge" class="size-3.5" />;
    case "git-close-pull-request":
      return <Icon name="git-close-pull-request" class="size-3.5" />;
    case "git-pr-draft":
      return <Icon name="git-pr-draft" class="size-3.5" />;
    case "chat-check":
      return <Icon name="chat-check" class="size-3.5" />;
    case "discuss":
      return <Icon name="discuss" class="size-3.5" />;
    case "chat-off":
      return <Icon name="chat-off" class="size-3.5" />;
    case "checkbox-blank-circle":
      return <Icon name="checkbox-blank-circle" class="size-3.5" />;
    default:
      return <Icon name="git-pull-request" class="size-3.5" />;
  }
};

export function StatePill(props: { icon: StateLookIcon; color: string; label: string; trailing?: JSX.Element; testID?: string }) {
  const token = () => tokenOf(props.color);
  return (
    <View testID={props.testID} class={`h-6 shrink-0 flex-row items-center gap-1 rounded-full px-2 text-${token()} bg-${token()}/14`}>
      {lookIcon(props.icon)}
      <Text class={`text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] font-medium text-${token()}`}>{props.label}</Text>
      {props.trailing}
    </View>
  );
}
export function ChangeFlags(props: { reference: RepositoryReference; testID?: string }) {
  return () => {
    const reference = props.reference;
    if (reference.kind !== "pull") return null;
    const flags = [
      reference.workInProgress && !reference.draft ? t("references.picker.preview.wip") : null,
      reference.private ? t("references.picker.preview.private") : null,
    ].filter((flag): flag is string => flag !== null);
    if (flags.length === 0 && !reference.topic) return null;
    return (
      <View testID={props.testID} class="min-w-0 flex-row flex-wrap items-center gap-1.5">
        {flags.map((flag) => (
          <View class="h-5 shrink-0 items-center justify-center rounded-full bg-surface-muted px-2">
            <Text class="text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">{flag}</Text>
          </View>
        ))}
        {reference.topic ? (
          <Text class={`min-w-0 truncate text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] ${REFERENCE_META_TEXT}`}>
            {t("references.picker.preview.topic", { topic: reference.topic })}
          </Text>
        ) : null}
      </View>
    );
  };
}
export function PreviewFrame(props: { pinned: boolean; header: JSX.Element; meta: JSX.Element; footer: JSX.Element; children: JSX.Element; testID?: string }) {
  const imagePreview = useReferenceImagePreview();
  if (!props.pinned) {
    return (
      <View testID={props.testID} class="flex-col gap-4">
        <View testID={part(props.testID, "header")} class="flex-col gap-2">
          {props.header}
        </View>
        <View testID={part(props.testID, "meta")} class="border-b border-edge pb-4">
          {props.meta}
        </View>
        {props.children}
        <View testID={part(props.testID, "footer")} class="rounded-lg border border-edge px-3 py-2.5">
          {props.footer}
        </View>
        {imagePreview.viewer}
      </View>
    );
  }
  return (
    <View testID={props.testID} class="h-full min-h-0 flex-col">
      <View class="shrink-0 border-b border-edge px-6 pb-4 pt-5">
        <View testID={part(props.testID, "header")} class="flex-col gap-2">
          {props.header}
        </View>
      </View>
      <ScrollableOverlay testID={part(props.testID, "scroll")} disableHorizontal outerClass="min-h-0 flex-1" contentClass="px-6 pb-5 pt-4">
        <View class="flex-col gap-4">
          <View testID={part(props.testID, "meta")} class="border-b border-edge pb-4">
            {props.meta}
          </View>
          {props.children}
        </View>
      </ScrollableOverlay>
      <View testID={part(props.testID, "footer")} class="shrink-0 border-t border-edge px-6 py-3">
        {props.footer}
      </View>
      {imagePreview.viewer}
    </View>
  );
}
