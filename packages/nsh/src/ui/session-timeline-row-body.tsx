import { computed, Image, signal, Text, untracked, View } from "nsh";
import type { JSX, TextStyle, ViewStyle } from "nsh";

import { resolveProjectColor } from "@/lib/projectGlyphs";
import { rowPlaceIcon, type RowPlaceMark } from "@/components/session/sidebar/sessions/rowPlace";

import { direction, getInlineStartSide } from "../lib/i18n";
import { cx } from "./class-names";
import { icons } from "./icons";
import type { IconName } from "./icons";
import { projectGlyph, ProjectPicture } from "./project-picture";
import { SidebarRowMarkTooltip as RowMarkTooltip } from "./sidebar-row-mark-tooltip";

export type TimelineRowProject = {
  id: string;
  label?: string | null;
  path?: string | null;
  icon?: string | null;
  color?: string | null;
  iconImage?: { mime: string; updatedAt: number; source: "custom" | "auto" } | null;
  iconBackground?: string | null;
};

type ProjectLook = {
  iconName?: IconName | null;
  iconColor?: string | null;
  iconImageSrc?: string | null;
};

export type TimelineProjectIconProps = ProjectLook & {
  project: TimelineRowProject;
  label: string | null;
  testID?: string;
};

export type TimelineProjectNameProps = {
  project: TimelineRowProject;
  fallback?: string | null;
  separated: boolean;
  directoryName?: string | null;
  testID?: string;
};

export type RowPlaceSlotProps = {
  mark: RowPlaceMark;
  testID?: string;
};

export type SessionTimelineRowBodyProps = {
  compact?: boolean;
  project: TimelineRowProject | null;
  projectLabel: string | null;
  title: JSX.Element;
  titleMark?: JSX.Element;
  titleClassName: string;
  branchLabel: string | null;
  placeMark?: RowPlaceMark | null;
  metaLineLead?: JSX.Element;
  leadToggle?: JSX.Element;
  leadIconClassName?: string;
  leadIcon?: JSX.Element;
  statusDot: JSX.Element;
  pinnedMarker: JSX.Element;
  timeSlot: JSX.Element;
  directoryIndicator: JSX.Element;
  prBadge: JSX.Element;
  zombieIndicator: JSX.Element;
  goal?: JSX.Element;
  marks?: JSX.Element;
  badges: JSX.Element;
  endBadges?: JSX.Element;
  doneHint?: JSX.Element;
  metaPaddingClass?: string;
  metaActionsRoomClass?: string;
  hideMetaOnHoverClass: string;
  actionsReserveClass?: string;
  actionsMaskClass?: string;
  actionsHovered?: boolean;
  actionsFocused?: boolean;
  projectIconName?: IconName | null;
  projectIconColor?: string | null;
  projectIconImageSrc?: string | null;
  projectDirectoryName?: string | null;
  projectNamesShown?: boolean;
  testID?: string;
};

const WHOLE_PROJECT_NAME_LENGTH = 8;
const NAME_SEPARATOR = "·";
const ACTIONS_INSET_PX = 16;
const ACTIONS_FADE_START_PX = 14;
const ACTIONS_FADE_END_PX = 2;
const RTL_CHAR = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/;
const LTR_CHAR = /[A-Za-z\u00C0-\u024F\u0370-\u03FF\u0400-\u04FF]/;

const present = (node: JSX.Element): boolean => node !== null && node !== undefined && node !== false && node !== "";
const isPrimitive = (node: JSX.Element): node is string | number => typeof node === "string" || typeof node === "number";
const iconSources = new Map(Object.entries(icons));
const startAlign = (dir: "ltr" | "rtl" = direction()) => ({ direction: dir, writingDirection: dir, textAlign: getInlineStartSide(dir) });

const parseReservePx = (reserveClass: string | undefined): number => {
  if (!reserveClass) return 0;
  const match = /\[--oc-actions-reserve:([0-9.]+)(rem|px)\]/.exec(reserveClass);
  if (!match) return 0;
  const value = Number.parseFloat(match[1]);
  return match[2] === "rem" ? value * 16 : value;
};

const isActionsMaskActive = (maskClass: string | undefined, hovered: boolean, focused: boolean): boolean => {
  if (!maskClass) return false;
  const tokens = maskClass.split(/\s+/);
  if (tokens.includes("oc-actions-mask")) return true;
  if (hovered && tokens.includes("group-hover:oc-actions-mask")) return true;
  if (focused && tokens.includes("group-has-[:focus-visible]:oc-actions-mask")) return true;
  return false;
};

