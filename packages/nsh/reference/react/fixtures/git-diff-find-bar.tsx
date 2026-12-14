import { useLayoutEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { DIFF_FIND_BAR_ATTR } from "@/components/views/diffFind/DiffFindBar";
import { GitDiffFindBar } from "@/components/views/git/GitDiffFindBar";
import { I18nProvider, useI18n, useI18nStore } from "@/lib/i18n";
import { dict } from "@/lib/i18n/messages/fr";

import {
  fixtureDiffFind, gitDiffFindBarButtons, gitDiffFindBarFrameHeight, gitDiffFindBarLocale, gitDiffFindBarStates,
  type GitDiffFindBarState,
} from "../../../src/ui/git-diff-find-bar.states";
import { Tagger } from "./tag";

function tagControls(root: HTMLElement) {
  for (const { id } of gitDiffFindBarStates) {
    const frame = root.querySelector(`[data-testid="${id}-frame"]`);
    const bar = frame?.querySelector(`[${DIFF_FIND_BAR_ATTR}]`);
    if (!bar) continue;

    bar.setAttribute("data-testid", id);
    bar.querySelector("input")?.setAttribute("data-testid", `${id}-input`);
    bar.querySelector('[aria-live="polite"]')?.setAttribute("data-testid", `${id}-count`);
    bar.querySelector("p")?.setAttribute("data-testid", `${id}-warning`);
    const buttons = bar.querySelectorAll("button");
    gitDiffFindBarButtons.forEach((action, index) => {
      buttons[index]?.setAttribute("data-testid", `${id}-${action}`);
    });
  }
}

function TagTooltips() {
  useLayoutEffect(() => {
    const root = document.getElementById("fixture");
    if (!root) return;
    const tagTooltips = () => {
      const tooltips = Array.from(document.querySelectorAll('[data-slot="tooltip-content"][data-open]'));
      for (const trigger of root.querySelectorAll(`[${DIFF_FIND_BAR_ATTR}] [data-slot="tooltip-trigger"][data-popup-open]`)) {
        const button = trigger.matches("button") ? trigger : trigger.querySelector("button");
        const buttonID = button?.getAttribute("data-testid");
        const tooltip = tooltips.find((popup) => popup.textContent === button?.getAttribute("aria-label"));
        if (!buttonID || !tooltip) continue;

        tooltip.setAttribute("data-testid", `${buttonID}-tooltip`);
        const portal = Array.from(document.body.children).find((child) => child !== root && child.contains(tooltip));
        if (portal) root.append(portal);
      }
    };
    const observer = new MutationObserver(tagTooltips);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-popup-open", "data-open"] });
    tagTooltips();
    return () => observer.disconnect();
  }, []);
  return null;
}

function FindFrame({ state }: { state: GitDiffFindBarState }) {
  const { id, width, direction, props, hasTrigger } = state;
  const { find } = props;
  const { t } = useI18n();
  const [isOpen, setOpen] = useState(find.isOpen);
  const [query, setQuery] = useState(find.query);
  const [currentIndex, setCurrentIndex] = useState(find.currentIndex);
  const [focusNonce, setFocusNonce] = useState(props.focusNonce);
  const total = find.matches.length;
  const openBar = () => {
    setOpen(true);
    setFocusNonce((nonce) => nonce + 1);
  };
  const move = (offset: number) => {
    if (total > 0) setCurrentIndex((index) => (index + offset + total) % total);
  };
  const result = fixtureDiffFind({ ...find, isOpen, query, currentIndex }, {
    open: openBar,
    close: () => setOpen(false),
    setQuery,
    next: () => move(1),
    previous: () => move(-1),
    openWithQuery: (value) => {
      setQuery(value);
      openBar();
    },
  });

  return (
    <div dir={direction} data-testid={`${id}-frame`} style={{ position: "relative", width, height: gitDiffFindBarFrameHeight }}>
      {hasTrigger ? (
        <Button type="button" data-testid={`${id}-open`} variant="ghost" size="sm" onClick={openBar}>
          {t("diffFind.placeholder")}
        </Button>
      ) : null}
      <GitDiffFindBar find={result} focusNonce={focusNonce} />
    </div>
  );
}

export function GitDiffFindBarFixture() {
  const locale = useI18nStore((state) => state.locale);
  useLayoutEffect(() => {
    const previous = useI18nStore.getState();
    useI18nStore.setState({ locale: gitDiffFindBarLocale, dictionary: dict, loadingLocale: null });
    return () => useI18nStore.setState(previous);
  }, []);

  return (
    <I18nProvider>
      <Tagger apply={tagControls} />
      <TagTooltips />
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 8, padding: 16 }}>
        {locale === gitDiffFindBarLocale ? gitDiffFindBarStates.map((state) => <FindFrame key={state.id} state={state} />) : null}
      </div>
    </I18nProvider>
  );
}
