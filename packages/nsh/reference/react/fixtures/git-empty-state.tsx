import { useState } from "react";

import { GitEmptyState } from "@/components/views/git/GitEmptyState";
import { formatMessage, I18nProvider, useI18n } from "@/lib/i18n";
import { dict } from "@/lib/i18n/messages/ar";
import { I18nContext, type I18nContextValue } from "@/lib/i18n/react-context";

import { gitEmptyStateLocale, gitEmptyStateStates, type GitEmptyStateState } from "../../../src/ui/git-empty-state.states";
import { Tagger } from "./tag";

function tag(root: HTMLElement) {
  for (const { id } of gitEmptyStateStates) {
    const emptyState = root.querySelector(`[data-testid="${id}-frame"] > div`);
    emptyState?.setAttribute("data-testid", id);
    emptyState?.querySelector(":scope > svg")?.setAttribute("data-testid", `${id}-icon`);
    const paragraphs = emptyState?.querySelectorAll(":scope > p");
    paragraphs?.[0]?.setAttribute("data-testid", `${id}-title`);
    paragraphs?.[1]?.setAttribute("data-testid", `${id}-description`);
    const button = emptyState?.querySelector(":scope > button");
    button?.setAttribute("data-testid", `${id}-stashes`);
    button?.querySelector("svg")?.setAttribute("data-testid", `${id}-stash-icon`);
  }
}

function Frame({ state }: { state: GitEmptyStateState }) {
  const { id, width, direction, props } = state;
  const [opened, setOpened] = useState(false);

  return (
    <div dir={direction} data-testid={`${id}-frame`} style={{ position: "relative", width }}>
      <GitEmptyState onOpenStashes={props.onOpenStashes && (() => setOpened(true))} />
      {opened && (
        <div
          data-testid={`${id}-opened`}
          style={{ position: "absolute", insetInlineStart: 0, top: 0, width: 4, height: 4, background: "var(--foreground)" }}
        />
      )}
    </div>
  );
}

function States() {
  const i18n = useI18n();
  const t: I18nContextValue["t"] = (key, params) => formatMessage(dict, key, params);

  return (
    <I18nContext.Provider value={{ ...i18n, locale: gitEmptyStateLocale, direction: "rtl", t }}>
      <Tagger apply={tag} />
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {gitEmptyStateStates.map((state) => <Frame key={state.id} state={state} />)}
      </div>
    </I18nContext.Provider>
  );
}

export function GitEmptyStateFixture() {
  return <I18nProvider><States /></I18nProvider>;
}
