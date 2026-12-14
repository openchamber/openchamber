import { useLayoutEffect, useState } from "react";

import { AskOtherModelsDialog } from "@/components/multirun/AskOtherModelsDialog";
import { Button } from "@/components/ui/button";
import { OverlayContainerContext } from "@/components/ui/overlay-container";
import { Toaster } from "@/components/ui/sonner";
import { I18nProvider, useI18n, useI18nStore } from "@/lib/i18n";
import { opencodeClient } from "@/lib/opencode/client";
import type { MessagePage } from "@/lib/opencode/client";
import { useConfigStore } from "@/stores/useConfigStore";
import { useUIStore } from "@/stores/useUIStore";

import { askOtherModelsDialogStates, askProviders, askSession, FIRST_TURN_ID, MODEL_NAME } from "../../../src/ui/ask-other-models-dialog.states";
import type { AskOtherModelsDialogState } from "../../../src/ui/ask-other-models-dialog.states";

function firstPromptPage(messageId?: string): MessagePage {
  return {
    items: messageId ? [{
      info: { id: messageId, role: "user", sessionID: askSession.id, time: { created: 1 } },
      parts: [],
    }] : [],
    cursor: {},
  };
}

function installFixtureData(state: AskOtherModelsDialogState) {
  const config = useConfigStore.getState();
  const ui = useUIStore.getState();
  const read = opencodeClient.getSessionMessages;
  const fetchBefore = globalThis.fetch;
  let reads = 0;
  useUIStore.setState({ isMobile: false, favoriteModels: [], recentModels: [], hiddenModels: [], providerOrder: [] });
  useConfigStore.setState({ providers: askProviders });
  opencodeClient.getSessionMessages = async (id, options, directory) => {
    if (id !== askSession.id) return read.call(opencodeClient, id, options, directory);
    const count = ++reads;
    if (state.prompt === "checking" || (count > 1 && state.launch === "pending")) return new Promise(() => {});
    if (state.prompt === "unavailable") throw new Error("History unavailable");
    if (state.prompt === "missing" || (count > 1 && state.launch === "later")) return firstPromptPage();
    return firstPromptPage(state.prompt === "later" ? "msg_ask_earlier" : FIRST_TURN_ID);
  };
  globalThis.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input), location.href);
    if (url.pathname === `/api/openchamber/sessions/${askSession.id}/metadata` && init?.method === "POST") {
      const { patch } = JSON.parse(String(init.body));
      return Response.json({ metadata: patch });
    }
    return fetchBefore(input, init);
  };
  return () => {
    opencodeClient.getSessionMessages = read;
    globalThis.fetch = fetchBefore;
    useConfigStore.setState({ providers: config.providers });
    useUIStore.setState({
      isMobile: ui.isMobile,
      favoriteModels: ui.favoriteModels,
      recentModels: ui.recentModels,
      hiddenModels: ui.hiddenModels,
      providerOrder: ui.providerOrder,
      runOverviewKey: ui.runOverviewKey,
    });
  };
}

function Scenario({ state, frame }: { state: AskOtherModelsDialogState; frame: HTMLDivElement }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(state.open);
  const { id, count, starting } = state;

  useLayoutEffect(() => {
    let seeding = count > 0;
    let picked = 0;
    let openedPicker = false;
    const tag = (element: Element | null | undefined, part: string) => {
      element?.setAttribute("data-testid", `${id}-${part}`);
    };
    const sync = () => {
      tag(frame.querySelector("[data-sonner-toast]"), "toast");
      const popup = frame.querySelector('[data-slot="dialog-content"]');
      if (!popup) return;
      tag(popup, "popup");
      tag(frame.querySelector('[data-slot="dialog-overlay"]'), "backdrop");
      const header = popup.querySelector('[data-slot="dialog-header"]');
      const footer = popup.querySelector('[data-slot="dialog-footer"]');
      tag(header, "header");
      tag(popup.querySelector('[data-slot="dialog-title"]'), "title");
      tag(popup.querySelector('[data-slot="dialog-description"]'), "description");
      tag(popup.querySelector('[data-slot="dialog-close"]'), "close");
      tag(footer, "footer");
      const [cancel, start] = footer?.querySelectorAll("button") ?? [];
      tag(cancel, "cancel");
      tag(start, "start");

      const picker = header?.nextElementSibling;
      if (!picker || picker === footer) return;
      tag(picker, "picker");
      const row = picker.firstElementChild;
      const add = row?.firstElementChild?.querySelector("button");
      const chips = row?.children[1]?.children;
      const search = picker.querySelector('input[role="combobox"]');
      const option = [...picker.querySelectorAll<HTMLElement>('[role="option"]')].find((node) => node.textContent?.includes(MODEL_NAME));
      tag(add, "picker-add");
      tag(search, "picker-search");
      tag(option, "picker-option-0");
      [...(chips ?? [])].forEach((chip, i) => {
        tag(chip, `picker-chip-${i}`);
        tag(chip.firstElementChild?.querySelector("button"), `picker-remove-${i}`);
        tag(chip.querySelector('[role="combobox"]'), `picker-variant-${i}`);
      });
      if (chips?.length === 1) {
        tag([...frame.querySelectorAll('[role="option"]')].find((node) => node.textContent?.trim() === "high"), "picker-variant-0-high");
      }
      if (!seeding || !add) return;
      if (!openedPicker) {
        openedPicker = true;
        add.click();
      } else if (picked < count && (chips?.length ?? 0) === picked && option) {
        picked += 1;
        option.click();
      } else if (chips?.length === count && search) {
        add.click();
      } else if (chips?.length === count && !search && start && !start.disabled) {
        seeding = false;
        if (starting) start.click();
      }
    };
    const observer = new MutationObserver(sync);
    observer.observe(frame, { childList: true, subtree: true });
    sync();
    return () => observer.disconnect();
  }, [count, frame, id, starting]);

  return (
    <OverlayContainerContext.Provider value={frame}>
      <div style={{ padding: 16 }}>
        <Button data-testid={`${id}-open`} onClick={() => setOpen(true)}>{t("multirun.ask.title")}</Button>
      </div>
      <AskOtherModelsDialog
        open={open}
        session={state.launch === "error" ? { ...askSession, model: undefined } : askSession}
        turnUserMessageId={FIRST_TURN_ID}
        onOpenChange={setOpen}
      />
      <Toaster />
    </OverlayContainerContext.Provider>
  );
}

function AskOtherModelsDialogFixture({ state }: { state: AskOtherModelsDialogState }) {
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    let live = true;
    const restore = installFixtureData(state);
    const i18n = useI18nStore.getState();
    if (i18n.locale === state.locale) setReady(true);
    else void i18n.setLocale(state.locale).then(() => { if (live) setReady(true); });
    return () => {
      live = false;
      restore();
    };
  }, [state]);
  return (
    <div ref={setFrame} dir={state.direction} style={{ width: "100vw", height: "100vh", position: "relative", transform: "translateZ(0)" }}>
      {frame && ready ? <I18nProvider><Scenario state={state} frame={frame} /></I18nProvider> : null}
    </div>
  );
}

export const askOtherModelsDialogFixtures = askOtherModelsDialogStates.map((state) =>
  [state.id, () => <AskOtherModelsDialogFixture state={state} />] as const);