const firstStrongDirection = (text: string): "ltr" | "rtl" | null => {
  const rtl = RTL_CHAR.exec(text);
  const ltr = LTR_CHAR.exec(text);
  if (rtl && (!ltr || rtl.index < ltr.index)) return "rtl";
  if (ltr) return "ltr";
  return null;
};

function PlaceIcon(props: { mark: RowPlaceMark; class: string }) {
  return (
    <Image
      src={iconSources.get(rowPlaceIcon(props.mark.place))}
      role="image"
      accessibilityLabel={props.mark.label}
      class={`tint-current text-muted-foreground ${props.class}`}
    />
  );
}

function PlaceTooltipSlot(props: { mark: RowPlaceMark; class: string; testID?: string }) {
  return (
    <RowMarkTooltip
      testID={props.testID ? `${props.testID}-tooltip` : undefined}
      label={props.mark.label}
      renderTrigger={(bindings) => (
        <View {...bindings} testID={props.testID} class={props.class}>
          <PlaceIcon mark={props.mark} class="h-3 w-3 shrink-0" />
        </View>
      )}
    />
  );
}

export function TimelineProjectIcon(props: TimelineProjectIconProps) {
  return () => {
    const { project, label } = props;
    const iconName = props.iconName ?? projectGlyph(project.icon);
    const iconColor = props.iconColor ?? resolveProjectColor(project.color) ?? null;
    const glyph = (
      <Image
        src={icons[iconName ?? "folder"]}
        accessibilityElementsHidden
        class={cx("tint-current h-3 w-3 shrink-0", (!iconName || !iconColor) && "text-muted-foreground")}
        style={iconColor ? { tintColor: iconColor } : undefined}
      />
    );
    const labelled = label ? { role: "image" as const, accessibilityLabel: label } : {};
    const markClass = project.iconImage
      ? "h-3 w-3 shrink-0 flex-row items-center justify-center overflow-hidden rounded-[3px]"
      : "h-3 w-3 shrink-0 flex-row items-center justify-center";
    const markStyle = project.iconImage && project.iconBackground ? { backgroundColor: project.iconBackground } : undefined;
    const image = props.iconImageSrc
      ? <Image src={props.iconImageSrc} class="h-full w-full" style={{ objectFit: "contain" }} />
      : <ProjectPicture project={project} fallback={glyph} />;
    const content = project.iconImage ? image : glyph;
    if (!label) {
      return <View testID={props.testID} class={markClass} style={markStyle}>{content}</View>;
    }
    return (
      <RowMarkTooltip
        testID={props.testID ? `${props.testID}-tooltip` : undefined}
        label={label}
        renderTrigger={(bindings) => (
          <View {...bindings} {...labelled} testID={props.testID} class={markClass} style={markStyle}>{content}</View>
        )}
      />
    );
  };
}

export function TimelineProjectName(props: TimelineProjectNameProps) {
  return () => {
    const name = props.project.label?.trim() || (props.project.path ? props.directoryName ?? null : null) || (props.fallback ?? null);
    if (!name) return null;
    return (
      <>
        <Text
          testID={props.testID}
          class={cx(
            "truncate text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground",
            name.length > WHOLE_PROJECT_NAME_LENGTH ? "min-w-16 shrink-[999]" : "shrink-0",
          )}
          style={{ writingDirection: "auto" }}
        >
          {name}
        </Text>
        {props.separated ? (
          <Text accessibilityElementsHidden class="shrink-0 text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground/50">
            {NAME_SEPARATOR}
          </Text>
        ) : null}
      </>
    );
  };
}

export function RowPlaceSlot(props: RowPlaceSlotProps) {
  return () => (
    <PlaceTooltipSlot
      testID={props.testID}
      mark={props.mark}
      class="h-3.5 w-3.5 shrink-0 flex-row items-center justify-center"
    />
  );
}

