import { Image, signal, Text, untracked, View } from "nsh";
import type { JSX, TextStyle, ViewStyle } from "nsh";

import { rowPlaceIcon, type RowPlaceMark } from "@/components/session/sidebar/sessions/rowPlace";

import { direction, getInlineStartSide } from "../lib/i18n";
import { cx } from "./class-names";
import { icons } from "./icons";
import type { IconName } from "./icons";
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
const startAlign = () => ({ writingDirection: "auto" as const, textAlign: getInlineStartSide(direction()) });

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
    const iconName = props.iconName ?? null;
    const iconColor = props.iconColor ?? null;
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
    const content = project.iconImage && props.iconImageSrc
      ? <Image src={props.iconImageSrc} class="h-full w-full" style={{ objectFit: "contain" }} />
      : glyph;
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
            "truncate text-[12px] leading-[17px] pointer-coarse:text-[16px] pointer-coarse:leading-[23px] text-muted-foreground",
            name.length > WHOLE_PROJECT_NAME_LENGTH ? "min-w-16 shrink-[999]" : "shrink-0",
          )}
          style={{ writingDirection: "auto" }}
        >
          {name}
        </Text>
        {props.separated ? (
          <Text accessibilityElementsHidden class="shrink-0 text-[12px] leading-[17px] pointer-coarse:text-[16px] pointer-coarse:leading-[23px] text-muted-foreground/50">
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
  return () => {
    const compact = props.compact ?? false;
    const project = props.project;
    const placeMark = props.placeMark ?? null;
    const metaLineLead = present(props.metaLineLead) ? props.metaLineLead : null;
    const leadToggle = present(props.leadToggle) ? props.leadToggle : null;
    const goal = present(props.goal) ? props.goal : null;
    const marks = present(props.marks) ? props.marks : null;
    const zombieOrPr = props.zombieIndicator ?? props.prBadge;
    const badges = present(props.badges) ? props.badges : null;
    const endBadges = present(props.endBadges) ? props.endBadges : null;
    const titleMark = present(props.titleMark) ? props.titleMark : null;
    const branchLabel = props.branchLabel;

    const meta = (withMarks: boolean, padded: boolean, actionsRoomClass?: string) => (
      <View
        testID={props.testID ? `${props.testID}-meta` : undefined}
        class={cx(
          "ms-auto flex-row shrink-0 items-center gap-1",
          padded && props.metaPaddingClass,
          actionsRoomClass,
          props.hideMetaOnHoverClass,
        )}
      >
        {props.doneHint}
        {compact ? goal : null}
        {compact ? zombieOrPr : null}
        {withMarks ? marks : null}
        {compact ? badges : null}
        {props.directoryIndicator}
        {props.pinnedMarker}
        {props.statusDot}
        {present(props.timeSlot) ? (
          isPrimitive(props.timeSlot)
            ? <Text class="text-[12px] leading-[12px] text-muted-foreground tabular-nums">{props.timeSlot}</Text>
            : <View class="flex-row items-center text-[12px] leading-[12px] text-muted-foreground tabular-nums">{props.timeSlot}</View>
        ) : null}
      </View>
    );

    const spaceIcon = () => (placeMark ? <PlaceIcon mark={placeMark} class="h-3 w-3 shrink-0" /> : null);
    const machineMark = project && placeMark?.place === "machine" ? placeMark : null;
    const machineLead = !project && !metaLineLead && placeMark?.place === "machine" ? placeMark : null;
    const projectNamed = (props.projectNamesShown ?? false) && Boolean(project);
    const leadIconOverride = present(props.leadIcon) ? props.leadIcon : null;
    const leadIcon: JSX.Element = project
      ? (
        <TimelineProjectIcon
          project={project}
          label={projectNamed ? null : props.projectLabel}
          iconName={props.projectIconName}
          iconColor={props.projectIconColor}
          iconImageSrc={props.projectIconImageSrc}
        />
      )
      : leadIconOverride ?? (machineLead
        ? <PlaceTooltipSlot mark={machineLead} class="size-3 shrink-0 flex-row items-center justify-center" />
        : !metaLineLead && branchLabel ? spaceIcon() : null);
    const branchText = () => (
      <Text class="min-w-0 truncate text-[12px] leading-[17px] pointer-coarse:text-[16px] pointer-coarse:leading-[23px] text-muted-foreground" style={{ writingDirection: "auto" }}>
        {branchLabel}
      </Text>
    );
    const placeBeforeBranch = Boolean(project && !machineMark && placeMark);
    const hasBranchLine = Boolean(metaLineLead) || Boolean(branchLabel);
    const branchLine = () => metaLineLead ?? (branchLabel ? <>{placeBeforeBranch ? spaceIcon() : null}{branchText()}</> : null);
    const leadSlot = () => leadToggle ? (
      <View class="relative size-3 shrink-0 flex-row items-center justify-center">
        {present(leadIcon) ? <View class={cx("flex-row", props.leadIconClassName)}>{leadIcon}</View> : null}
        {leadToggle}
      </View>
    ) : leadIcon;

    const reserve = parseReservePx(props.actionsReserveClass);
    const maskOn = reserve > 0 && isActionsMaskActive(props.actionsMaskClass, props.actionsHovered === true, props.actionsFocused === true);
    const uiDir = direction();
    const textDir = isPrimitive(props.title) ? (firstStrongDirection(String(props.title)) ?? uiDir) : uiDir;
    const maskStyle = (): ViewStyle | undefined => {
      if (!maskOn) return undefined;
      if (textDir !== uiDir) return { paddingStart: reserve };
      const width = lineWidth();
      if (width <= 0) return undefined;
      const inset = titleMark && !compact ? ACTIONS_INSET_PX : 0;
      const edge = width - (inset + reserve);
      const fadeStart = Math.max(0, edge - ACTIONS_FADE_START_PX);
      const fadeEnd = Math.max(0, edge - ACTIONS_FADE_END_PX);
      const toInlineEnd = uiDir === "rtl" ? "to left" : "to right";
      return { maskImage: `linear-gradient(${toInlineEnd}, #000 ${fadeStart}px, transparent ${fadeEnd}px)` };
    };
    const titleMaskStyle = maskStyle();
    const titleClass = cx(
      "min-w-0 flex-1 truncate text-[13.5px] leading-[20px] pointer-coarse:text-[16px] pointer-coarse:leading-[23px] font-normal",
      props.titleClassName,
    );
    const textStyle: TextStyle = titleMaskStyle ? { ...startAlign(), ...titleMaskStyle } : startAlign();
    const titleLine = isPrimitive(props.title)
      ? <Text class={titleClass} style={textStyle}>{props.title}</Text>
      : <View class={cx("flex-row items-center overflow-hidden", titleClass)} style={titleMaskStyle}>{props.title}</View>;

    if (compact) {
      return (
        <View testID={props.testID} onLayout={measureLine} class="relative w-full min-w-0 flex-row items-center gap-1">
          {titleLine}
          {meta(true, !endBadges, props.metaActionsRoomClass)}
          {endBadges ? <View class={cx("flex-row shrink-0 items-center gap-1", props.metaPaddingClass)}>{endBadges}</View> : null}
        </View>
      );
    }

    const secondLine = Boolean(leadToggle || present(leadIcon) || hasBranchLine || goal || props.zombieIndicator || props.prBadge || badges);
    return (
      <View testID={props.testID} class="w-full min-w-0 flex-col gap-px">
        <View
          testID={props.testID ? `${props.testID}-first-line` : undefined}
          onLayout={measureLine}
          class="relative h-5 w-full min-w-0 flex-row items-center gap-1"
        >
          {titleMark ? <View class="size-3 shrink-0 flex-row items-center justify-center">{titleMark}</View> : null}
          {titleLine}
          {meta(!secondLine, true)}
        </View>
        {secondLine ? (
          <View
            testID={props.testID ? `${props.testID}-second-line` : undefined}
            class="relative h-4 w-full min-w-0 flex-row items-center gap-1"
          >
            {machineMark ? <PlaceTooltipSlot mark={machineMark} class="size-3 shrink-0 flex-row items-center justify-center" /> : null}
            {leadSlot()}
            {project && projectNamed ? (
              <TimelineProjectName
                project={project}
                fallback={props.projectLabel}
                directoryName={props.projectDirectoryName}
                separated={hasBranchLine && !metaLineLead && !placeBeforeBranch}
              />
            ) : null}
            {project ? branchLine() : metaLineLead ?? (branchLabel ? branchText() : null)}
            <View class="ms-auto flex-row shrink-0 items-center gap-1">
              {goal}
              {zombieOrPr}
              {marks}
              {badges}
            </View>
          </View>
        ) : null}
      </View>
    );
  };
}
