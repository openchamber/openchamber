import { Canvas, effect, Overlay, signal, Text, token, untracked, View, windowSize, safeAreaInsets } from "nsh";
import type { JSX, Point, Size, ViewRef } from "nsh";
import type { UsageProviderGroup } from "@/components/usage/usageGroups";
import type { TimeFormatPreference } from "@/stores/useUIStore";

import { t } from "../lib/i18n";
import { cx } from "./class-names";
import type { HeaderContextFill } from "./header-context-usage";
import { OverlayScroll } from "./overlay-scrollbar/overlay-scrollbar";
import { Icon } from "./icon";
import { createRingTransition } from "./motion/ring-transition";
import { MOBILE_HEADER_BUTTON_CLASS, MOBILE_HEADER_HEIGHT } from "./mobile-header/mobile-header";
import { createEntered, moveBy, SHEET_EASING } from "./motion/enter-transition";
import { UsageProviderCards } from "./usage-provider-cards";

const LABEL = "text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";
const META = "text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";
const POPOVER_WIDTH = 380;
const EXIT_MS = 140;

type Reading = NonNullable<HeaderContextFill>;
type UsageCardsProps = Parameters<typeof UsageProviderCards>[0];

export type MobileSessionMetadataButtonProps = {
  open: boolean;
  onOpenChange: (open: boolean | ((open: boolean) => boolean)) => void;
  currentSessionId: string | null;
  effectiveDirectory: string | null;
  isNewSessionDraftOpen: boolean;
  contextLimit?: number;
  contextFill?: Reading | null;
  usageGroups?: UsageProviderGroup[];
  usageDisplayMode?: "usage" | "remaining";
  isUsageLoading?: boolean;
  isUsageStale?: boolean;
  timeFormatPreference?: TimeFormatPreference;
  isTabletLayout?: boolean;
  formatQuotaWindowValueLabel?: UsageCardsProps["formatQuotaWindowValueLabel"];
  formatQuotaResetLabel?: UsageCardsProps["formatQuotaResetLabel"];
  formatQuotaResetRelative?: UsageCardsProps["formatQuotaResetRelative"];
  resetDisplay?: UsageCardsProps["resetDisplay"];
  viewport?: { origin: Point; size: Size };
  testID?: string;
};

