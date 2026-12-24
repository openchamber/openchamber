import { computed, signal, Text, View } from "nsh";

import type { WalkthroughReview } from "@/components/views/walkthrough/useWalkthroughReview";
import type { useWalkthroughReviewedFiles } from "@/components/views/walkthrough/useWalkthroughReviewedFiles";
import type { DiffCommentOrigin } from "@/lib/diffCommentOrigin";
import type { WalkthroughTarget } from "@/lib/walkthrough/types";

import { locale, t } from "../lib/i18n";
import { Icon } from "./icon";
import { MOBILE_HEADER_BUTTON_CLASS, MOBILE_HEADER_CLASS, MOBILE_HEADER_TITLE_CLASS } from "./mobile-header/mobile-header";
import { MobileOverlayPanel } from "./mobile-overlay-panel/mobile-overlay-panel";
import { UnreviewedFilesToggle } from "./unreviewed-files-toggle";
import { WalkthroughBlocker } from "./walkthrough-blocker";
import { WalkthroughBanners, WalkthroughEmptyState, WalkthroughOptions, WalkthroughStepMenu } from "./walkthrough-controls";
import type { WalkthroughBlockedText, WalkthroughExportFormat } from "./walkthrough-controls";
import { WalkthroughStages } from "./walkthrough-stages";
import { WalkthroughStream } from "./walkthrough-stream";
import { WalkthroughToc } from "./walkthrough-toc";

export type MobileWalkthroughScreenProps = {
  directory: string;
  target: WalkthroughTarget;
  subtitle: string;
  revision: string;
  visible: boolean;
  onBack: () => void;
  review?: WalkthroughReview;
  walkthroughState?: ReturnType<typeof useWalkthroughReviewedFiles>;
  commentOrigin?: DiffCommentOrigin;
  blockedText?: WalkthroughBlockedText;
  regenerateBlockedText?: WalkthroughBlockedText;
  onExport?: (format: WalkthroughExportFormat) => Promise<void> | void;
  onOpenGuide?: () => void;
  testID?: string;
};

const noop = () => undefined;

const emptyReview = {
  entry: { status: "idle", stage: null, result: null, readiness: null, error: null },
  view: null,
  isGenerating: false,
  showStages: false,
  stageProgress: { completedCount: 0, activeIndex: null, holding: false },
  blocked: undefined,
  regenerateBlocked: undefined,
  errorMessage: undefined,
  languageMissing: false,
  modelMissing: false,
  shownLocale: undefined,
  selectLanguage: noop,
  activeModelId: "",
  activeProviderId: "",
  hasActiveModel: false,
  modelProviders: undefined,
  isStructuredOutputCapable: () => false,
  selectModel: noop,
  generateDisabled: true,
  handleGenerate: noop,
  cancel: noop,
  retry: noop,
  switchToSavedModel: noop,
  activeStopId: null,
  activeStopPosition: 1,
  visitedStopIds: new Set<string>(),
  scrollToStopId: null,
  clearScrollRequest: noop,
  handleActiveStopChange: noop,
  handleSelectStop: noop,
  step: noop,
} satisfies Omit<WalkthroughReview, "activeLanguage">;

const emptyReviewedFiles = {
  reviewedPaths: new Set<string>(),
  totalFileCount: 0,
  toggleFileReviewed: noop,
  collapsedStopIds: new Set<string>(),
  toggleStopCollapsed: noop,
  expandStop: noop,
  allStopsCollapsed: false,
  toggleAllStopsCollapsed: noop,
} satisfies ReturnType<typeof useWalkthroughReviewedFiles>;

