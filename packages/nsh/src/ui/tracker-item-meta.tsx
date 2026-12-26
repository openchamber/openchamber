import { Text, View } from "nsh";

import { REFERENCE_META_TEXT, TRACKER_PRIORITY_KEYS } from "@/components/references/referencePickerItems";
import { trackerPresentation } from "@/lib/trackers/presentation";
import { trackerStateGlyph } from "@/lib/trackers/stateLook";
import type { TrackerDescriptor, TrackerItemSummary } from "@/lib/trackers/types";

import { t } from "../lib/i18n";
import { cx } from "./class-names";
import { Icon } from "./icon";
import { icons, type IconName } from "./icons";
import { MetaRow } from "./reference-meta-editors";
import { ReferenceLabelChips } from "./reference-picker-row";
import { rowTooltip } from "./row-tooltip";

export type RelatedTrackerItemProps = {
  issue: TrackerItemSummary;
  onOpen?: (issue: TrackerItemSummary) => void;
  showAssignee?: boolean;
  testID?: string;
};

export type TrackerItemMetaProps = {
  issue: TrackerItemSummary;
  parent: TrackerItemSummary | null;
  assignee: string | null | undefined;
  updated: string | null;
  labels: { name: string; color: string | null }[];
  capabilities: Pick<TrackerDescriptor["capabilities"], "priority" | "fields">;
  onOpenIssue?: (issue: TrackerItemSummary) => void;
  testID?: string;
};

const META = "text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";

const META_GRID = { gridTemplateColumns: "fit-content(40%) minmax(0, 1fr)" };
const AUTO_DIRECTION = { writingDirection: "auto" } as const;
const isRegisteredIcon = (name: string): name is IconName => Object.hasOwn(icons, name);

const tokenClass = (color: string): string => {
  const token = /^var\(--([\w-]+)\)$/.exec(color)?.[1];
  return token ? `text-${token}` : "";
};

export function RelatedTrackerItem(props: RelatedTrackerItemProps) {
  return () => {
    const { issue, onOpen, testID } = props;
    const look = trackerStateGlyph(issue.state?.category);
    const assignee = props.showAssignee ? issue.assignee?.name : undefined;
    const content = (
      <>
        {isRegisteredIcon(look.icon) ? (
          <Icon testID={testID && `${testID}-glyph`} name={look.icon} class={cx("size-3.5 shrink-0", tokenClass(look.color))} />
        ) : null}
        <Text testID={testID && `${testID}-identifier`} class={cx("shrink-0 font-mono", REFERENCE_META_TEXT)}>{issue.identifier}</Text>
        <Text testID={testID && `${testID}-title`} class="min-w-0 shrink truncate text-start" style={AUTO_DIRECTION}>{issue.title}</Text>
        {assignee ? (
          <Text testID={testID && `${testID}-assignee`} class={cx("ms-auto shrink-0 ps-2", REFERENCE_META_TEXT)}>{assignee}</Text>
        ) : null}
      </>
    );
    const base = `w-full min-w-0 flex-row items-center gap-1.5 text-start text-muted-foreground ${META}`;
    if (!onOpen) return <View testID={testID} class={base}>{content}</View>;
    const name = [issue.identifier, issue.title, assignee].filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
    return (
      <View
        testID={testID}
        role="button"
        accessibilityLabel={name}
        accessibilityDescription={issue.title && issue.title !== name ? issue.title : undefined}
        onPress={() => onOpen(issue)}
        tooltip={rowTooltip(issue.title)}
        class={cx(base, "max-[1025px]:pointer-coarse:min-h-9 rounded-[4px] transition-colors hover:text-foreground focus-visible:bg-interactive-hover")}
      >
        {content}
      </View>
    );
  };
}

export function TrackerItemMeta(props: TrackerItemMetaProps) {
  return () => {
    const { issue, parent, assignee, updated, labels, capabilities, onOpenIssue, testID } = props;
    const fields = capabilities.fields ? issue.fields ?? [] : [];
    const priority = capabilities.priority && issue.priority && issue.priority !== "none" ? issue.priority : null;
    const containerKey = trackerPresentation(issue.provider).copy.containerMeta;
    return (
      <View testID={testID} class="grid w-full items-center gap-x-4 gap-y-1.5" style={META_GRID}>
        {parent ? (
          <MetaRow label={t("references.picker.preview.parent")}>
            <RelatedTrackerItem testID={testID && `${testID}-parent`} issue={parent} onOpen={onOpenIssue} />
          </MetaRow>
        ) : null}
        {assignee ? <MetaRow label={t("references.picker.preview.assignee")}>{assignee}</MetaRow> : null}
        {issue.container ? (
          <MetaRow label={t(containerKey === "references.picker.preview.team" ? containerKey : "references.picker.preview.container")}>{issue.container.name}</MetaRow>
        ) : null}
        {priority ? <MetaRow label={t("references.picker.preview.priority")}>{t(TRACKER_PRIORITY_KEYS[priority])}</MetaRow> : null}
        {fields.map((field, index) => (
          <>
            <Text testID={testID && `${testID}-field-${index}-label`} class={cx("min-w-0 text-start", META, REFERENCE_META_TEXT)} style={AUTO_DIRECTION}>{field.label}</Text>
            <Text testID={testID && `${testID}-field-${index}-value`} class={`min-w-0 text-start text-muted-foreground ${META}`} style={AUTO_DIRECTION}>{field.value}</Text>
          </>
        ))}
        {updated ? <MetaRow label={t("references.picker.preview.updated")}>{updated}</MetaRow> : null}
        {labels.length > 0 ? (
          <MetaRow label={t("references.picker.preview.labels")}><ReferenceLabelChips labels={labels} /></MetaRow>
        ) : null}
      </View>
    );
  };
}
