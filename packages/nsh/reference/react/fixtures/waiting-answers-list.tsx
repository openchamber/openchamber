import { useState } from "react";

import { WaitingAnswersSection } from "@/components/chat/sharePages/WaitingAnswersList";
import { useWaitingAnswersStore } from "@/components/chat/sharePages/waitingAnswersStore";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";

import { WAITING_PAGES, WAITING_SESSION_ID, WAITING_SESSION_TITLE, waitingAnswersFrames } from "../../../src/ui/waiting-answers-list.states";
import { Tagger } from "./tag";

function tag(root: HTMLElement) {
  for (const frame of waitingAnswersFrames) {
    const section = root.querySelector(`[data-testid="${frame.id}-frame"] section`);
    if (!section) continue;
    section.setAttribute("data-testid", frame.id);
    section.querySelectorAll(":scope > ul > li").forEach((item, index) => {
      const page = WAITING_PAGES[index];
      if (!page) return;
      const id = `${frame.id}-page-${page.callId}`;
      item.setAttribute("data-testid", id);
      item.querySelector(":scope > div button")?.setAttribute("data-testid", `${id}-open`);
      item.querySelector(":scope > p")?.setAttribute("data-testid", `${id}-meta`);
    });
  }
}

export function WaitingAnswersListFixture() {
  useState(() => {
    useWaitingAnswersStore.setState({ pages: WAITING_PAGES, error: null, turnedOff: false });
    useGlobalSessionsStore.setState({
      entityById: new Map(useGlobalSessionsStore.getState().entityById).set(WAITING_SESSION_ID, {
        id: WAITING_SESSION_ID,
        projectID: "project",
        directory: "/repo",
        title: WAITING_SESSION_TITLE,
        cost: 0,
        tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
        time: { created: 1, updated: 1 },
      }),
    });
    return true;
  });
  return (
    <I18nProvider>
      <TooltipProvider>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {waitingAnswersFrames.map((frame) => (
            <div key={frame.id} dir={frame.direction} data-testid={`${frame.id}-frame`} style={{ width: frame.width }}>
              <WaitingAnswersSection onOpenSession={() => undefined} />
            </div>
          ))}
        </div>
        <Tagger apply={tag} />
      </TooltipProvider>
    </I18nProvider>
  );
}