export function MobileWalkthroughScreen(props: MobileWalkthroughScreenProps) {
  const review = () => props.review ?? { ...emptyReview, activeLanguage: locale() };
  const walkthrough = () => props.walkthroughState ?? emptyReviewedFiles;
  const view = computed(() => review().view);
  const blockedState = computed(() => review().blocked);
  const showStages = computed(() => review().showStages);
  const optionsOpen = signal(false);
  const unreviewedOnly = signal(false);
  const readingAt = signal<string | null>(null);
  const generatedAt = () => review().entry.result?.generatedAt ?? null;
  const reading = () => view() !== null && readingAt() !== null && readingAt() === generatedAt();
  const part = (name: string) => props.testID ? `${props.testID}-${name}` : undefined;
  const closeOptions = () => optionsOpen.set(false);
  const openStop = (stopId: string) => {
    review().handleSelectStop(stopId);
    readingAt.set(generatedAt());
  };
  const goBack = () => {
    if (reading()) readingAt.set(null);
    else props.onBack();
  };

  return (
    <View testID={props.testID} class="h-full flex-col overflow-hidden bg-background text-foreground">
      <View testID={part("header")} class={`${MOBILE_HEADER_CLASS} border-b border-edge text-foreground`}>
        <View testID={part("back")} role="button" accessibilityLabel={t("header.actions.backAria")} class={MOBILE_HEADER_BUTTON_CLASS} onPress={goBack}>
          <Icon name="arrow-left" class="size-5" />
        </View>
        <View class="min-w-0 flex-1 px-1">
          <Text role="header" accessibilityLevel={2} class={`truncate ${MOBILE_HEADER_TITLE_CLASS}`}>{t("contextPanel.mode.walkthrough")}</Text>
          <Text testID={part("subtitle")} class="truncate text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">{props.subtitle}</Text>
        </View>
        {view() ? <UnreviewedFilesToggle compact enabled={unreviewedOnly()} onChange={(enabled) => unreviewedOnly.set(enabled)} testID={part("filter")} /> : null}
        {() => {
          const shown = view();
          if (reading() && shown) {
            return (
              <>
                <View testID={part("previous")} role="button" accessibilityLabel={t("walkthrough.action.previous")} class={MOBILE_HEADER_BUTTON_CLASS} onPress={() => review().step(-1)}>
                  <Icon name="arrow-right-s" class="size-5 rotate-180 rtl:rotate-0" />
                </View>
                <WalkthroughStepMenu testID={part("step")} review={review()} view={shown} size="mobile" />
                <View testID={part("next")} role="button" accessibilityLabel={t("walkthrough.action.next")} class={MOBILE_HEADER_BUTTON_CLASS} onPress={() => review().step(1)}>
                  <Icon name="arrow-right-s" class="size-5 rtl:rotate-180" />
                </View>
              </>
            );
          }
          return shown || blockedState() || showStages() ? (
            <View
              testID={part("more")}
              role="button"
              accessibilityLabel={t("walkthrough.options.moreAria")}
              accessibilityState={{ expanded: optionsOpen() }}
              class={MOBILE_HEADER_BUTTON_CLASS}
              onPress={() => optionsOpen.set(true)}
            >
              <Icon name="more" class="size-5" />
            </View>
          ) : null;
        }}
      </View>
      <WalkthroughBanners testID={part("banners")} review={review()} view={view()} regenerateBlockedText={props.regenerateBlockedText} />
      <View class="min-h-0 flex-1 flex-col">
        {() => {
          const blocked = blockedState();
          if (blocked) return (
            <WalkthroughBlocker
              testID={part("blocked")}
              {...blocked}
              text={props.blockedText}
              callableProviders={review().modelProviders}
              onRetry={() => review().retry()}
              onModelSaved={() => review().switchToSavedModel()}
            />
          );
          if (showStages()) return (
            <View testID={part("stages")} class="flex-1 items-center justify-center gap-3 p-8">
              <WalkthroughStages progress={review().stageProgress} />
            </View>
          );
          const shown = view();
          if (shown && reading()) return (
            <WalkthroughStream
              testID={part("stream")}
              view={shown}
              unreviewedOnly={unreviewedOnly()}
              allFilesReviewed={walkthrough().totalFileCount > 0 && walkthrough().reviewedPaths.size === walkthrough().totalFileCount}
              activeStopId={review().activeStopId}
              scrollToStopId={review().scrollToStopId}
              onActiveStopChange={(stopId: string) => review().handleActiveStopChange(stopId)}
              onScrollHandled={() => review().clearScrollRequest()}
              renderSideBySide={false}
              wrapLines
              commentOrigin={props.commentOrigin}
              commentDirectory={props.directory}
              reviewedPaths={walkthrough().reviewedPaths}
              onToggleFileReviewed={(path: string) => walkthrough().toggleFileReviewed(path)}
              collapsedStopIds={walkthrough().collapsedStopIds}
              onToggleStopCollapsed={(id: string) => walkthrough().toggleStopCollapsed(id)}
              onExpandStop={(id: string) => walkthrough().expandStop(id)}
            />
          );
          return shown ? (
            <WalkthroughToc
              testID={part("toc")}
              view={shown}
              activeStopId={review().activeStopId}
              visitedStopIds={review().visitedStopIds}
              reviewedPaths={walkthrough().reviewedPaths}
              totalFileCount={walkthrough().totalFileCount}
              onSelectStop={openStop}
            />
          ) : <WalkthroughEmptyState testID={part("empty")} review={review()} size="mobile" onOpenGuide={props.onOpenGuide} />;
        }}
      </View>
      <MobileOverlayPanel testID={part("panel")} open={optionsOpen()} onClose={closeOptions} title={t("walkthrough.options.title")}>
        <WalkthroughOptions
          testID={part("options")}
          review={review()}
          hasView={view() !== null}
          size="mobile"
          allStopsCollapsed={walkthrough().allStopsCollapsed}
          onToggleAllStopsCollapsed={() => walkthrough().toggleAllStopsCollapsed()}
          onActed={closeOptions}
          onExport={props.onExport}
          onOpenGuide={props.onOpenGuide}
        />
      </MobileOverlayPanel>
    </View>
  );
}
