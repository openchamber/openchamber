import * as React from "react";

import {
  WalkthroughBanners,
  WalkthroughEmptyState,
  WalkthroughExportMenu,
  WalkthroughGenerateButton,
  WalkthroughLanguagePicker,
  WalkthroughOptions,
  WalkthroughStepMenu,
} from "@/components/views/walkthrough/WalkthroughControls";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";
import { LOCALES } from "@/lib/i18n/runtime";

import { walkthroughControlsStates, walkthroughResultOf } from "../../../src/ui/walkthrough-controls.states";
import type { WalkthroughControlsState } from "../../../src/ui/walkthrough-controls.states";
import { Tagger } from "./tag";

const noop = () => undefined;
const BLOCKED = { reason: "empty-diff" as const, model: undefined, requiredChars: undefined, availableChars: undefined };
const INLINE = new Set(["language", "generate", "steps", "export"]);

const reviewOf = (state: WalkthroughControlsState) => {
  const data = state.review;
  return {
    entry: { status: data.status, stage: data.stage, result: data.result, readiness: null, error: null },
    view: walkthroughResultOf(data),
    blocked: data.blocked ? BLOCKED : undefined,
    showStages: false,
    isGenerating: data.isGenerating,
    regenerateBlocked: data.regenerateBlocked ? BLOCKED : undefined,
    errorMessage: data.errorMessage ?? undefined,
    languageMissing: data.languageMissing,
    modelMissing: data.modelMissing,
    shownLocale: data.languageMissing ? ("en" as const) : undefined,
    activeLanguage: data.activeLanguage,
    selectLanguage: noop,
    activeModelId: data.activeModelId,
    activeProviderId: data.activeProviderId ?? "",
    modelProviders: [],
    isStructuredOutputCapable: () => true,
    selectModel: noop,
    generateDisabled: data.generateDisabled,
    handleGenerate: noop,
    cancel: noop,
    activeStopId: data.activeStopId,
    activeStopPosition: data.activeStopPosition,
    handleSelectStop: noop,
    stageProgress: { holding: false },
    hasActiveModel: true,
    retry: noop,
    switchToSavedModel: noop,
    visitedStopIds: new Set<string>(),
    scrollToStopId: null,
    clearScrollRequest: noop,
    handleActiveStopChange: noop,
    step: noop,
  };
};

function tagParts(root: HTMLElement) {
  for (const state of walkthroughControlsStates) {
    const frame = root.querySelector(`[data-testid="${state.id}-frame"]`);
    if (!frame) continue;
    const first = frame.firstElementChild;
    if (state.component === "language" || state.component === "steps" || state.component === "export") {
      first?.querySelector("button")?.setAttribute("data-testid", state.id);
    } else if (state.component === "generate") {
      (first?.querySelector("button") ?? first)?.setAttribute("data-testid", state.id);
    } else if (state.component === "banners") {
      const names = bannerNames(state);
      Array.from(frame.children).forEach((child, index) => {
        const name = names[index];
        if (name) child.setAttribute("data-testid", `${state.id}-${name}`);
      });
    } else {
      first?.setAttribute("data-testid", state.id);
    }
  }
}

function bannerNames(state: WalkthroughControlsState): string[] {
  const data = state.review;
  const view = walkthroughResultOf(data);
  return [
    ...(data.isGenerating && view ? ["generating"] : []),
    ...(data.languageMissing || data.modelMissing ? ["missing"] : []),
    ...(data.regenerateBlocked ? ["blocked"] : []),
    ...(view?.isStale && !data.isGenerating ? ["stale"] : []),
    ...(data.errorMessage ? ["error"] : []),
  ];
}

function tagMenu() {
  const fixture = document.getElementById("fixture");
  const trigger = fixture?.querySelector('[data-testid][aria-expanded="true"]');
  const id = trigger?.getAttribute("data-testid");
  const state = walkthroughControlsStates.find((entry) => entry.id === id);
  const menu = document.querySelector('[role="menu"]');
  if (!state || !menu) return;
  const items = Array.from(menu.querySelectorAll('[role="menuitem"], [role="menuitemradio"]'));
  if (state.component === "language") {
    items.forEach((item, index) => item.setAttribute("data-testid", `${state.id}-locale-${LOCALES[index]}`));
  } else if (state.component === "export") {
    ["markdown", "html"].forEach((format, index) => items[index]?.setAttribute("data-testid", `${state.id}-${format}`));
  } else if (state.component === "steps") {
    items.forEach((item, index) => item.setAttribute("data-testid", `${state.id}-stop-${index + 1}`));
  }
  let top: Element | null = menu;
  while (top?.parentElement && top.parentElement !== document.body) top = top.parentElement;
  if (fixture && top && top.parentElement === document.body && top !== fixture) fixture.append(top);
}

function MenusInFixture() {
  React.useLayoutEffect(() => {
    const observer = new MutationObserver(tagMenu);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-expanded"] });
    tagMenu();
    return () => observer.disconnect();
  }, []);
  return null;
}

function Case({ state }: { state: WalkthroughControlsState }) {
  const review = reviewOf(state);
  switch (state.component) {
    case "language":
      return <WalkthroughLanguagePicker review={review} size={state.size} />;
    case "generate":
      return <WalkthroughGenerateButton review={review} hasView={state.hasView ?? false} onActed={noop} />;
    case "steps":
      return review.view ? <WalkthroughStepMenu review={review} view={review.view} size={state.size} /> : null;
    case "banners":
      return <WalkthroughBanners review={review} view={review.view} />;
    case "empty":
      return <WalkthroughEmptyState review={review} size={state.size} />;
    case "export":
      return <WalkthroughExportMenu review={review} />;
    case "options":
      return (
        <WalkthroughOptions
          review={review}
          hasView={state.hasView ?? false}
          size={state.size}
          onOpenChanges={noop}
          allStopsCollapsed={false}
          onToggleAllStopsCollapsed={noop}
          onActed={noop}
        />
      );
  }
}

export function WalkthroughControlsFixture() {
  return (
    <I18nProvider>
      <TooltipProvider>
        <Tagger apply={tagParts} />
        <MenusInFixture />
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {walkthroughControlsStates.map((state) => (
            <div
              key={state.id}
              dir={state.direction}
              data-testid={`${state.id}-frame`}
              style={{ width: state.width, display: "flex", flexDirection: "column", alignItems: INLINE.has(state.component) ? "flex-start" : "stretch" }}
            >
              <Case state={state} />
            </div>
          ))}
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
