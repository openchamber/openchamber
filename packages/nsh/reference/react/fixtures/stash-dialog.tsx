import { useLayoutEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { OverlayContainerContext } from "@/components/ui/overlay-container";
import { Toaster } from "@/components/ui/sonner";
import { StashDialog } from "@/components/views/git/StashDialog";
import { I18nProvider, useI18n } from "@/lib/i18n";
import { useI18nStore } from "@/lib/i18n/store";

import { stashDialogStates } from "../../../src/ui/stash-dialog.states";
import { Tagger } from "./tag";

type State = (typeof stashDialogStates)[number];

function StashDialogFrame({ state }: { state: State }) {
  const { t, locale } = useI18n();
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(state.props.open);
  const prepared = useRef(false);
  const fail = useRef(state.result === "fail-once");
  const { id, props } = state;
  const ready = !state.locale || locale === state.locale;

  useLayoutEffect(() => {
    if (state.locale) void useI18nStore.getState().setLocale(state.locale);
  }, [state.locale]);

  function tag(root: HTMLElement) {
    const popup = frame?.querySelector('[data-slot="dialog-content"]');
    if (!popup) return;

    const buttons = popup.querySelectorAll<HTMLButtonElement>('[data-slot="dialog-footer"] button');
    const checkbox = popup.querySelector('[role="checkbox"]');
    const label = checkbox?.parentElement?.nextElementSibling;
    if (!prepared.current && label instanceof HTMLElement && buttons[1]) {
      prepared.current = true;
      if (props.defaultRestoreAfter === false) label.click();
      if (props.processing) queueMicrotask(() => buttons[1].click());
    }

    const layer = frame?.querySelector<HTMLElement>('[data-slot="dialog-layer"]');
    if (layer && props.availableWidth) {
      layer.style.paddingInline = `max(16px, calc((100% - ${props.availableWidth}px) / 2 + 16px))`;
    }
    popup.setAttribute("data-testid", id);
    frame?.querySelector('[data-slot="dialog-overlay"]')?.setAttribute("data-testid", `${id}-backdrop`);
    popup.querySelector('[data-slot="dialog-title"]')?.setAttribute("data-testid", `${id}-title`);
    popup.querySelector('[data-slot="dialog-description"]')?.setAttribute("data-testid", `${id}-description`);
    popup.querySelector("p.mb-3")?.setAttribute("data-testid", `${id}-intro`);
    popup.querySelectorAll("ol > li").forEach((row, index) => row.setAttribute("data-testid", `${id}-step-${index + 1}`));
    checkbox?.setAttribute("data-testid", `${id}-restore`);
    const mark = checkbox?.matches('[aria-checked="true"]') ? checkbox.querySelector("svg") : null;
    mark?.setAttribute("data-testid", `${id}-restore-mark`);
    if (!mark) checkbox?.querySelector("svg")?.removeAttribute("data-testid");
    label?.setAttribute("data-testid", `${id}-restore-label`);
    buttons[0]?.setAttribute("data-testid", `${id}-cancel`);
    buttons[1]?.setAttribute("data-testid", `${id}-confirm`);
    root.querySelector("[data-sonner-toast]")?.setAttribute("data-testid", `${id}-error`);
    const close = popup.querySelector('[data-slot="dialog-close"]');
    const closeLabel = close?.querySelector<HTMLElement>(".sr-only");
    if (close && closeLabel?.textContent) {
      close.setAttribute("aria-label", closeLabel.textContent);
      closeLabel.hidden = true;
    }
  }

  return (
    <div ref={setFrame} className="relative h-screen w-screen bg-background p-4">
      {frame && ready ? (
        <OverlayContainerContext.Provider value={frame}>
          <Tagger apply={tag} />
          {!open ? (
            <Button data-testid={`${id}-open`} onClick={() => setOpen(true)}>{t("gitView.stash.title")}</Button>
          ) : null}
          <StashDialog
            open={open}
            onOpenChange={setOpen}
            operation={props.operation}
            targetBranch={props.targetBranch}
            onConfirm={() => {
              if (state.result === "pending") return new Promise<void>(() => {});
              if (fail.current) {
                fail.current = false;
                return Promise.reject(new Error(t("gitView.branch.operationFailed")));
              }
              return Promise.resolve();
            }}
          />
          {state.result === "fail-once" ? <Toaster /> : null}
        </OverlayContainerContext.Provider>
      ) : null}
    </div>
  );
}

export const stashDialogFixtures = stashDialogStates.map((state) => [
  state.id,
  function StashDialogFixture() {
    return (
      <I18nProvider>
        <StashDialogFrame state={state} />
      </I18nProvider>
    );
  },
] as const);
