import { useLayoutEffect, useState } from "react";

import { GuestToastActions } from "@/components/layout/GuestToastActions";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { dict } from "@/lib/i18n/messages/es";

import { guestToastActionsLocale, guestToastActionsStates } from "../../../src/ui/guest-toast-actions.states";
import { Tagger } from "./tag";

function tag(root: HTMLElement) {
  for (const { id, props } of guestToastActionsStates) {
    const actions = root.querySelector(`[data-testid="${id}-frame"] > div`);
    if (!actions) continue;
    const buttons = actions.querySelectorAll("button");
    actions.setAttribute("data-testid", id);
    if (props.copyText !== undefined) buttons[0]?.setAttribute("data-testid", `${id}-copy`);
    if (props.dismiss) buttons[buttons.length - 1]?.setAttribute("data-testid", `${id}-dismiss`);
    actions.querySelector("[role=status]")?.setAttribute("data-testid", `${id}-failure`);
  }
}

function StateFrame({ state }: { state: (typeof guestToastActionsStates)[number] }) {
  const { id, width, direction, props } = state;
  const [dismissed, setDismissed] = useState(false);
  return (
    <div dir={direction} data-testid={`${id}-frame`} style={{ display: "flex", width }}>
      {!dismissed && <GuestToastActions {...props} onDismiss={() => setDismissed(true)} />}
    </div>
  );
}

export function GuestToastActionsFixture() {
  const [ready, setReady] = useState(false);

  useLayoutEffect(() => {
    const previous = useI18nStore.getState();
    useI18nStore.setState({ locale: guestToastActionsLocale, dictionary: dict });

    const clipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard");
    const execCommand = document.execCommand;
    const attempts = new Map<string, number>();
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText(text: string): Promise<void> {
          const state = guestToastActionsStates.find(({ props }) => props.copyText === text);
          const count = (attempts.get(text) ?? 0) + 1;
          attempts.set(text, count);
          if (state?.copyOutcome === "pending") return new Promise<void>(() => {});
          if (state?.copyOutcome === "rejected" || (state?.copyOutcome === "retry" && count === 1)) {
            return Promise.reject(new Error("Clipboard denied"));
          }
          return Promise.resolve();
        },
      },
    });
    document.execCommand = () => false;
    setReady(true);
    return () => {
      if (clipboard) Object.defineProperty(navigator, "clipboard", clipboard);
      else Reflect.deleteProperty(navigator, "clipboard");
      document.execCommand = execCommand;
      useI18nStore.setState({ locale: previous.locale, dictionary: previous.dictionary });
    };
  }, []);

  return ready && (
    <I18nProvider>
      <Tagger apply={tag} />
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {guestToastActionsStates.map((state) => <StateFrame key={state.id} state={state} />)}
      </div>
    </I18nProvider>
  );
}
