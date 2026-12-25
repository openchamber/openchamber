import { computed, Text, View } from "nsh";
import type { JSX } from "nsh";
import type { SessionNode } from "@/components/session/sidebar/types";

import { cx } from "./class-names";
import { CollapsedSessionActivityIndicator } from "./collapsed-activity-indicator";
import { FileTreeChevron } from "./file-tree-row-parts";
import { Icon } from "./icon";
import type { IconName } from "./icon";
import { t } from "../lib/i18n";

export const MOBILE_ACTIVE_ROW_CLASS = "bg-interactive-selection";

export const MOBILE_ACTIVE_TITLE_CLASS = "text-interactive-selection-foreground";

export type MobileRowChevronProps = {
  expanded: boolean;
  kind: "session" | "work" | "run";
  label: string;
  onToggle: () => void;
  testID?: string;
};

export function MobileRowChevron(props: MobileRowChevronProps) {
  const label = () => {
    if (props.kind === "session") return props.expanded ? t("sessions.sidebar.session.subsessions.collapse") : t("sessions.sidebar.session.subsessions.expand");
    if (props.kind === "run") return props.expanded ? t("sessions.sidebar.run.collapse") : t("sessions.sidebar.run.expand");
    return props.expanded ? t("sessions.sidebar.group.collapseAria", { label: props.label }) : t("sessions.sidebar.group.expandAria", { label: props.label });
  };
  return (
    <View
      testID={props.testID}
      role="button"
      accessibilityLabel={label()}
      accessibilityState={{ expanded: props.expanded }}
      onPress={props.onToggle}
      class="size-8 min-h-0 min-w-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
    >
      <FileTreeChevron expanded={props.expanded} />
    </View>
  );
}

export type MobileSlotChevronProps = {
  slotLeft: number;
  children?: JSX.Element;
  testID?: string;
};

export function MobileSlotChevron(props: MobileSlotChevronProps) {
  return (
    <View testID={props.testID} class="absolute inset-y-0 z-10 flex-row items-center" style={{ start: props.slotLeft - 9 }}>
      {props.children}
    </View>
  );
}

export type MobileTwoLineLayoutProps = {
  indent: number;
  onSelect?: () => void;
  ariaLabel?: string;
  chevron: JSX.Element;
  firstLine: JSX.Element;
  secondLine: JSX.Element;
  secondLineEnd?: JSX.Element;
  testID?: string;
};

const LAYOUT_CLASS = "min-h-9 min-w-0 flex-1 flex-col gap-1 pt-1.5 pb-2 pe-3";

export function MobileTwoLineLayout(props: MobileTwoLineLayoutProps) {
  const chevron = computed(() => props.chevron);
  const secondLineEnd = computed(() => props.secondLineEnd);
  const lines = () => {
    const secondLine = computed(() => props.secondLine);
    return <>
      <View class="h-5 min-w-0 flex-row items-center gap-2">{props.firstLine}</View>
      <If when={Boolean(secondLine() || chevron())}>
        <View class="h-4 min-w-0 flex-row items-center gap-1.5 text-muted-foreground">
          <If when={Boolean(chevron())}><View accessibilityElementsHidden class="size-3.5 shrink-0" /></If>
          {secondLine()}
        </View>
      </If>
    </>;
  };
  return (
    <View testID={props.testID} class="relative min-w-0 flex-1 flex-row">
      <If when={Boolean(props.onSelect)} else={<View class={LAYOUT_CLASS} style={{ paddingStart: props.indent }}>{lines()}</View>}>
        <View
          testID={props.testID ? `${props.testID}-select` : undefined}
          role="button"
          accessibilityLabel={props.ariaLabel}
          onPress={() => props.onSelect?.()}
          class={cx(LAYOUT_CLASS, "focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring")}
          style={{ paddingStart: props.indent }}
        >
          {lines()}
        </View>
      </If>
      <If when={Boolean(chevron())}>
        <View class="absolute z-10 h-8 flex-row items-center" style={{ start: props.indent - 9, top: 22 }}>
          {chevron()}
        </View>
      </If>
      <If when={Boolean(secondLineEnd())}><View class="absolute end-3 bottom-2 z-10 h-4 flex-row items-center gap-1.5">{secondLineEnd()}</View></If>
    </View>
  );
}

export type MobileSwipeActionProps = {
  icon: IconName;
  glyph?: JSX.Element;
  label: string;
  revealed: boolean;
  onClick: () => void;
  tone?: "default" | "success" | "destructive";
  armed?: boolean;
  disabled?: boolean;
  testID?: string;
};

export function MobileSwipeAction(props: MobileSwipeActionProps) {
  const tone = () => props.tone ?? "default";
  return (
    <View
      testID={props.testID}
      role="button"
      accessibilityLabel={props.label}
      focusable={props.revealed}
      disabled={props.disabled === true}
      accessibilityState={{ disabled: props.disabled === true }}
      onPress={props.onClick}
      class={cx(
        "flex-1 items-center justify-center transition-colors focus-visible:ring-2 focus-visible:ring-inset disabled:opacity-40",
        tone() === "destructive"
          ? props.armed
            ? "rounded-lg bg-destructive text-destructive-foreground focus-visible:ring-destructive"
            : "text-status-error active:opacity-80 focus-visible:ring-destructive"
          : tone() === "success"
            ? "text-status-success active:opacity-80 focus-visible:ring-ring"
            : "text-muted-foreground active:text-foreground focus-visible:ring-ring",
      )}
    >
      {props.glyph ?? <Icon name={props.icon} class={props.icon === "check" ? "size-5" : "size-[18px]"} />}
    </View>
  );
}

export type MobileShowControlProps = {
  more: boolean;
  fewer: boolean;
  hiddenNodes: SessionNode[];
  indent: number;
  onShow: (control: "more" | "fewer") => void;
  testID?: string;
};

export function MobileShowControl(props: MobileShowControlProps) {
  const control = (kind: "more" | "fewer") => (
    <View
      testID={props.testID ? `${props.testID}-${kind}` : undefined}
      role="button"
      onPress={() => props.onShow(kind)}
      class="min-h-9 flex-row items-center gap-2 py-1 pe-3 text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
    >
      <Icon name={kind === "more" ? "arrow-down-s" : "arrow-up-s"} class="size-4" />
      <Text class="text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]">{t(kind === "more" ? "sessions.sidebar.group.showMore" : "sessions.sidebar.group.showFewer")}</Text>
      {kind === "more" ? <CollapsedSessionActivityIndicator nodes={props.hiddenNodes} /> : null}
    </View>
  );
  return (
    <View testID={props.testID} class="w-full flex-row items-center gap-2" style={{ paddingStart: props.indent }}>
      <If when={props.more}>{control("more")}</If>
      <If when={props.fewer}>{control("fewer")}</If>
    </View>
  );
}
