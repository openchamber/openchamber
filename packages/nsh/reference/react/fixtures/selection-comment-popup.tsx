import * as React from "react";

import { SelectionCommentPopup } from "@/components/comments/SelectionCommentPopup";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { dict as arabic } from "@/lib/i18n/messages/ar";

import { mobilePopupState, selectionCommentPopupFixtureStates } from "../../../src/ui/selection-comment-popup.states";
import type { SelectionCommentPopupState } from "../../../src/ui/selection-comment-popup.states";
import { PortalsInFixture } from "./portals";

function Popup({ state }: { state: SelectionCommentPopupState }) {
  const { id, anchor, direction = "ltr", commentText, highlight } = state;
  const [commentMode, setCommentMode] = React.useState(state.commentMode === true);
  const menuRef = React.useCallback((menu: HTMLDivElement | null) => {
    if (!menu) return;
    menu.dataset.testid = id;
    menu.dir = direction;
    const button = menu.querySelector(":scope > div > button");
    button?.setAttribute("data-testid", `${id}-button`);
    button?.parentElement?.setAttribute("data-testid", `${id}-pill`);
    button?.querySelector("svg")?.setAttribute("data-testid", `${id}-icon`);
  }, [direction, id]);

  return (
    <SelectionCommentPopup
      anchor={anchor}
      commentMode={commentMode}
      menuRef={menuRef}
      onComment={() => setCommentMode(true)}
      commentInput={
        <div data-testid={`${id}-input`} className="whitespace-pre-wrap rounded-xl border border-border bg-background p-3 text-[14px] leading-[20px] text-foreground">
          {commentText}
        </div>
      }
      highlightOverlay={highlight ? (
        <div className="pointer-events-none fixed inset-0">
          <div data-testid={`${id}-highlight`} className="absolute bg-primary/20" style={highlight} />
        </div>
      ) : null}
    />
  );
}

export function SelectionCommentPopupFixture() {
  const params = new URLSearchParams(window.location.search);
  const selected = params.get("state") ?? (params.get("surface") === "mobile" ? mobilePopupState.id : params.get("unit"));
  const states = selectionCommentPopupFixtureStates(selected);
  const mobile = states.some(({ isMobile }) => isMobile);
  window.__OPENCHAMBER_SURFACE__ = mobile ? "mobile" : "desktop";
  React.useLayoutEffect(() => {
    if (mobile) useI18nStore.setState({ locale: "ar", dictionary: arabic });
  }, [mobile]);

  return (
    <I18nProvider>
      <PortalsInFixture />
      <div style={{ width: "100vw", height: "100vh" }}>
        {states.map((state) => <Popup key={state.id} state={state} />)}
      </div>
    </I18nProvider>
  );
}
