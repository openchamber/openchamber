import { cleanup, context, createMotion, effect, signal, Text, View } from "nsh";
import type { JSX } from "nsh";
import { z } from "zod";

import { getSettingsSaveState, subscribeToSettingsSaveState } from "@/lib/persistence";
import { useUIStore } from "@/stores/useUIStore";

import { t } from "../lib/i18n";
import { select } from "../state/bind";
import { cx } from "./class-names";
import { Icon } from "./icon";
import { finishLaterParts } from "./later-part";
import { ScrollableOverlay } from "./scrollable-overlay";

export type SettingsSaveState = "idle" | "saving" | "error";

export type SettingsPageLayoutProps = {
  children?: JSX.Element;
  title?: PageText;
  titleLeading?: JSX.Element;
  titleAccessory?: JSX.Element;
  description?: PageText;
  headerEnd?: JSX.Element;
  showSaveStatus?: boolean;
  namedBySidebar?: boolean;
  class?: string;
  outerClass?: string;
  fillHeight?: boolean;
  isMobile?: boolean;
  scrollbarTopClearance?: number;
  settingsSaveState?: SettingsSaveState;
  testID?: string;
};

const SAVE_SPINNER_DELAY_MS = 500;
const TRACK_INSET = 8;

const PAGE_TITLE_CLASS = "text-[17px] leading-[21.25px] max-[1025px]:pointer-coarse:text-[18px] max-[1025px]:pointer-coarse:leading-[22.5px] font-semibold text-muted-foreground";
const DESCRIPTION_CLASS = "text-[12.5px] leading-[18.75px] max-[1025px]:pointer-coarse:text-[14px] max-[1025px]:pointer-coarse:leading-[21px] text-muted-foreground";
const PAGE_TITLE_STYLE = { letterSpacing: -0.17 };

export const SettingsScrollbarTopClearance = context<number>(0);

type PageText = JSX.Element | string | number;

const plainText = z.union([z.string(), z.number()]);

const plainOf = (value: PageText): string | null => {
  const parsed = plainText.safeParse(value);
  return parsed.success ? String(parsed.data) : null;
}

const part = (testID: string | undefined, name: string) => (testID ? `${testID}-${name}` : undefined);

function SavingIcon(props: { testID?: string }) {
  const spin = createMotion({ enter: "spin", ignoreReduceMotion: true });
  cleanup(() => spin.stop());
  return (
    <View testID={props.testID} class="size-3.5" style={spin.style}>
      <Icon name="loader-4" class="size-3.5" />
    </View>
  );
}

function SettingsSaveStatus(props: { state: () => SettingsSaveState; testID?: string }) {
  const showSaving = signal(false);
  effect(() => {
    if (props.state() !== "saving") {
      showSaving.set(false);
      return;
    }
    const timer = setTimeout(() => showSaving.set(true), SAVE_SPINNER_DELAY_MS);
    cleanup(() => clearTimeout(timer));
  });
  return () => {
    if (props.state() === "error") {
      return (
        <View
          testID={props.testID}
          accessibilityLiveRegion="assertive"
          class="shrink-0 flex-row items-center gap-1.5 text-status-error"
        >
          <Icon testID={part(props.testID, "error-icon")} name="error-warning" class="size-3.5" />
          <Text testID={part(props.testID, "error-label")} class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-status-error">
            {t("settings.common.status.saveFailed")}
          </Text>
        </View>
      );
    }
    if (props.state() !== "saving" || !showSaving()) return null;
    return (
      <View
        testID={props.testID}
        accessibilityLiveRegion="polite"
        class="shrink-0 flex-row items-center gap-1.5 text-muted-foreground"
      >
        <SavingIcon testID={part(props.testID, "saving-icon")} />
        <Text testID={part(props.testID, "saving-label")} class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">
          {t("settings.common.actions.saving")}
        </Text>
      </View>
    );
  };
}

function PageHeading(props: { title: string; class?: string; testID?: string }) {
  return (
    <Text
      testID={props.testID}
      role="header"
      accessibilityLevel={1}
      class={cx(PAGE_TITLE_CLASS, props.class)}
      style={PAGE_TITLE_STYLE}
    >
      {props.title}
    </Text>
  );
}

function ScreenReaderHeading(props: { title: PageText; testID?: string }) {
  return () => {
    const plain = plainOf(props.title);
    return plain !== null ? (
      <View
        testID={props.testID}
        role="header"
        accessibilityLevel={1}
        accessibilityLabel={plain}
        class="absolute h-px w-px overflow-hidden"
      />
    ) : (
      <View testID={props.testID} role="header" accessibilityLevel={1} class="absolute h-px w-px overflow-hidden">
        {props.title}
      </View>
    );
  };
}

