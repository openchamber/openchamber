import { useCallback, useLayoutEffect, useState } from "react";
import { createPortal } from "react-dom";

import { ConnectionNoticeHost } from "@/components/connection/ConnectionNoticeHost";
import { useConnectionNoticeHost } from "@/components/connection/connectionRecovery";
import { I18nProvider, useI18n } from "@/lib/i18n";

import {
  connectionNoticeForDraft,
  connectionNoticeHostStates,
  connectionNoticeRtlText,
} from "../../../src/ui/connection-notice-host.states";
import type { ConnectionNoticeHostState } from "../../../src/ui/connection-notice-host.states";

function NoticeFrame({ state }: { state: ConnectionNoticeHostState }) {
  const { id, width, direction, chatWidth, paddingScale, message, editor } = state;
  const { t } = useI18n();
  const [target, setTarget] = useState<Element | null>(null);
  const [draft, setDraft] = useState("");
  const registered = useConnectionNoticeHost();
  const issue = connectionNoticeForDraft(draft);
  const content = message === "short" ? t("connection.unavailable.keepWriting")
    : message === "long" ? t("connection.unavailable.server.remoteDescription")
    : message === "translated" ? connectionNoticeRtlText
    : issue ? t(`connection.unavailable.${issue}.title`) : null;
  const destination = editor && registered !== target ? null : target;
  const capture = useCallback((node: HTMLDivElement | null) => setTarget(node?.firstElementChild ?? null), []);
  const visible = content !== null;
  useLayoutEffect(() => {
    if (visible) target?.setAttribute("data-testid", id);
    else target?.removeAttribute("data-testid");
  }, [id, target, visible]);

  return (
    <div
      data-testid={`${id}-frame`}
      data-chat-width={chatWidth}
      dir={direction}
      style={{ width }}
      ref={(node) => {
        if (paddingScale !== undefined) node?.style.setProperty("--padding-scale", String(paddingScale));
      }}
    >
      <div style={{ display: "contents" }} ref={capture}>
        <ConnectionNoticeHost />
      </div>
      {destination ? createPortal(
        state.emptyChildren ? [null, false, ""] : content !== null ?
          <div data-testid={`${id}-${issue ?? "message"}`} className="text-start text-[14px] leading-[20px] text-muted-foreground">
            {content}
          </div> : null,
        destination,
      ) : null}
      {editor ? (
        <input
          data-testid={`${id}-editor`}
          aria-label={t("chat.chatInput.placeholder.chatCompact")}
          className="block h-8 w-full rounded-none border-0 bg-background p-0 text-[14px] leading-[20px] text-foreground outline-none"
          value={draft}
          onChange={(event) => setDraft(event.currentTarget.value)}
        />
      ) : null}
    </div>
  );
}

export function ConnectionNoticeHostFixture() {
  return (
    <I18nProvider>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {connectionNoticeHostStates.map((state) => <NoticeFrame key={state.id} state={state} />)}
      </div>
    </I18nProvider>
  );
}
