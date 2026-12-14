import * as React from "react";

import { ChatColumnActionsContext } from "@/components/chat/chatColumnSession";
import { MobileCommentComposerContext } from "@/components/chat/composer/comment/MobileCommentComposerContext";
import { createMobileCommentDraftController } from "@/components/chat/composer/comment/mobileCommentDraft";
import { SelectionApprovalButton } from "@/components/chat/message/SelectionApprovalButton";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { getRuntimeKey } from "@/lib/runtime-switch";
import { useInlineCommentDraftStore } from "@/stores/useInlineCommentDraftStore";
import { useUIStore } from "@/stores/useUIStore";

import {
  APPROVAL_DIRECTORY,
  APPROVAL_LOCALE,
  APPROVAL_PADDING,
  selectionApprovalButtonStates,
  type SelectionApprovalButtonState,
} from "../../../src/ui/selection-approval-button.states";
import { PortalsInFixture } from "./portals";
import { Tag } from "./tag";

function ApprovalExample({ state, markTooltip }: { state: SelectionApprovalButtonState; markTooltip: (id: string) => void }) {
  const { id, width, direction, mobile, sessionKey, selection, approvalText, failure } = state;
  const [done, setDone] = React.useState(false);
  const currentSelection = React.useRef(selection);
  const frame = React.useRef<HTMLDivElement>(null);
  const [controller] = React.useState(() => {
    const composer = createMobileCommentDraftController();
    if (failure !== "missing-scope") {
      composer.setScope({
        directory: APPROVAL_DIRECTORY,
        sessionKey,
        runtimeKey: failure === "stale-scope" ? "another-runtime" : getRuntimeKey(),
      });
    }
    return composer;
  });
  const column = React.useMemo(() => ({
    pinned: true,
    openSession: () => {},
    openTimelineDialog: () => {},
    focusInput: () => frame.current?.focus(),
  }), []);

  return (
    <div
      ref={frame}
      dir={direction}
      data-testid={`${id}-frame`}
      tabIndex={-1}
      style={{ width, display: "flex", alignItems: "center" }}
      onPointerEnter={mobile ? undefined : () => markTooltip(id)}
      onFocus={mobile ? undefined : () => markTooltip(id)}
    >
      <ChatColumnActionsContext.Provider value={column}>
        <MobileCommentComposerContext.Provider value={controller}>
          {done ? null : (
            <Tag id={id}>
              <SelectionApprovalButton
                mobile={mobile}
                getSelection={() => {
                  useUIStore.setState({ selectionApprovalText: approvalText });
                  return currentSelection.current;
                }}
                onSuccess={() => {
                  currentSelection.current = null;
                  setDone(true);
                }}
              />
            </Tag>
          )}
        </MobileCommentComposerContext.Provider>
      </ChatColumnActionsContext.Provider>
    </div>
  );
}

function TagApprovalTooltip({ owner }: { owner: React.RefObject<string> }) {
  React.useLayoutEffect(() => {
    const observer = new MutationObserver(() => {
      const popup = document.querySelector('[data-slot="tooltip-content"]:not([data-testid])');
      if (popup && owner.current) popup.setAttribute("data-testid", `${owner.current}-tooltip`);
    });
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [owner]);
  return null;
}

export function SelectionApprovalButtonFixture() {
  const locale = useI18nStore((state) => state.locale);
  const tooltipOwner = React.useRef("");

  React.useLayoutEffect(() => {
    void useI18nStore.getState().setLocale(APPROVAL_LOCALE);
    const original = useInlineCommentDraftStore.getState().addDraft;
    const fullState = selectionApprovalButtonStates.find((state) => state.failure === "full");
    let failed = false;
    useInlineCommentDraftStore.setState({
      addDraft: (target, draft, options) => {
        if (!failed && target.sessionKey === fullState?.sessionKey) {
          failed = true;
          return null;
        }
        return original(target, draft, options);
      },
    });
    return () => useInlineCommentDraftStore.setState({ addDraft: original });
  }, []);

  return (
    <I18nProvider>
      <TagApprovalTooltip owner={tooltipOwner} />
      <PortalsInFixture />
      {locale === APPROVAL_LOCALE && (
        <div style={{
          display: "flex",
          flexDirection: "column",
          alignItems: "flex-start",
          gap: 12,
          padding: `${APPROVAL_PADDING.vertical}px ${APPROVAL_PADDING.horizontal}px`,
        }}>
          {selectionApprovalButtonStates.map((state) => (
            <ApprovalExample key={state.id} state={state} markTooltip={(id) => { tooltipOwner.current = id; }} />
          ))}
        </div>
      )}
    </I18nProvider>
  );
}
