import { useLayoutEffect } from "react";

import { ChatSurfaceProvider } from "@/components/chat/ChatSurfaceContext";
import { SessionNoticeBlock, SessionReportBlock } from "@/components/chat/message/SessionNoticeBlock";
import { Button } from "@/components/ui/button";
import { I18nProvider, useI18n, useI18nStore } from "@/lib/i18n";

import { noticeStates, reportStates } from "../../../src/ui/session-notice-block.states";
import { Tag, Tagger } from "./tag";

const tag = (root: HTMLElement) => {
  for (const { id } of [...noticeStates, ...reportStates]) {
    const row = root.querySelector(`[data-testid="${id}"]`);
    if (!row) continue;
    const toggle = row.querySelector('[role="button"][aria-expanded]');
    toggle?.setAttribute("data-testid", `${id}-toggle`);
    if (!toggle) row.querySelector("svg")?.setAttribute("data-testid", `${id}-icon`);
    const body = toggle?.getAttribute("aria-controls");
    if (body) document.getElementById(body)?.setAttribute("data-testid", `${id}-body`);
    row.querySelector("button")?.setAttribute("data-testid", `${id}-open`);
  }
};

function FixtureContent() {
  const { label } = useI18n();
  useLayoutEffect(() => {
    const open = window.open;
    window.open = () => null;
    return () => { window.open = open; };
  }, []);

  return (
    <div className="flex flex-col items-start gap-2 bg-background p-4 text-foreground">
      <Tagger apply={tag} />
      <Button data-testid="notice-uk" onClick={() => void useI18nStore.getState().setLocale("uk")}>{label("uk")}</Button>
      <div className="flex items-start gap-3">
        <div className="flex flex-col gap-1">
          {noticeStates.map(({ id, width, direction, notice }) => (
            <div key={id} data-testid={`${id}-frame`} dir={direction} style={{ width }}>
              <Tag id={id}><SessionNoticeBlock notice={notice} blockId={id} /></Tag>
            </div>
          ))}
        </div>
        <div className="flex flex-col gap-1" style={{ width: 380 }}>
          {reportStates.map(({ id, report }) => (
            <div key={id} data-testid={`${id}-frame`}>
              <Tag id={id}><SessionReportBlock report={report} blockId={id} /></Tag>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function SessionReportBlockFixture() {
  return <I18nProvider><ChatSurfaceProvider mode="mini-chat"><FixtureContent /></ChatSurfaceProvider></I18nProvider>;
}
