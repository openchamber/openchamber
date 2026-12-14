import { useCallback, useLayoutEffect, useState } from "react";

import { SourceBoardReply, SourceBoardTrackerReply } from "@/components/sourceBoard/SourceBoardReply";
import { TooltipProvider } from "@/components/ui/tooltip";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import type { RuntimeAPIs } from "@/lib/api/types";
import { I18nProvider } from "@/lib/i18n";
import { useSourceControlProviderRegistry } from "@/lib/source-control/providers/registry";
import { createWebAPIs } from "../../../../web/src/api/index";

import {
  sourceBoardContext,
  sourceBoardDescriptors,
  sourceBoardReplyStates,
  sourceBoardTrackerDescriptor,
  sourceBoardTrackerItem,
  sourceBoardTrackerReplyStates,
} from "../../../src/ui/source-board-reply.states";
import { Tag, Tagger } from "./tag";

const noop = () => {};

const pending = () => new Promise<never>(() => undefined);

const runtimeAPIs = (): RuntimeAPIs => {
  const apis = createWebAPIs();
  return {
    ...apis,
    sourceControl: {
      ...apis.sourceControl,
      changeRequestComment: pending,
      discussionComment: pending,
      issueComment: pending,
      changeRequestStartThread: pending,
      changeRequestReview: pending,
    },
  };
};

const BUTTON_IDS = {
  Vote: "send-votes",
  "Request changes": "request-changes",
  Approve: "approve",
  "Start thread": "start-thread",
  Comment: "comment",
};

export function SourceBoardReplyFixture() {
  const [ready, setReady] = useState(false);
  const [apis] = useState(runtimeAPIs);
  useLayoutEffect(() => {
    useSourceControlProviderRegistry.setState({
      byId: new Map(sourceBoardDescriptors.map((descriptor) => [descriptor.id, descriptor])),
      ordered: sourceBoardDescriptors,
      status: "ready",
      holdsList: true,
    });
    setReady(true);
  }, []);
  const apply = useCallback((root: HTMLElement) => {
    for (const state of sourceBoardReplyStates) {
      const section = root.querySelector(`[data-testid="${state.id}"]`);
      if (!section) continue;
      const actions = section.lastElementChild;
      actions?.setAttribute("data-testid", `${state.id}-actions`);
      actions?.querySelectorAll("button").forEach((button) => {
        const key = Object.entries(BUTTON_IDS).find(([text]) => text === button.textContent?.trim())?.[1];
        if (key) button.setAttribute("data-testid", `${state.id}-${key}`);
      });
      section.querySelector("[contenteditable]")?.setAttribute("data-testid", `${state.id}-editor`);
      section.querySelector(":scope > p")?.setAttribute("data-testid", `${state.id}-older-revision`);
    }
  }, []);
  if (!ready) return null;
  return (
    <I18nProvider>
      <RuntimeAPIContext.Provider value={apis}>
        <TooltipProvider>
          <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
            {sourceBoardReplyStates.map((state) => (
              <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
                <Tag id={state.id}>
                  <SourceBoardReply
                    reference={state.reference}
                    context={sourceBoardContext(state.reference.provider)}
                    onRefresh={noop}
                    voteLabels={state.voteLabels}
                    onLatestRevision={state.onLatestRevision}
                  />
                </Tag>
              </div>
            ))}
            {sourceBoardTrackerReplyStates.map((state) => (
              <div key={state.id} data-testid={state.id} style={{ width: state.width }}>
                <SourceBoardTrackerReply
                  item={sourceBoardTrackerItem}
                  descriptor={sourceBoardTrackerDescriptor(state.comments)}
                  onRefresh={noop}
                />
              </div>
            ))}
          </div>
          <Tagger apply={apply} />
        </TooltipProvider>
      </RuntimeAPIContext.Provider>
    </I18nProvider>
  );
}
