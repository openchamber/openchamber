import { context, Image, signal, Text, token, untracked, View } from "nsh";
import type { Accessor, JSX } from "nsh";

import { FILE_TREE_BASE_PADDING_PX, FILE_TREE_INDENT_PX } from "@/components/views/files/fileTreeRow";
import type { FileTreeGitStatus } from "@/components/views/files/fileTreeRow";

import { direction, t } from "../lib/i18n";
import type { I18nKey } from "../lib/i18n";
import { formatNumberToLocaleString } from "../lib/i18n/intl";
import { cx } from "./class-names";
import { icons } from "./icons";
import { TooltipContent } from "./tooltip";

const MICRO = "text-[12px] leading-[17px]";
export const ROW_END_FADE_WIDTH = 16;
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

const LETTER_COLORS = new Map([
  ["var(--status-warning)", "text-status-warning"],
  ["var(--status-success)", "text-status-success"],
  ["var(--status-error)", "text-status-error"],
  ["var(--status-info)", "text-status-info"],
  ["var(--muted-foreground)", "text-muted-foreground"],
]);

export function FileTreeStatusLetter(props: {
  code: string;
  label: string;
  testID?: string;
} & ({ color: string; colorClass?: never } | { color?: never; colorClass: string })) {
  const colorClass = () => props.colorClass ?? LETTER_COLORS.get(props.color);
  return (
    <Text
      testID={props.testID}
      role="text"
      class={cx("w-3 shrink-0 text-center font-semibold uppercase", MICRO, colorClass())}
      style={colorClass() ? undefined : { color: props.color }}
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
  fillClass?: string;
  ringClass?: string;
};

const ROW_FOCUS_FILL = "group-focus-visible:bg-linear-to-b group-focus-visible:from-interactive-hover group-focus-visible:to-interactive-hover";

export const fileTreeRowEndFill = (selected: boolean) =>
  `${selected ? "bg-interactive-selection" : "group-hover:bg-interactive-hover"} ${ROW_FOCUS_FILL}`;

export type FileTreePane = { width: number; fade: number };

const Pane = context<Accessor<FileTreePane | null>>(() => null);

export function FileTreePaneProvider(props: { value: FileTreePane | null; children: JSX.Element }) {
  return <Pane.Provider value={() => props.value}>{props.children}</Pane.Provider>;
}

export const useFileTreePane = () => Pane();

export function FileTreePaneEnd(props: { children: JSX.Element }) {
  const pane = useFileTreePane();
  return (
    <View class="absolute inset-0" style={{ direction: "ltr", pointerEvents: "box-none" }}>
      <View class={cx("sticky h-full flex-row", direction() === "rtl" ? "justify-start" : "justify-end")} style={{ left: 0, width: pane()?.width, pointerEvents: "box-none" }}>
        {props.children}
      </View>
    </View>
  );
}

export function FileTreePaneLine(props: { class?: string; children: JSX.Element }) {
  const pane = useFileTreePane();
  return (
    <View class="w-full" style={{ direction: "ltr" }}>
      <View class={cx("sticky", !pane()?.width && "w-full", props.class)} style={{ left: 0, width: pane()?.width || undefined, direction: direction() }}>
        {props.children}
      </View>
    </View>
  );
}

export function FileTreeRowEnd(props: FileTreeRowEndProps) {
  const pane = useFileTreePane();
  const rtl = () => direction() === "rtl";
  const mask = () => {
    const width = pane()?.fade ?? ROW_END_FADE_WIDTH;
    return `linear-gradient(to ${rtl() ? "left" : "right"}, transparent ${ROW_END_FADE_WIDTH - width}px, #000 ${ROW_END_FADE_WIDTH}px)`;
  };
  const laneWidth = signal(0);
  const lane = (place: string, flow?: "ltr" | "rtl") => (
    <View
      testID={props.testID}
      onLayout={({ bounds }) => laneWidth.set(bounds.size.width)}
      class={cx("z-[1] shrink-0 self-stretch flex-row items-center gap-1.5", place, props.className)}
      style={flow && { direction: flow }}
    >
      <View
        accessibilityElementsHidden
        class="pointer-events-none absolute inset-0 bg-background"
        style={{ boxShadow: `${rtl() ? -6 : 6}px 0 ${token("background")}, ${rtl() ? -12 : 12}px 0 ${token("background")}` }}
      />
      <View
        accessibilityElementsHidden
        class="pointer-events-none absolute inset-y-0 end-0 overflow-hidden rounded-e-[7px] bg-background"
        style={{ start: -ROW_END_FADE_WIDTH, maskImage: mask() }}
      >
        <View class={cx("absolute inset-0", props.fillClass)} />
        {props.ringClass ? <View class={cx("absolute inset-0 rounded-e-[7px] border-2", props.ringClass)} style={{ borderStartWidth: 0 }} /> : null}
      </View>
      {props.children}
    </View>
  );
  if (!untracked(pane)) return lane("relative -my-1");
  return (
    <>
      <View class="shrink-0" style={{ width: laneWidth() }} />
      <FileTreePaneEnd>{lane("relative", direction())}</FileTreePaneEnd>
    </>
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