export function SessionTimelineRowBody(props: SessionTimelineRowBodyProps) {
  const lineWidth = signal(0);
  const measureLine = ({ bounds }: { bounds: { size: { width: number } } }) => {
    const width = bounds.size.width;
    if (width !== untracked(lineWidth)) lineWidth.set(width);
  };
  // React keeps a row's body element while the row's session updates (its status, its metadata, the
  // pinned mark arrive and change after the rows first draw) and while the pointer moves. So the body
  // and its lines are built once, and each changing value sits in its own computed, prop or child
  // expression: a render function around the whole tree rebuilt every row's body on each update.
  // A slot that places a small mark reads its value in its own expression and rebuilds only that mark.
  const shown = (read: () => JSX.Element) => computed((): JSX.Element => {
    const node = read();
    return present(node) ? node : null;
  });
  const compact = computed(() => props.compact ?? false);
  const project = computed(() => props.project);
  const hasProject = computed(() => Boolean(props.project));
  const placeMark = computed(() => props.placeMark ?? null);
  const metaLineLead = shown(() => props.metaLineLead);
  const leadToggle = shown(() => props.leadToggle);
  const goal = shown(() => props.goal);
  const marks = shown(() => props.marks);
  const zombie = computed(() => props.zombieIndicator);
  const prBadge = computed(() => props.prBadge);
  const zombieOrPr = () => zombie() ?? prBadge();
  const badges = shown(() => props.badges);
  const endBadges = shown(() => props.endBadges);
  const hasEndBadges = computed(() => Boolean(endBadges()));
  const titleMark = shown(() => props.titleMark);
  const hasTitleMark = computed(() => Boolean(titleMark()));
  const timeSlot = shown(() => props.timeSlot);
  const hasTimeSlot = computed(() => present(timeSlot()));
  const timeSlotIsText = computed(() => isPrimitive(timeSlot()));
  const hasBranchLabel = computed(() => Boolean(props.branchLabel));
  const title = computed(() => props.title);
  const titleIsText = computed(() => isPrimitive(title()));

  const machineMark = computed(() => {
    const mark = placeMark();
    return hasProject() && mark?.place === "machine" ? mark : null;
  });
  const machineLead = computed(() => {
    const mark = placeMark();
    return !hasProject() && !metaLineLead() && mark?.place === "machine" ? mark : null;
  });
  const projectNamed = computed(() => (props.projectNamesShown ?? false) && hasProject());
  const placeBeforeBranch = computed(() => Boolean(hasProject() && !machineMark() && placeMark()));
  const hasBranchLine = computed(() => Boolean(metaLineLead()) || hasBranchLabel());
  const leadIconOverride = shown(() => props.leadIcon);
  const spaceIcon = () => {
    const mark = placeMark();
    return mark ? <PlaceIcon mark={mark} class="h-3 w-3 shrink-0" /> : null;
  };
  const leadIcon = computed((): JSX.Element => {
    const current = project();
    if (current) {
      return (
        <TimelineProjectIcon
          project={current}
          label={projectNamed() ? null : props.projectLabel}
          iconName={props.projectIconName}
          iconColor={props.projectIconColor}
          iconImageSrc={props.projectIconImageSrc}
        />
      );
    }
    const override = leadIconOverride();
    if (override) return override;
    const lead = machineLead();
    if (lead) return <PlaceTooltipSlot mark={lead} class="size-3 shrink-0 flex-row items-center justify-center" />;
    return !metaLineLead() && hasBranchLabel() ? spaceIcon() : null;
  });
  const hasLeadIcon = computed(() => present(leadIcon()));
  const hasLeadToggle = computed(() => Boolean(leadToggle()));
  const secondLine = computed(() => Boolean(hasLeadToggle() || hasLeadIcon() || hasBranchLine() || goal() || zombie() || prBadge() || badges()));

  const reserve = computed(() => parseReservePx(props.actionsReserveClass));
  const maskOn = computed(() => reserve() > 0 && isActionsMaskActive(props.actionsMaskClass, props.actionsHovered === true, props.actionsFocused === true));
  const maskStyle = computed((): ViewStyle | undefined => {
    if (!maskOn()) return undefined;
    const uiDir = direction();
    const text = title();
    const textDir = isPrimitive(text) ? (firstStrongDirection(String(text)) ?? uiDir) : uiDir;
    if (textDir !== uiDir) return { paddingStart: reserve() };
    const width = lineWidth();
    if (width <= 0) return undefined;
    const inset = hasTitleMark() && !compact() ? ACTIONS_INSET_PX : 0;
    const edge = width - (inset + reserve());
    const fadeStart = Math.max(0, edge - ACTIONS_FADE_START_PX);
    const fadeEnd = Math.max(0, edge - ACTIONS_FADE_END_PX);
    const toInlineEnd = uiDir === "rtl" ? "to left" : "to right";
    return { maskImage: `linear-gradient(${toInlineEnd}, #000 ${fadeStart}px, transparent ${fadeEnd}px)` };
  });
  const titleClass = () => cx(
    "min-w-0 flex-1 truncate text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] font-normal",
    props.titleClassName,
  );
  const titleDirection = (): "ltr" | "rtl" => {
    const value = title();
    return isPrimitive(value) ? (firstStrongDirection(String(value)) ?? direction()) : direction();
  };
  const textStyle = (): TextStyle => {
    const mask = maskStyle();
    const align = startAlign(titleDirection());
    return mask ? { ...align, ...mask } : align;
  };
  const titleLine = () => titleIsText()
    ? <Text class={titleClass()} style={textStyle()}>{title()}</Text>
    : <View class={cx("flex-row items-center overflow-hidden", titleClass())} style={maskStyle()}>{title()}</View>;

  const meta = (withMarks: () => boolean, padded: () => boolean, actionsRoomClass: () => string | undefined) => (
    <View
      testID={props.testID ? `${props.testID}-meta` : undefined}
      class={cx(
        "ms-auto flex-row shrink-0 items-center gap-1",
        padded() && props.metaPaddingClass,
        actionsRoomClass(),
        props.hideMetaOnHoverClass,
      )}
    >
      {props.doneHint}
      {compact() ? goal() : null}
      {compact() ? zombieOrPr() : null}
      {withMarks() ? marks() : null}
      {compact() ? badges() : null}
      {props.directoryIndicator}
      {props.pinnedMarker}
      {props.statusDot}
      {hasTimeSlot() ? (
        timeSlotIsText()
          ? <Text class="text-[12px] leading-[12px] text-muted-foreground tabular-nums">{timeSlot()}</Text>
          : <View class="flex-row items-center text-[12px] leading-[12px] text-muted-foreground tabular-nums">{timeSlot()}</View>
      ) : null}
    </View>
  );

  const branchText = () => (
    <Text class="min-w-0 truncate text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground" style={{ writingDirection: "auto" }}>
      {props.branchLabel}
    </Text>
  );
  const branchLine = () => metaLineLead() ?? (hasBranchLabel() ? <>{placeBeforeBranch() ? spaceIcon() : null}{branchText()}</> : null);
  const leadSlot = () => hasLeadToggle() ? (
    <View class="relative size-3 shrink-0 flex-row items-center justify-center">
      {hasLeadIcon() ? <View class={cx("flex-row", props.leadIconClassName)}>{leadIcon()}</View> : null}
      {leadToggle()}
    </View>
  ) : leadIcon();
  const machineMarkSlot = () => {
    const mark = machineMark();
    return mark ? <PlaceTooltipSlot mark={mark} class="size-3 shrink-0 flex-row items-center justify-center" /> : null;
  };
  const projectNameSlot = () => {
    const current = project();
    return current && projectNamed() ? (
      <TimelineProjectName
        project={current}
        fallback={props.projectLabel}
        directoryName={props.projectDirectoryName}
        separated={hasBranchLine() && !metaLineLead() && !placeBeforeBranch()}
      />
    ) : null;
  };

  const compactLine = () => (
    <>
      {titleLine()}
      {meta(() => true, () => !hasEndBadges(), () => props.metaActionsRoomClass)}
      {hasEndBadges() ? <View class={cx("flex-row shrink-0 items-center gap-1", props.metaPaddingClass)}>{endBadges()}</View> : null}
    </>
  );
  const detailedLines = () => (
    <>
      <View
        testID={props.testID ? `${props.testID}-first-line` : undefined}
        class="relative h-5 w-full min-w-0 flex-row items-center gap-1"
      >
        {hasTitleMark() ? <View class="size-3 shrink-0 flex-row items-center justify-center">{titleMark()}</View> : null}
        {titleLine()}
        {meta(() => !secondLine(), () => true, () => undefined)}
      </View>
      {secondLine() ? (
        <View
          testID={props.testID ? `${props.testID}-second-line` : undefined}
          class="relative h-4 w-full min-w-0 flex-row items-center gap-1"
        >
          {machineMarkSlot()}
          {leadSlot()}
          {projectNameSlot()}
          {hasProject() ? branchLine() : metaLineLead() ?? (hasBranchLabel() ? branchText() : null)}
          <View class="ms-auto flex-row shrink-0 items-center gap-1">
            {goal()}
            {zombieOrPr()}
            {marks()}
            {badges()}
          </View>
        </View>
      ) : null}
    </>
  );

  // The first line spans the body, so the body's width is the line the title mask is measured on.
  return (
    <View
      testID={props.testID}
      onLayout={measureLine}
      class={compact() ? "relative w-full min-w-0 flex-row items-center gap-1" : "w-full min-w-0 flex-col gap-px"}
    >
      {compact() ? compactLine() : detailedLines()}
    </View>
  );
}
