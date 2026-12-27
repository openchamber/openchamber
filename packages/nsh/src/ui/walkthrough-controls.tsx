import { signal, Text, View } from "nsh";
import type { JSX } from "nsh";

import type { WalkthroughReview } from "@/components/views/walkthrough/useWalkthroughReview";
import type { WalkthroughView } from "@/lib/walkthrough/model";

import { label, LOCALES, t } from "../lib/i18n";
import type { I18nKey, Locale } from "../lib/i18n";
import { Button } from "./button";
import { cx } from "./class-names";
import {
  DropdownMenu,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
} from "./dropdown-menu/dropdown-menu";
import { DropdownTrigger } from "./dropdown-trigger/dropdown-trigger";
import { Icon } from "./icon";
import type { IconName } from "./icons";
import { ModelSelector } from "./model-selector";
import { Spinner } from "./spinner";
import { toast } from "./toast";
import { TooltipContent, TooltipView } from "./tooltip";

type ControlSize = "default" | "mobile";

export type WalkthroughExportFormat = "markdown" | "html";

export type WalkthroughControlsReview = Pick<
  WalkthroughReview,
  | "view"
  | "blocked"
  | "showStages"
  | "isGenerating"
  | "regenerateBlocked"
  | "errorMessage"
  | "languageMissing"
  | "modelMissing"
  | "shownLocale"
  | "activeLanguage"
  | "selectLanguage"
  | "activeModelId"
  | "activeProviderId"
  | "modelProviders"
  | "isStructuredOutputCapable"
  | "selectModel"
  | "generateDisabled"
  | "handleGenerate"
  | "cancel"
  | "activeStopId"
  | "activeStopPosition"
  | "handleSelectStop"
> & {
  entry: Pick<WalkthroughReview["entry"], "status" | "stage" | "result">;
};

type ExportableReview = Pick<WalkthroughControlsReview, "view" | "blocked" | "showStages"> & {
  entry: Pick<WalkthroughControlsReview["entry"], "result">;
};

export type WalkthroughBlockedText = { title: string; description: string };

const META = "text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";
const MENU_GROUP_LABEL_CLASS = `${META} font-normal text-muted-foreground`;

const EXPORT_CHOICES = [
  { format: "markdown", icon: "file-text", labelKey: "walkthrough.export.markdown" },
  { format: "html", icon: "file-code", labelKey: "walkthrough.export.html" },
] as const satisfies ReadonlyArray<{ format: WalkthroughExportFormat; icon: IconName; labelKey: I18nKey }>;

const bottomTip = (text: string) => (
  <TooltipContent side="bottom" sideOffset={6}><Text>{text}</Text></TooltipContent>
);
const topTip = (text: string) => (
  <TooltipContent sideOffset={6}><Text>{text}</Text></TooltipContent>
);

const exportOffered = (review: ExportableReview) => Boolean(review.view && !review.blocked && !review.showStages && review.entry.result);

const runExport = async (onExport: ((format: WalkthroughExportFormat) => Promise<void> | void) | undefined, format: WalkthroughExportFormat) => {
  try {
    await onExport?.(format);
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") return;
    toast.error(t("walkthrough.export.failed"));
  }
};

