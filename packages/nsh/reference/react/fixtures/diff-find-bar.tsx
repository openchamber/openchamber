import { useLayoutEffect, useState } from "react";

import { DiffFindBar, DIFF_FIND_BAR_ATTR } from "@/components/views/diffFind/DiffFindBar";
import { Button } from "@/components/ui/button";
import { I18nProvider, useI18n, useI18nStore } from "@/lib/i18n";
import { dict } from "@/lib/i18n/messages/fr";

import { diffFindBarLocale, diffFindBarStates } from "../../../src/ui/diff-find-bar.states";
import type { DiffFindBarState } from "../../../src/ui/diff-find-bar.states";
import { Tagger } from "./tag";

const actions = ["previous", "next", "close"] as const;

function FindFrame({ state }: { state: DiffFindBarState }) {
  const { t } = useI18n();
  const { id, width, direction, props, canRefocus } = state;
  const [query, setQuery] = useState(props.query);
  const [currentIndex, setCurrentIndex] = useState(props.currentIndex);
  const [open, setOpen] = useState(true);
  const [focusNonce, setFocusNonce] = useState(props.focusNonce);
  const move = (offset: number) => {
    if (props.total > 0) setCurrentIndex((index) => (index + offset + props.total) % props.total);
  };
  return (
    <div data-testid={`${id}-frame`} dir={direction} style={{ position: "relative", width, height: canRefocus ? 82 : 58 }}>
      {open ? (
        <DiffFindBar
          {...props}
          query={query}
          currentIndex={currentIndex}
          focusNonce={focusNonce}
          onQueryChange={setQuery}
          onNext={() => move(1)}
          onPrevious={() => move(-1)}
          onClose={() => setOpen(false)}
        />
      ) : null}
      {canRefocus ? (
        <Button
          type="button"
          data-testid={`${id}-request`}
          variant="ghost"
          size="sm"
          className="absolute bottom-0 inset-s-0 bg-transparent"
          aria-label={t("diffFind.placeholder")}
          onClick={() => setFocusNonce((nonce) => (nonce ?? 0) + 1)}
        />
      ) : null}
    </div>
  );
}

function tagControls(root: HTMLElement) {
  for (const { id } of diffFindBarStates) {
    const bar = root.querySelector(`[data-testid="${id}-frame"] [${DIFF_FIND_BAR_ATTR}]`);
    if (!bar) continue;
    bar.setAttribute("data-testid", id);
    bar.querySelector("input")?.setAttribute("data-testid", `${id}-input`);
    bar.querySelector("[aria-live]")?.setAttribute("data-testid", `${id}-count`);
    bar.querySelector("p")?.setAttribute("data-testid", `${id}-warning`);
    bar.querySelectorAll("button").forEach((button, index) => {
      const actionId = `${id}-${actions[index]}`;
      button.setAttribute("data-testid", actionId);
      if (button.disabled) {
        button.closest('span[data-slot="tooltip-trigger"]')?.setAttribute("data-testid", `${actionId}-trigger`);
      }
    });
  }
}

function TooltipTags() {
  useLayoutEffect(() => {
    const tag = () => {
      const popups = [...document.querySelectorAll('[data-slot="tooltip-content"][data-open]')];
      const triggers = document.querySelectorAll(`[${DIFF_FIND_BAR_ATTR}] [data-popup-open][data-slot="tooltip-trigger"]`);
      for (const trigger of triggers) {
        const button = trigger.matches("button") ? trigger : trigger.querySelector("button");
        const id = button?.getAttribute("data-testid");
        const label = button?.getAttribute("aria-label");
        const popup = popups.find((candidate) => candidate.textContent === label && !candidate.hasAttribute("data-testid"));
        if (!id || !popup) continue;
        popup.setAttribute("data-testid", `${id}-tooltip`);
        const portal = popup.closest("[data-base-ui-portal]");
        if (portal?.parentElement === document.body) document.getElementById("fixture")?.append(portal);
      }
    };
    const observer = new MutationObserver(tag);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-open", "data-popup-open"] });
    tag();
    return () => observer.disconnect();
  }, []);
  return null;
}

export function DiffFindBarFixture() {
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    useI18nStore.setState({ locale: diffFindBarLocale, dictionary: dict, loadingLocale: null });
    setReady(true);
  }, []);
  return (
    <I18nProvider>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 4, padding: 16 }}>
        <Tagger apply={tagControls} />
        <TooltipTags />
        {ready ? diffFindBarStates.map((state) => <FindFrame key={state.id} state={state} />) : null}
      </div>
    </I18nProvider>
  );
}
