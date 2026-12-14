import { Image, Text, View } from "nsh";
import type { JSX } from "nsh";

import { FILE_TREE_BASE_PADDING_PX, FILE_TREE_INDENT_PX } from "@/components/views/files/fileTreeRow";
import type { FileTreeGitStatus } from "@/components/views/files/fileTreeRow";

import { direction, t } from "../lib/i18n";
import type { I18nKey } from "../lib/i18n";
import { formatNumberToLocaleString } from "../lib/i18n/intl";
import { cx } from "./class-names";
import { icons } from "./icons";
import { TooltipContent } from "./tooltip";

const MICRO = "text-[12px] leading-[17px]";
const ROW_END_FADE_WIDTH = 16;
const COUNT_FORMAT = { useGrouping: false, maximumFractionDigits: 20 } as const;

const GIT_STATUS_LETTERS = {
  "git-modified": { code: "M", colorClass: "text-status-warning", labelKey: "diffView.change.modified" },
  "git-added": { code: "A", colorClass: "text-status-success", labelKey: "diffView.change.new" },
  "git-deleted": { code: "D", colorClass: "text-status-error", labelKey: "diffView.change.deleted" },
} as const satisfies Record<FileTreeGitStatus, { code: string; colorClass: string; labelKey: I18nKey }>;

function partID(testID: string | undefined, part: string | number) {
  return testID === undefined ? undefined : `${testID}-${part}`;
}

export function FileTreeIndentGuides(props: { depth: number; testID?: string }) {
  return () => Array.from({ length: props.depth }, (_, level) => (
    <View
      testID={partID(props.testID, level)}
      accessibilityElementsHidden
      class="pointer-events-none absolute inset-y-0 w-px bg-oc-edge"
      style={{ start: FILE_TREE_BASE_PADDING_PX + level * FILE_TREE_INDENT_PX + 7 }}
    />
  ));
}

export function FileTreeChevron(props: { expanded: boolean; testID?: string }) {
  return (
    <View
      testID={props.testID}
      accessibilityElementsHidden
      class={cx(
        "size-3.5 shrink-0 transition-transform",
        props.expanded && "rotate-90 rtl:-rotate-90",
      )}
    >
      <Image src={icons["arrow-right-s"]} class="size-full tint-current text-muted-foreground rtl:-scale-x-100" />
    </View>
  );
}

export function FileTreeStatusLetter(props: {
  code: string;
  label: string;
  testID?: string;
} & ({ color: string; colorClass?: never } | { color?: never; colorClass: string })) {
  return (
    <Text
      testID={props.testID}
      role="text"
      class={cx("w-3 shrink-0 text-center font-semibold uppercase", MICRO, props.colorClass)}
      style={props.color === undefined ? undefined : { color: props.color }}
      accessibilityLabel={props.label}
      tooltip={props.label ? <TooltipContent><Text>{props.label}</Text></TooltipContent> : undefined}
    >
      {props.code}
    </Text>
  );
}

export function FileTreeFileMarkers(props: { isOpen: boolean; status: FileTreeGitStatus | null | undefined; testID?: string }) {
  const letter = () => props.status ? GIT_STATUS_LETTERS[props.status] : undefined;
  return (
    <>
      {props.isOpen && (
        <View
          testID={partID(props.testID, "dot")}
          accessibilityElementsHidden
          class="size-1.5 shrink-0 rounded-full bg-status-info"
        />
      )}
      {(() => {
        const status = letter();
        return status ? (
          <FileTreeStatusLetter
            testID={partID(props.testID, "status")}
            code={status.code}
            colorClass={status.colorClass}
            label={t(status.labelKey)}
          />
        ) : null;
      })()}
    </>
  );
}

type FileTreeRowEndProps = {
  className?: string;
  children?: JSX.Element;
  testID?: string;
  paneFill?: string;
  rowFill?: string;
  rowFocusFill?: string;
  rowRing?: string;
  fadeWidth?: number;
};

export function FileTreeRowEnd(props: FileTreeRowEndProps) {
  const paneFill = () => props.paneFill ?? "var(--background)";
  const rtl = () => direction() === "rtl";
  const mask = () => {
    const width = Math.max(0, Math.min(ROW_END_FADE_WIDTH, props.fadeWidth ?? ROW_END_FADE_WIDTH));
    const start = ROW_END_FADE_WIDTH - width;
    return `linear-gradient(to ${rtl() ? "left" : "right"}, transparent ${start}px, #000 ${ROW_END_FADE_WIDTH}px)`;
  };
  const overlay = () => {
    const fill = props.rowFill ?? "transparent";
    const focus = props.rowFocusFill ?? "transparent";
    return `linear-gradient(${focus}, ${focus}), linear-gradient(${fill}, ${fill})`;
  };
  return (
    <View testID={props.testID} class={cx("sticky end-0 z-[1] -my-1 shrink-0 self-stretch flex-row items-center gap-1.5", props.className)}>
      <View
        accessibilityElementsHidden
        class="pointer-events-none absolute inset-0"
        style={{
          backgroundColor: paneFill(),
          boxShadow: `${rtl() ? -6 : 6}px 0 ${paneFill()}, ${rtl() ? -12 : 12}px 0 ${paneFill()}`,
        }}
      />
      <View
        accessibilityElementsHidden
        class="pointer-events-none absolute inset-y-0 end-0 rounded-e-[7px]"
        style={{
          start: -ROW_END_FADE_WIDTH,
          backgroundColor: paneFill(),
          backgroundImage: overlay(),
          borderWidth: 2,
          borderStartWidth: 0,
          borderColor: props.rowRing ?? "transparent",
          maskImage: mask(),
        }}
      />
      {props.children}
    </View>
  );
}

export function FileTreeFolderBadge(props: { badge: { modified: number; added: number }; testID?: string }) {
  return (
    <View testID={props.testID} class={cx("flex-row shrink-0 items-center gap-1 tabular-nums", MICRO)}>
      {props.badge.modified > 0 && (
        <Text testID={partID(props.testID, "modified")} class="text-status-warning">
          {`${GIT_STATUS_LETTERS["git-modified"].code}${formatNumberToLocaleString(props.badge.modified, "en", COUNT_FORMAT)}`}
        </Text>
      )}
      {props.badge.added > 0 && (
        <Text testID={partID(props.testID, "added")} class="text-status-success">
          {`${GIT_STATUS_LETTERS["git-added"].code}${formatNumberToLocaleString(props.badge.added, "en", COUNT_FORMAT)}`}
        </Text>
      )}
    </View>
  );
}