const formatTokens = (value: number): string => {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(1)}K`;
  return String(value);
};

function ProgressIcon(props: { percentage: number | null; testID?: string }) {
  const progress = () => Math.max(0, Math.min(100, Math.round(props.percentage ?? 0)));
  const stroke = () => (props.percentage ?? 0) >= 80 ? "status-error" as const : (props.percentage ?? 0) >= 50 ? "status-warning" as const : "status-success" as const;
  const ring = createRingTransition(() => props.percentage === null ? null : progress(), stroke);
  return (
    <Canvas
      testID={props.testID}
      class="size-[18px]"
      role="progressbar"
      accessibilityValue={{ min: 0, max: 100, now: props.percentage === null ? undefined : progress() }}
      draw={(context, size) => {
        const side = Math.min(size.width, size.height);
        const lineWidth = side / 6;
        const arc = (end: number, color: string) => {
          context.beginPath();
          context.strokeStyle = color;
          context.arc(side / 2, side / 2, (side - lineWidth) / 2, -Math.PI / 2, end);
          context.stroke();
        };
        context.lineWidth = lineWidth;
        arc(1.5 * Math.PI, token("interactive-border"));
        const fill = ring();
        if (!fill?.percent) return;
        const end = -Math.PI / 2 + Math.PI * 2 * fill.percent / 100;
        context.lineCap = "round";
        if (fill.mix < 1) arc(end, token(fill.under));
        context.globalAlpha = fill.mix;
        arc(end, token(fill.tone));
        context.globalAlpha = 1;
      }}
    />
  );
}

function ContextRow(props: { id?: string; state: Reading["state"] | "pending"; contextLimit: number; used?: number }) {
  const percent = () => props.used === undefined ? null : Math.min(props.used / props.contextLimit * 100, 999);
  const tone = () => (percent() ?? 0) >= 90 ? "text-status-error" : (percent() ?? 0) >= 75 ? "text-status-warning" : "text-status-success";
  const tokens = () => `${props.used === undefined ? "—" : formatTokens(props.used)}/${formatTokens(props.contextLimit)}`;
  return (
    <>
      <View testID={props.id} class={`min-w-0 flex-row items-center gap-3 rounded-xl px-2.5 py-2.5 ${LABEL}`}>
        <View class="size-5 shrink-0 items-center justify-center">
          <ProgressIcon percentage={percent()} />
        </View>
        <Text class="shrink-0 text-muted-foreground">{t("mobile.header.metadata.context")}</Text>
        {props.state === "pending" ? null : (
          <View class="min-w-0 flex-1 flex-row justify-end">
            <View class="min-w-0 shrink flex-row items-baseline gap-1.5 tabular-nums">
              {percent() === null ? null : <Text class={`shrink-0 font-semibold ${tone()}`}>{`${percent()?.toFixed(1)}%`}</Text>}
              <Text class="min-w-0 shrink truncate font-medium text-muted-foreground">{tokens()}</Text>
            </View>
          </View>
        )}
      </View>
      {props.state === "measured" ? null : (
        <Text class={`px-2.5 pb-1 text-muted-foreground ${META}`}>
          {t(props.state === "pending" ? "mobile.header.metadata.contextPending" : "contextUsage.compacted.description")}
        </Text>
      )}
    </>
  );
}

type UsageLimitsProps = Pick<MobileSessionMetadataButtonProps, "usageGroups" | "usageDisplayMode" | "isUsageLoading" | "isUsageStale" | "timeFormatPreference" | "formatQuotaWindowValueLabel" | "formatQuotaResetLabel" | "formatQuotaResetRelative" | "resetDisplay" | "testID">;

function UsageLimits(props: UsageLimitsProps) {
  return () => {
    const groups = props.usageGroups ?? [];
    const id = props.testID ? `${props.testID}-usage` : undefined;
    if (groups.length === 0) {
      return props.isUsageLoading ? (
        <View testID={id} class={`flex-row items-center justify-center gap-2 px-2.5 py-6 text-muted-foreground ${LABEL}`}>
          <Icon name="loader-4" class="size-4 animate-spin" />
          <Text>{t("common.loading")}</Text>
        </View>
      ) : null;
    }
    const mode = props.usageDisplayMode ?? "usage";
    return (
      <View testID={id} class="flex-col pt-2.5">
        <View class={`min-w-0 flex-row items-center gap-3 px-2.5 pb-1.5 text-muted-foreground ${LABEL}`}>
          <View class="size-5 shrink-0 items-center justify-center"><Icon name="timer" class="size-[18px]" /></View>
          <Text class="shrink-0">{t("mobile.header.metadata.usage")}</Text>
          <View class="min-w-0 flex-1 flex-row items-center justify-end gap-1.5">
            {props.isUsageLoading ? <Icon name="refresh" class="size-3.5 animate-spin" /> : null}
            <Text class="truncate">{t(props.isUsageStale ? "header.services.lastKnown" : mode === "remaining" ? "header.services.remaining" : "header.services.used")}</Text>
          </View>
        </View>
        <UsageProviderCards
          groups={groups}
          displayMode={mode}
          timeFormatPreference={props.timeFormatPreference ?? "auto"}
          formatQuotaWindowValueLabel={props.formatQuotaWindowValueLabel}
          formatQuotaResetLabel={props.formatQuotaResetLabel}
          formatQuotaResetRelative={props.formatQuotaResetRelative}
          resetDisplay={props.resetDisplay}
          testID={id ? `${id}-cards` : undefined}
        />
      </View>
    );
  };
}

export function MobileSessionMetadataButton(props: MobileSessionMetadataButtonProps): JSX.Element {
  const insets = safeAreaInsets();
  const trigger = signal<ViewRef | null>(null);
  const triggerLayout = signal(0);
  const anchor = signal<{ origin: Point; size: Size } | null>(null);
  const present = signal(props.open);
  const { entered, enter, leave } = createEntered();
  const part = (suffix: string) => props.testID ? `${props.testID}-${suffix}` : undefined;
  const limit = () => props.contextLimit ?? 0;
  const fill = () => props.isNewSessionDraftOpen ? null : props.contextFill ?? null;
  const used = () => {
    const reading = fill();
    return reading?.state === "measured" ? reading.totalTokens : undefined;
  };
  const progress = () => {
    const tokens = used();
    return limit() <= 0 ? 0 : fill()?.state === "compacted" ? null : tokens === undefined ? 0 : Math.min(tokens / limit() * 100, 999);
  };
  const viewport = () => props.viewport ?? { origin: { x: 0, y: 0 }, size: windowSize() };
  const tablet = () => props.isTabletLayout ?? Math.min(windowSize().width, windowSize().height) >= 600;
  const edge = () => props.viewport ? 0 : insets().top;
  const width = () => Math.max(0, viewport().size.width - (tablet() ? 16 : 24));
  const panelWidth = () => tablet() ? Math.min(POPOVER_WIDTH, width()) : width();
  const panelX = () => {
    const frame = viewport();
    if (!tablet()) return frame.origin.x + 12;
    const left = anchor()?.origin.x ?? frame.origin.x + 8;
    return Math.min(Math.max(left, frame.origin.x + 8), frame.origin.x + frame.size.width - panelWidth() - 8);
  };
  const close = () => {
    if (props.open) props.onOpenChange(false);
  };

  effect(() => {
    triggerLayout();
    viewport();
    if (props.open) {
      const ref = trigger();
      if (!ref) return;
      let active = true;
      void ref.measure().then((measured) => {
        if (active && measured) anchor.set({ origin: measured.pagePosition, size: measured.bounds.size });
      });
      return () => { active = false; };
    }
  });
  let placed = false;
  const place = () => {
    if (placed) return;
    placed = true;
    if (untracked(() => props.open)) enter(undefined, 0);
  };
  let shown = false;
  effect(() => {
    const open = props.open;
    if (!open && !shown) return;
    shown = open;
    if (open) present.set(true);
    if (open) {
      if (placed) enter(undefined, 0);
      return;
    }
    leave();
    const timer = setTimeout(() => {
      placed = false;
      present.set(false);
    }, EXIT_MS);
    return () => clearTimeout(timer);
  });

  return (
    <>
      <View
        testID={part("trigger")}
        ref={(ref) => trigger.set(ref)}
        onLayout={() => triggerLayout.set(triggerLayout() + 1)}
        role="button"
        class={MOBILE_HEADER_BUTTON_CLASS}
        accessibilityLabel={t("mobile.header.openMetadataAria")}
        accessibilityState={{ expanded: props.open }}
        onPress={() => props.onOpenChange((open) => !open)}
      >
        <ProgressIcon testID={part("progress")} percentage={progress()} />
      </View>
      {present() ? (
        <Overlay
          class="absolute"
          style={{ left: panelX(), top: viewport().origin.y + edge() + MOBILE_HEADER_HEIGHT + 8, width: panelWidth() }}
          onCancel={props.open ? close : undefined}
          onPressOutside={props.open ? ({ pagePosition }) => {
            const bounds = anchor();
            if (bounds && pagePosition.x >= bounds.origin.x && pagePosition.x <= bounds.origin.x + bounds.size.width
              && pagePosition.y >= bounds.origin.y && pagePosition.y <= bounds.origin.y + bounds.size.height) return;
            close();
          } : undefined}
        >
          <View
            testID={part("panel")}
            onLayout={place}
            role="dialog"
            accessibilityLabel={t("mobile.header.openMetadataAria")}
            class={cx("min-h-0 shrink overflow-hidden rounded-[20px] border border-oc-edge bg-surface-elevated shadow-[0_4px_12px_rgba(0,0,0,0.08)]", !props.open && "pointer-events-none")}
            style={{ maxHeight: Math.max(0, Math.min(viewport().size.height * 0.72, viewport().size.height - edge() - MOBILE_HEADER_HEIGHT - 16)), 
              opacity: entered() ? 1 : 0, transform: [{ translateY: entered() ? 0 : props.open ? -8 : -6 }, { scale: entered() ? 1 : 0.985 }],
              ...moveBy("opacity, transform", props.open ? 170 : EXIT_MS, SHEET_EASING) }}
          >
            <OverlayScroll fitContent class="min-h-0 shrink" scrollClass="w-full" contentClass="flex-col gap-1 p-2">
              {limit() > 0 ? <ContextRow id={part("context")} state={fill()?.state ?? "pending"} contextLimit={limit()} used={used()} /> : null}
              <UsageLimits
                usageGroups={props.usageGroups}
                usageDisplayMode={props.usageDisplayMode}
                isUsageLoading={props.isUsageLoading}
                isUsageStale={props.isUsageStale}
                timeFormatPreference={props.timeFormatPreference}
                formatQuotaWindowValueLabel={props.formatQuotaWindowValueLabel}
                formatQuotaResetLabel={props.formatQuotaResetLabel}
                formatQuotaResetRelative={props.formatQuotaResetRelative}
                resetDisplay={props.resetDisplay}
                testID={props.testID}
              />
            </OverlayScroll>
          </View>
        </Overlay>
      ) : null}
    </>
  );
}
