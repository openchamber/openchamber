import { useLayoutEffect, useState } from "react";

import { TrackerReply } from "@/components/references/TrackerReply";
import { forgetTrackerReplyDraft, rememberTrackerReplyDraft, trackerReplyDraftKey } from "@/components/references/trackerReplyDrafts";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import type { TrackerCommentCreateResult } from "@/lib/api/types";
import { I18nProvider } from "@/lib/i18n";
import { useTrackerAuthStore } from "@/stores/useTrackerAuthStore";

import { createWebAPIs } from "../../../../web/src/api";
import { trackerReplyItem, trackerReplyRows } from "../../../src/ui/tracker-reply.states";
import type { TrackerReplyState } from "../../../src/ui/tracker-reply.states";
import { Tagger } from "./tag";

function tag(element: Element | null | undefined, id: string) {
  if (element && element.getAttribute("data-testid") !== id) element.setAttribute("data-testid", id);
}

function tagReply(root: HTMLElement) {
  for (const frame of root.querySelectorAll<HTMLElement>("[data-reply-case]")) {
    const id = frame.dataset.replyCase;
    const section = frame.querySelector("section[aria-label]");
    const field = section?.querySelector("textarea");
    const submit = section?.querySelector("button");
    tag(section, `${id}`);
    tag(field?.closest(".group\\/textarea"), `${id}-textarea`);
    tag(field, `${id}-textarea-field`);
    tag(section?.querySelector('[role="separator"]'), `${id}-textarea-resize`);
    tag(submit, `${id}-submit`);
    tag(section?.querySelector('[data-slot="tooltip-trigger"]'), `${id}-trigger`);
    tag(submit?.querySelector("svg.animate-spin"), `${id}-posting`);
  }
  tag(root.querySelector("[data-sonner-toast]"), "tracker-reply-toast");
}

function TrackerReplyPortals() {
  useLayoutEffect(() => {
    const fixture = document.getElementById("fixture");
    if (!fixture) return;
    const adopt = () => {
      for (const popup of document.querySelectorAll<HTMLElement>('[data-slot="tooltip-content"]')) {
        const trigger = [...fixture.querySelectorAll<HTMLElement>('[data-slot="tooltip-trigger"]')]
          .find((element) => element.getAttribute("aria-describedby") === popup.id || element.matches(":hover, :focus-within"));
        const id = trigger?.closest<HTMLElement>("[data-reply-case]")?.dataset.replyCase;
        if (!id) continue;
        tag(popup, `${id}-tooltip`);
        const portal = popup.parentElement?.parentElement;
        if (portal?.parentElement === document.body) fixture.append(portal);
      }
    };
    const observer = new MutationObserver(adopt);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-describedby"] });
    adopt();
    return () => observer.disconnect();
  }, []);
  return null;
}

export function TrackerReplyFixture() {
  const [apis] = useState(() => {
    useTrackerAuthStore.getState().resetForRuntimeSwitch();
    const responses = new Map<string, TrackerReplyState["response"]>();
    for (const state of trackerReplyRows.flat()) {
      const item = trackerReplyItem(state.id);
      const key = trackerReplyDraftKey(item.provider, "", item.identifier);
      forgetTrackerReplyDraft(key);
      if (state.draft) rememberTrackerReplyDraft(key, state.draft);
      responses.set(item.identifier, state.response);
    }
    const web = createWebAPIs();
    if (!web.trackers) throw new Error("The reference fixture needs the web tracker API");
    const trackers: NonNullable<typeof web.trackers> = {
      ...web.trackers,
      commentCreate: async (_provider, input) => {
        const response = responses.get(input.identifier);
        if (response === "pending") return new Promise<TrackerCommentCreateResult>(() => {});
        if (response === "error") {
          responses.set(input.identifier, "success");
          throw new Error("Tracker unavailable");
        }
        return { connected: true, comment: { id: "c-1" } };
      },
    };
    return { ...web, trackers };
  });

  return (
    <I18nProvider>
      <TooltipProvider delayDuration={300}>
        <RuntimeAPIContext.Provider value={apis}>
          <Tagger apply={tagReply} />
          <TrackerReplyPortals />
          <div className="flex w-max flex-col gap-3 bg-background p-4 text-foreground">
            {trackerReplyRows.map((row) => (
              <div key={row[0].id} className="flex items-start gap-3">
                {row.map(({ id, width, direction }) => (
                  <div key={id} dir={direction} data-testid={`${id}-frame`} data-reply-case={id} style={{ width }}>
                    <TrackerReply item={trackerReplyItem(id)} onRefresh={() => {}} />
                  </div>
                ))}
              </div>
            ))}
          </div>
          <Toaster />
        </RuntimeAPIContext.Provider>
      </TooltipProvider>
    </I18nProvider>
  );
}