export function SettingsPageLayout(props: SettingsPageLayoutProps) {
  const clearance = SettingsScrollbarTopClearance();
  const windowIsPhone = select(useUIStore, (state) => state.isMobile);
  const phone = () => props.isMobile ?? windowIsPhone();
  const liveSaveState = signal<SettingsSaveState>("idle");
  effect(() => {
    if (!props.showSaveStatus || props.settingsSaveState !== undefined) return;
    liveSaveState.set(getSettingsSaveState());
    return subscribeToSettingsSaveState(() => liveSaveState.set(getSettingsSaveState()));
  });
  const saveState = () => props.settingsSaveState ?? liveSaveState();
  const status = () => (props.showSaveStatus ? <SettingsSaveStatus state={saveState} testID={part(props.testID, "save-status")} /> : null);

  const hasHeader = () => props.title != null || props.description != null || props.headerEnd != null || props.showSaveStatus === true;
  const hasTitleChrome = () => props.titleLeading != null || props.titleAccessory != null;

  const sidebarNamed = () => (
    <>
      {props.title != null ? <ScreenReaderHeading title={props.title} testID={part(props.testID, "title")} /> : null}
      {props.headerEnd != null ? (
        <View testID={part(props.testID, "header-end")} class="mb-6 flex-row flex-wrap items-center justify-end gap-3">
          {props.headerEnd}
          {status()}
        </View>
      ) : props.showSaveStatus ? (
        <View testID={part(props.testID, "save-status-bar")} class="sticky top-0 z-10 h-0 flex-row justify-end overflow-visible">
          <View class="rounded-md bg-background px-1">{status()}</View>
        </View>
      ) : null}
    </>
  );

  const title = () => {
    const value = props.title;
    if (value == null) return null;
    const plain = plainOf(value);
    if (plain === null) return value;
    if (hasTitleChrome()) {
      return (
        <View testID={part(props.testID, "title-row")} class="min-w-0 flex-row items-center gap-2">
          {props.titleLeading}
          <PageHeading title={plain} testID={part(props.testID, "title")} class="min-w-0 shrink truncate" />
          <View class={props.titleAccessory == null ? "shrink-0" : "min-h-6 shrink-0"}>{props.titleAccessory}</View>
        </View>
      );
    }
    if (phone()) return <ScreenReaderHeading title={plain} testID={part(props.testID, "title")} />;
    return <PageHeading title={plain} testID={part(props.testID, "title")} />;
  };

  const description = () => {
    const value = props.description;
    if (value == null) return null;
    const plain = plainOf(value);
    if (plain === null) return value;
    return (
      <Text testID={part(props.testID, "description")} class={DESCRIPTION_CLASS}>
        {plain}
      </Text>
    );
  };

  const header = () => {
    if (!hasHeader()) return null;
    const flush = phone() && props.description == null && props.headerEnd == null && !hasTitleChrome();
    return (
      <View
        testID={part(props.testID, "header")}
        class={cx("flex-row flex-wrap items-start justify-between gap-x-4 gap-y-3", flush ? "mb-0" : "mb-2 pb-6")}
      >
        <View class="min-w-0 flex-1 basis-64 gap-1">
          {title()}
          {description()}
        </View>
        <View testID={part(props.testID, "header-end")} class="shrink-0 flex-row flex-wrap items-center justify-end gap-3">
          {props.headerEnd}
          {status()}
        </View>
      </View>
    );
  };

  return (
    <ScrollableOverlay
      testID={props.testID}
      outerClass={cx("h-full", props.outerClass)}
      onScroll={finishLaterParts}
      contentClass={cx("@container", props.fillHeight && "min-h-full flex-col")}
      verticalTrackStart={TRACK_INSET + (props.scrollbarTopClearance ?? clearance)}
    >
      <View
        testID={part(props.testID, "content")}
        class={cx(
          "w-full max-w-[840px] self-center px-6 py-6 @3xl:px-12 @3xl:py-8",
          props.fillHeight && "flex-1 flex-col",
          props.class,
        )}
      >
        {props.namedBySidebar ? sidebarNamed() : header()}
        <View class={cx("w-full flex-col", props.fillHeight && "flex-1")}>{props.children}</View>
      </View>
    </ScrollableOverlay>
  );
}