export function WalkthroughLanguagePicker(props: {
  review: WalkthroughControlsReview;
  size?: ControlSize;
  iconOnly?: boolean;
  class?: string;
  testID?: string;
}) {
  const open = signal(false);
  const part = (name: string) => (props.testID ? `${props.testID}-${name}` : undefined);
  return (
    <TooltipView class={cx("min-w-0 flex-row", props.class)} tooltip={bottomTip(t("walkthrough.language.selectorAria"))}>
      <DropdownMenu
        testID={part("menu")}
        open={open()}
        onOpenChange={(next) => open.set(next)}
        align="end"
        contentClass="max-h-80 w-48"
        trigger={(
          <DropdownTrigger
            testID={props.testID}
            size={props.size ?? "default"}
            expanded={open()}
            accessibilityLabel={t("walkthrough.language.selectorAria")}
            iconOnly={props.iconOnly}
            class="w-full min-w-0"
          >
            <View class="min-w-0 flex-row items-center gap-1.5">
              <Icon name="global" class="text-muted-foreground" />
              {props.iconOnly ? null : <Text class="truncate">{label(props.review.activeLanguage)}</Text>}
            </View>
          </DropdownTrigger>
        )}
      >
        <DropdownMenuLabel label={t("walkthrough.language.menuLabel")} meta />
        <DropdownMenuRadioGroup
          value={props.review.activeLanguage}
          onValueChange={(value) => {
            open.set(false);
            props.review.selectLanguage(value);
          }}
        >
          {LOCALES.map((value: Locale) => (
            <DropdownMenuRadioItem testID={part(`locale-${value}`)} value={value} label={label(value)} />
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenu>
    </TooltipView>
  );
}

export function WalkthroughModelPicker(props: { review: WalkthroughControlsReview; iconOnly?: boolean; class?: string; testID?: string }) {
  return (
    <ModelSelector
      testID={props.testID}
      providerId={props.review.activeProviderId ?? ""}
      modelId={props.review.activeModelId}
      onChange={props.review.selectModel}
      allowedProviderIds={props.review.modelProviders ?? []}
      isModelAllowed={props.review.isStructuredOutputCapable}
      tooltipsEnabled={false}
      dropdownPortalToBody
      compact={props.iconOnly}
      class={props.class}
      triggerTooltip={t("contextTooltips.panel.chooseWalkthroughModel")}
    />
  );
}

export function WalkthroughGenerateButton(props: {
  review: WalkthroughControlsReview;
  hasView: boolean;
  size?: "sm" | "default" | "lg";
  class?: string;
  labelClass?: string;
  onActed?: () => void;
  testID?: string;
}) {
  return () => {
    if (props.review.isGenerating) {
      return (
        <TooltipView class="flex-row" tooltip={bottomTip(t("contextTooltips.walkthrough.stop"))}>
          <Button
            testID={props.testID}
            variant="outline"
            size={props.size ?? "sm"}
            class={props.class}
            accessibilityLabel={t("walkthrough.action.cancel")}
            onPress={() => {
              props.review.cancel();
              props.onActed?.();
            }}
          >
            <Icon name="stop" class="size-3.5" />
            <Text class={props.labelClass}>{t("walkthrough.action.cancel")}</Text>
          </Button>
        </TooltipView>
      );
    }
    const text = props.hasView ? t("walkthrough.action.regenerate") : t("walkthrough.action.generate");
    return (
      <TooltipView
        class={cx("flex-row", props.class)}
        tooltip={bottomTip(props.hasView ? t("contextTooltips.walkthrough.regenerate") : t("contextTooltips.walkthrough.generate"))}
      >
        <Button
          testID={props.testID}
          variant="outline"
          size={props.size ?? "sm"}
          class={cx(props.review.generateDisabled && "border-border text-muted-foreground", "w-full")}
          disabled={props.review.generateDisabled}
          accessibilityLabel={text}
          onPress={() => {
            props.review.handleGenerate(props.hasView);
            props.onActed?.();
          }}
        >
          <Icon name={props.hasView ? "refresh" : "route"} class="size-3.5" />
          <Text class={props.labelClass}>{text}</Text>
        </Button>
      </TooltipView>
    );
  };
}

export function WalkthroughStepMenu(props: {
  review: WalkthroughControlsReview;
  view: WalkthroughView;
  size?: ControlSize;
  testID?: string;
}) {
  const part = (name: string) => (props.testID ? `${props.testID}-${name}` : undefined);
  const open = signal(false);
  return () => {
    if (props.view.stops.length === 0) return null;
    return (
      <TooltipView class="shrink-0 flex-row" tooltip={bottomTip(t("walkthrough.toc.jumpAria"))}>
        <DropdownMenu
          testID={part("menu")}
          open={open()}
          onOpenChange={(next) => open.set(next)}
          align="end"
          contentClass="max-h-96 w-72"
          trigger={(
            <DropdownTrigger
              testID={props.testID}
              size={props.size ?? "default"}
              expanded={open()}
              accessibilityLabel={t("walkthrough.toc.jumpAria")}
              class="shrink-0 tabular-nums"
            >
              <Text style={{ writingDirection: "ltr" }}>{`${props.review.activeStopPosition} / ${props.view.stops.length}`}</Text>
            </DropdownTrigger>
          )}
        >
          <DropdownMenuRadioGroup value={props.review.activeStopId ?? ""} onValueChange={props.review.handleSelectStop}>
            {props.view.chapters.map(({ chapter, stops }, index) => (
              <>
                {index > 0 ? <DropdownMenuSeparator /> : null}
                <DropdownMenuLabel testID={part(`chapter-${index}`)} label={chapter.title} meta truncate />
                {stops.map((stopView) => (
                  <DropdownMenuRadioItem
                    testID={part(`stop-${stopView.position}`)}
                    value={stopView.stop.id}
                    leading={<Text class="w-5 shrink-0 tabular-nums text-muted-foreground">{String(stopView.position)}</Text>}
                    label={stopView.stop.title}
                    truncate
                  />
                ))}
              </>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenu>
      </TooltipView>
    );
  };
}

function Banner(props: { testID?: string; tone: "info" | "warning" | "error"; align?: "start" | "center"; children: JSX.Element }) {
  const fill = props.tone === "info" ? "bg-status-info-background" : props.tone === "warning" ? "bg-status-warning/10" : "bg-status-error/10";
  return (
    <View testID={props.testID} class={cx("shrink-0 flex-row gap-2 px-3 py-2", props.align === "start" ? "items-start" : "items-center", fill)}>
      {props.children}
    </View>
  );
}

export function WalkthroughBanners(props: {
  review: WalkthroughControlsReview;
  view: WalkthroughView | null;
  regenerateBlockedText?: WalkthroughBlockedText;
  testID?: string;
}) {
  const part = (name: string) => (props.testID ? `${props.testID}-${name}` : undefined);
  return () => {
    const review = props.review;
    const view = props.view;
    const stageText = review.entry.stage === "collecting"
      ? t("walkthrough.stage.collecting")
      : review.entry.stage === "assembling"
        ? t("walkthrough.stage.assembling")
        : t("walkthrough.stage.asking");
    const missingText = review.languageMissing && review.modelMissing
      ? t("walkthrough.missing.languageAndModel")
      : review.languageMissing
        ? t("walkthrough.missing.language", {
          requested: label(review.activeLanguage),
          shown: review.shownLocale ? label(review.shownLocale) : "",
        })
        : t("walkthrough.missing.model", { model: review.activeModelId });
    return (
      <>
        {review.isGenerating && view ? (
          <Banner testID={part("generating")} tone="info">
            <Spinner class="size-4 shrink-0 text-status-info" />
            <Text class={cx(META, "text-foreground")}>{stageText}</Text>
          </Banner>
        ) : null}
        {review.languageMissing || review.modelMissing ? (
          <Banner testID={part("missing")} tone="info">
            <Icon name="information" class="size-4 shrink-0 text-status-info" />
            <Text class={cx(META, "min-w-0 shrink text-foreground")}>{missingText}</Text>
            <TooltipView class="ms-auto shrink-0 flex-row" tooltip={topTip(t("contextTooltips.walkthrough.generateRequested"))}>
              <Button
                testID={part("missing-generate")}
                variant="ghost"
                size="xs"
                disabled={review.generateDisabled}
                onPress={() => review.handleGenerate(false)}
                label={t("walkthrough.action.generate")}
              />
            </TooltipView>
          </Banner>
        ) : null}
        {review.regenerateBlocked ? (
          <Banner testID={part("blocked")} tone="warning" align="start">
            <Icon name="error-warning" class="mt-0.5 size-4 shrink-0 text-status-warning" />
            <Text class={cx(META, "min-w-0 shrink text-foreground")}>
              <Text class="font-semibold">{props.regenerateBlockedText?.title ?? ""}</Text>
              {" "}
              <Text class="text-muted-foreground">{props.regenerateBlockedText?.description ?? ""}</Text>
            </Text>
          </Banner>
        ) : null}
        {view?.isStale && !review.isGenerating ? (
          <Banner testID={part("stale")} tone="warning">
            <Icon name="error-warning" class="size-4 shrink-0 text-status-warning" />
            <Text class={cx(META, "min-w-0 shrink text-foreground")}>{t("walkthrough.stale.banner", { count: view.staleStopCount })}</Text>
            {!review.generateDisabled ? (
              <TooltipView class="ms-auto shrink-0 flex-row" tooltip={topTip(t("contextTooltips.walkthrough.regenerateStale"))}>
                <Button
                  testID={part("stale-regenerate")}
                  variant="ghost"
                  size="xs"
                  disabled={review.isGenerating}
                  onPress={() => review.handleGenerate(true)}
                  label={t("walkthrough.action.regenerate")}
                />
              </TooltipView>
            ) : null}
          </Banner>
        ) : null}
        {review.errorMessage ? (
          <Banner testID={part("error")} tone="error" align="start">
            <Icon name="error-warning" class="mt-0.5 size-4 shrink-0 text-status-error" />
            <Text class={cx(META, "line-clamp-2 shrink text-foreground")} tooltip={topTip(review.errorMessage)}>{review.errorMessage}</Text>
          </Banner>
        ) : null}
      </>
    );
  };
}

export function WalkthroughEmptyState(props: {
  review: WalkthroughControlsReview;
  size?: ControlSize;
  onOpenGuide?: () => void;
  testID?: string;
}) {
  const part = (name: string) => (props.testID ? `${props.testID}-${name}` : undefined);
  return () => {
    const mobile = props.size === "mobile";
    if (props.review.entry.status === "loading") {
      return (
        <View testID={props.testID} class="flex-1 items-center justify-center p-8">
          <Icon name="loader-4" class="size-6 animate-spin text-muted-foreground" />
        </View>
      );
    }
    return (
      <View testID={props.testID} class="flex-1 items-center justify-center gap-3 p-8">
        <Icon name="route" class="size-6 text-muted-foreground" />
        <Text role="header" class="text-center text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] font-semibold text-foreground">{t("walkthrough.empty.title")}</Text>
        <Text class={cx(META, "max-w-md text-center text-muted-foreground")}>{t("walkthrough.empty.description")}</Text>
        <View class={cx("max-w-full flex-row items-center gap-2 pt-1", mobile ? "w-full max-w-xs" : "flex-wrap justify-center")}>
          <WalkthroughModelPicker testID={part("model")} review={props.review} class={mobile ? "min-w-0 flex-1" : "max-w-48"} />
          <WalkthroughLanguagePicker testID={part("language")} review={props.review} size={props.size} class={mobile ? "min-w-0 flex-1" : "max-w-40"} />
        </View>
        <WalkthroughGenerateButton testID={part("generate")} review={props.review} hasView={false} size={mobile ? "default" : "sm"} />
        {mobile ? (
          <Button testID={part("guide")} variant="ghost" size="sm" onPress={() => props.onOpenGuide?.()}>
            <Icon name="question" class="size-4" />
            <Text>{t("walkthrough.help.guide")}</Text>
          </Button>
        ) : null}
      </View>
    );
  };
}

export function WalkthroughExportMenu(props: {
  review: ExportableReview;
  class?: string;
  onExport?: (format: WalkthroughExportFormat) => Promise<void> | void;
  testID?: string;
}) {
  const part = (name: string) => (props.testID ? `${props.testID}-${name}` : undefined);
  return () => {
    if (!exportOffered(props.review)) return null;
    return (
      <TooltipView class={cx("shrink-0 flex-row", props.class)} tooltip={bottomTip(t("walkthrough.export.menuAria"))}>
        <DropdownMenu
          testID={part("menu")}
          align="end"
          trigger={(
            <Button testID={props.testID} variant="ghost" size="sm" accessibilityLabel={t("walkthrough.export.menuAria")}>
              <Icon name="download" class="size-4" />
            </Button>
          )}
        >
          {EXPORT_CHOICES.map((choice) => (
            <DropdownMenuItem
              testID={part(choice.format)}
              class="flex-row items-center gap-2"
              onSelect={() => { void runExport(props.onExport, choice.format); }}
            >
              <Icon name={choice.icon} class="size-4 text-muted-foreground" />
              <Text class="text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-foreground">{t(choice.labelKey)}</Text>
            </DropdownMenuItem>
          ))}
        </DropdownMenu>
      </TooltipView>
    );
  };
}

export function WalkthroughOptions(props: {
  review: WalkthroughControlsReview;
  hasView: boolean;
  size?: ControlSize;
  onOpenChanges?: () => void;
  allStopsCollapsed?: boolean;
  onToggleAllStopsCollapsed?: () => void;
  onActed?: () => void;
  onExport?: (format: WalkthroughExportFormat) => Promise<void> | void;
  onOpenGuide?: () => void;
  testID?: string;
}) {
  const part = (name: string) => (props.testID ? `${props.testID}-${name}` : undefined);
  return () => {
    const mobile = props.size === "mobile";
    const buttonSize = mobile ? "default" : "sm";
    const toggle = props.onToggleAllStopsCollapsed;
    const openChanges = props.onOpenChanges;
    return (
      <View testID={props.testID} class="flex-col gap-3">
        <View class="flex-col gap-1.5">
          <Text class={cx(META, "text-muted-foreground")}>{t("walkthrough.options.model")}</Text>
          <WalkthroughModelPicker testID={part("model")} review={props.review} class={mobile ? undefined : "w-full max-w-none"} />
        </View>
        <View class="flex-col gap-1.5">
          <Text class={cx(META, "text-muted-foreground")}>{t("walkthrough.options.language")}</Text>
          <WalkthroughLanguagePicker testID={part("language")} review={props.review} size={props.size} class={mobile ? undefined : "w-full"} />
        </View>
        <WalkthroughGenerateButton
          testID={part("generate")}
          review={props.review}
          hasView={props.hasView}
          size={buttonSize}
          class="w-full"
          onActed={props.onActed}
        />
        {props.hasView && toggle ? (
          <Button
            testID={part("collapse")}
            variant="ghost"
            size={buttonSize}
            class="w-full"
            onPress={() => {
              toggle();
              props.onActed?.();
            }}
          >
            <Icon name="expand-up-down" class="size-4" />
            <Text>{props.allStopsCollapsed ? t("walkthrough.action.expandAllSteps") : t("walkthrough.action.collapseAllSteps")}</Text>
          </Button>
        ) : null}
        {openChanges ? (
          <Button
            testID={part("changes")}
            variant="ghost"
            size="sm"
            class="w-full"
            onPress={() => {
              openChanges();
              props.onActed?.();
            }}
          >
            <Icon name="arrow-left-right" class="size-4" />
            <Text>{t("contextPanel.mode.diff")}</Text>
          </Button>
        ) : null}
        {exportOffered(props.review) ? EXPORT_CHOICES.map((choice) => (
          <Button
            testID={part(`export-${choice.format}`)}
            variant="ghost"
            size={buttonSize}
            class="w-full"
            onPress={() => {
              props.onActed?.();
              void runExport(props.onExport, choice.format);
            }}
          >
            <Icon name={choice.icon} class="size-4" />
            <Text>{t(choice.labelKey)}</Text>
          </Button>
        )) : null}
        <Button
          testID={part("guide")}
          variant="ghost"
          size={buttonSize}
          class="w-full"
          onPress={() => {
            props.onOpenGuide?.();
            props.onActed?.();
          }}
        >
          <Icon name="question" class="size-4" />
          <Text>{t("walkthrough.help.guide")}</Text>
        </Button>
      </View>
    );
  };
}
