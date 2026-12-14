import * as React from "react";
import { OpenCode } from "@opencode/client";

import { ChatColumnSessionContext } from "@/components/chat/chatColumnSession";
import { MobileCommentComposerContext } from "@/components/chat/composer/comment/MobileCommentComposerContext";
import { createMobileCommentDraftController } from "@/components/chat/composer/comment/mobileCommentDraft";
import { dispatchFrameSelection } from "@/components/chat/message/frameSelection";
import { TextSelectionMenu } from "@/components/chat/message/TextSelectionMenu";
import { TooltipProvider } from "@/components/ui/tooltip";
import { useGuestsStore } from "@/lib/guests/store";
import { I18nProvider, useI18n, useI18nStore } from "@/lib/i18n";
import { getRuntimeKey } from "@/lib/runtime-switch";
import { startReading } from "@/lib/voice/activeReading";
import { useUIStore } from "@/stores/useUIStore";
import { SyncProvider } from "@/sync/sync-context";

import {
  TEXT_SELECTION_DIRECTORY,
  TEXT_SELECTION_FRAME_HEIGHT,
  TEXT_SELECTION_MESSAGE_ID,
  TEXT_SELECTION_TEXT,
  textSelectionGuest,
  textSelectionStateOf,
} from "../../../src/ui/text-selection-menu.states";
import { PortalsInFixture } from "./portals";

const state = textSelectionStateOf(new URLSearchParams(window.location.search).get("state"));
const sdk = OpenCode.make({ baseUrl: "http://selection.test", fetch: () => new Promise<Response>(() => {}) });

if (state.vscode) Object.assign(window, { __VSCODE_CONFIG__: {} });
useUIStore.setState({ isMobile: state.mobile });
useGuestsStore.setState({ guests: state.actions ? [textSelectionGuest] : [] });
if (state.reading) startReading(TEXT_SELECTION_MESSAGE_ID, () => {});

function useTagMenu() {
  const { t } = useI18n();
  React.useLayoutEffect(() => {
    const id = state.id;
    const names = new Map<string, string>([
      [t("chat.textSelection.actions.comment"), "comment"],
      [t("chat.textSelection.actions.askOpenChamber"), "ask"],
      [t("chat.textSelection.actions.addToNotes"), "notes"],
      [t("chat.textSelection.title.approveSelection"), "approve"],
      [t("chat.messageBody.tts.readAloud"), "read"],
      [t("chat.messageBody.tts.stopSpeaking"), "read"],
      [t("chat.textSelection.actions.read"), "read"],
      [t("chat.textSelection.actions.stopReading"), "read"],
    ]);
    for (const entry of textSelectionGuest.actions ?? []) names.set(entry.label, `action-${textSelectionGuest.id}:${entry.id}`);
    const nameOf = (button: Element) => names.get(button.getAttribute("aria-label") ?? "") ?? names.get(button.textContent?.trim() ?? "");
    const tag = (element: Element | null | undefined, testID: string) => {
      if (element && element.getAttribute("data-testid") !== testID) element.setAttribute("data-testid", testID);
    };
    const apply = () => {
      const pill = document.querySelector(".oc-glass-popover.rounded-full.p-1");
      const mobile = document.querySelector(".oc-glass-popover.rounded-2xl.fixed");
      const input = document.querySelector('[contenteditable="true"]');
      const root = pill?.parentElement ?? mobile ?? input?.closest(".app-region-no-drag");
      tag(root, id);
      tag(pill, `${id}-pill`);
      const scope = pill ?? mobile;
      for (const button of scope?.querySelectorAll("button") ?? []) {
        const name = nameOf(button);
        if (name) tag(button, `${id}-${name}`);
      }
      for (const divider of pill?.querySelectorAll(":scope > div.w-px") ?? []) {
        const next = divider.nextElementSibling;
        const button = next?.tagName === "BUTTON" ? next : next?.querySelector("button");
        const name = button ? nameOf(button) : undefined;
        if (name) tag(divider, `${id}-divider-${name.startsWith("action-") ? "actions" : name}`);
      }
      for (const loader of scope?.querySelectorAll(".animate-spin") ?? []) tag(loader, `${id}-notes-loading`);
      if (input) tag(root?.firstElementChild, `${id}-input`);
      const rects = document.querySelectorAll(".oc-chat-comment-rect");
      tag(rects[0]?.parentElement, `${id}-highlight`);
      rects.forEach((rect, index) => tag(rect, `${id}-highlight-${index}`));
      tag(document.querySelector('[data-slot="tooltip-content"]'), `${id}-comment-tooltip`);
    };
    const observer = new MutationObserver(() => {
      observer.disconnect();
      apply();
      observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] });
    });
    apply();
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] });
    return () => observer.disconnect();
  }, [t]);
}

function Menu() {
  const host = React.useRef<HTMLDivElement>(null);
  const frame = React.useRef<HTMLIFrameElement>(null);
  const [controller] = React.useState(() => {
    const composer = createMobileCommentDraftController();
    composer.setScope({ runtimeKey: getRuntimeKey(), directory: TEXT_SELECTION_DIRECTORY, sessionKey: state.sessionId ?? "ses_selection_1" });
    return composer;
  });
  const column = React.useMemo(() => ({ sessionId: state.sessionId, directory: TEXT_SELECTION_DIRECTORY }), []);
  useTagMenu();

  React.useEffect(() => {
    const target = frame.current;
    if (target) dispatchFrameSelection(target, { text: TEXT_SELECTION_TEXT, rect: state.rect, clear: () => {} });
  }, []);

  return (
    <MobileCommentComposerContext.Provider value={controller}>
      <ChatColumnSessionContext.Provider value={column}>
        <div
          ref={host}
          dir={state.direction}
          data-testid={`${state.id}-container`}
          style={{ position: "relative", width: state.width, height: TEXT_SELECTION_FRAME_HEIGHT }}
        >
          <iframe
            ref={frame}
            title="selection"
            style={{ position: "absolute", inset: 0, width: "100%", height: "100%", border: 0, pointerEvents: "none", visibility: "hidden" }}
          />
          <TextSelectionMenu
            containerRef={host}
            readingKey={TEXT_SELECTION_MESSAGE_ID}
            canReadAloud={state.canReadAloud}
            frameSelections
          />
        </div>
      </ChatColumnSessionContext.Provider>
    </MobileCommentComposerContext.Provider>
  );
}

export function TextSelectionMenuFixture() {
  const locale = useI18nStore((current) => current.locale);
  const wanted = state.locale ?? locale;
  React.useLayoutEffect(() => {
    document.documentElement.dir = state.direction;
    if (state.locale) void useI18nStore.getState().setLocale(state.locale);
  }, []);
  return (
    <SyncProvider sdk={sdk} directory={TEXT_SELECTION_DIRECTORY}>
      <I18nProvider>
        <TooltipProvider>
          <PortalsInFixture />
          {locale === wanted ? <Menu /> : null}
        </TooltipProvider>
      </I18nProvider>
    </SyncProvider>
  );
}
