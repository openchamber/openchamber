import { useLayoutEffect, useRef, useState } from "react";

import { AccountBrowserStep } from "@/components/auth/AccountBrowserStep";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { dict } from "@/lib/i18n/messages/fr";

import {
  accountBrowserStepColumns,
  accountBrowserStepStates,
  cancelledView,
  fixtureLocale,
  workingView,
} from "../../../src/ui/account-browser-step.states";
import { Tagger } from "./tag";

type Frame = (typeof accountBrowserStepColumns)[number][number];

function StepFrame({ frame }: { frame: Frame }) {
  const { id, direction, width, tunnel } = frame;
  const element = useRef<HTMLDivElement>(null);
  const [view, setView] = useState(frame.view);
  const step = { view, retry: () => setView(workingView), cancel: () => setView(cancelledView) };
  useLayoutEffect(() => {
    if (element.current) tagFrame(element.current, id);
  }, [id, view]);

  return (
    <div
      ref={element}
      data-testid={`${id}-frame`}
      data-kind={view?.kind}
      data-problem={view?.kind === "problem" ? view.reason : undefined}
      dir={direction}
      style={{ width, flexShrink: 0 }}
    >
      <AccountBrowserStep step={step} tunnel={tunnel} />
    </div>
  );
}

function tagFrame(frame: HTMLElement, id: string) {
  const panel = frame.firstElementChild;
  if (!panel) return;

  panel.setAttribute("data-testid", id);
  if (frame.dataset.kind === "code") {
    const [title, description, codeLabel, waiting] = panel.querySelectorAll("p");
    const code = panel.querySelector("code");
    title?.setAttribute("data-testid", `${id}-title`);
    description?.setAttribute("data-testid", `${id}-description`);
    code?.setAttribute("data-testid", `${id}-code`);
    codeLabel?.setAttribute("data-testid", `${id}-${code ? "code-label" : "match"}`);
    waiting?.setAttribute("data-testid", `${id}-waiting`);
    panel.querySelector("img")?.setAttribute("data-testid", `${id}-qr`);
  }
  if (frame.dataset.kind === "working") panel.querySelector("p")?.setAttribute("data-testid", `${id}-working`);
  if (frame.dataset.problem) panel.querySelector("[role=alert]")?.setAttribute("data-testid", `${id}-problem-${frame.dataset.problem}`);
  const actions = panel.querySelectorAll("button");
  if (actions.length === 2) actions[0].setAttribute("data-testid", `${id}-retry`);
  actions[actions.length - 1]?.setAttribute("data-testid", `${id}-cancel`);
}

function tag(root: HTMLElement) {
  for (const { id } of accountBrowserStepStates) {
    const frame = root.querySelector<HTMLElement>(`[data-testid="${id}-frame"]`);
    if (frame) tagFrame(frame, id);
  }
}

export function AccountBrowserStepFixture() {
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    const previous = useI18nStore.getState();
    useI18nStore.setState({ locale: fixtureLocale, dictionary: dict, loadingLocale: null });
    setReady(true);
    return () => useI18nStore.setState({ locale: previous.locale, dictionary: previous.dictionary, loadingLocale: previous.loadingLocale });
  }, []);

  return ready ? (
    <I18nProvider>
      <Tagger apply={tag} />
      <div style={{ display: "flex", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {accountBrowserStepColumns.map((column) => (
          <div key={column[0].id} style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12 }}>
            {column.map((frame) => <StepFrame key={frame.id} frame={frame} />)}
          </div>
        ))}
      </div>
    </I18nProvider>
  ) : null;
}
