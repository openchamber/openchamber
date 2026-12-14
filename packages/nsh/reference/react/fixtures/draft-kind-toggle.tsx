import { useLayoutEffect, useState } from "react";

import { DraftKindToggle } from "@/components/chat/composer/ui/DraftKindToggle";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { dict as arabicDictionary } from "@/lib/i18n/messages/ar";
import { UNASSIGNED_SHORTCUT } from "@/lib/shortcuts";
import { useUIStore } from "@/stores/useUIStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { draftKindToggleStates } from "../../../src/ui/draft-kind-toggle.states";
import type { DraftKindToggleState } from "../../../src/ui/draft-kind-toggle.states";

function tagControls(root: HTMLElement) {
  for (const frame of root.querySelectorAll<HTMLElement>("[data-draft-kind]")) {
    const id = frame.dataset.draftKind;
    const group = frame.querySelector('[role="group"]');
    const [session, lead] = frame.querySelectorAll("button");
    if (!id || !group || !session || !lead) continue;
    group.setAttribute("data-testid", id);
    session.setAttribute("data-testid", `${id}-session`);
    lead.setAttribute("data-testid", `${id}-lead`);
    const description = group.querySelector<HTMLElement>(".sr-only");
    if (description) description.hidden = true;
    if (lead.hasAttribute("data-popup-open")) {
      const popup = document.querySelector('[data-slot="tooltip-content"]:not([data-ending-style])');
      popup?.setAttribute("data-testid", `${id}-tooltip`);
    }
  }
}

function DraftKindFrames({ variant }: { variant?: DraftKindToggleState["fixture"] }) {
  const states = draftKindToggleStates.filter((state) => state.fixture === variant);
  const initial = states[0];
  const [ready, setReady] = useState(false);

  useLayoutEffect(() => {
    const root = document.getElementById("fixture");
    if (!root || !initial) return;
    const { newSessionDraft } = useSessionUIStore.getState();
    const { shortcutOverrides } = useUIStore.getState();
    const { locale, dictionary } = useI18nStore.getState();
    const rootFloat = root.style.cssFloat;
    const restoreBootstrap = Object.getOwnPropertyDescriptor(window, "__VSCODE_CONFIG__");
    if (initial.props.isVSCodeRuntime) {
      Object.defineProperty(window, "__VSCODE_CONFIG__", { configurable: true, value: {} });
    }
    useSessionUIStore.setState({ newSessionDraft: { ...newSessionDraft, open: true, lead: initial.lead ? true : undefined } });
    useUIStore.setState({ shortcutOverrides: initial.props.shortcut === "" ? { new_lead: UNASSIGNED_SHORTCUT } : {} });

    if (initial.locale === "ar") {
      root.style.cssFloat = "left";
      useI18nStore.setState({ locale: initial.locale, dictionary: arabicDictionary });
    }
    setReady(true);
    const tag = () => tagControls(root);
    const observer = new MutationObserver(tag);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-popup-open"] });
    return () => {
      observer.disconnect();
      useSessionUIStore.setState({ newSessionDraft });
      useUIStore.setState({ shortcutOverrides });
      if (initial.locale) {
        root.style.cssFloat = rootFloat;
        useI18nStore.setState({ locale, dictionary });
      }
      if (initial.props.isVSCodeRuntime) {
        if (restoreBootstrap) Object.defineProperty(window, "__VSCODE_CONFIG__", restoreBootstrap);
        else Reflect.deleteProperty(window, "__VSCODE_CONFIG__");
      }
    };
  }, [initial]);

  return (
    <I18nProvider>
      <TooltipProvider delayDuration={300} skipDelayDuration={150}>
        <div dir="ltr" style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: "96px 128px 16px" }}>
          {ready && states.map(({ id, width, direction, props }) => (
            <div key={id} dir={direction} data-draft-kind={id} data-testid={`${id}-frame`} style={{ display: "flex", width }}>
              <DraftKindToggle compact={props.compact} />
            </div>
          ))}
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}

export function DraftKindToggleFixture() {
  return <DraftKindFrames />;
}

export function DraftKindToggleTranslatedFixture() {
  return <DraftKindFrames variant="translated" />;
}

export function DraftKindToggleVSCodeFixture() {
  return <DraftKindFrames variant="vscode" />;
}
