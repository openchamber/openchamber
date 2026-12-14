import { useLayoutEffect, useState } from "react";

import { ReferenceCommentsSection } from "@/components/references/ReferenceCommentsSection";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";

import { REFERENCE_COMMENTS_NOW, referenceCommentsSectionStates } from "../../../src/ui/reference-comments-section.states";
import type { ReferenceCommentsSectionState } from "../../../src/ui/reference-comments-section.states";
import { Tagger } from "./tag";

const FILTERS = new Map([["All", "all"], ["Comments", "comments"], ["Unresolved", "unresolved"], ["Resolved", "resolved"]]);

const tagParts = (root: HTMLElement) => {
  for (const { id } of referenceCommentsSectionStates) {
    const section = root.querySelector(`[data-testid="${id}-frame"] > section`);
    if (!section) continue;
    section.setAttribute("data-testid", id);
    section.querySelector('button[aria-label^="Filter activity"]')?.setAttribute("data-testid", `${id}-filter`);
    const attachAll = Array.from(section.querySelectorAll("h4 button")).find((button) => !button.hasAttribute("aria-label"));
    attachAll?.setAttribute("data-testid", `${id}-attach-all`);
    const status = section.lastElementChild;
    if (status?.matches("p") && status.textContent?.startsWith("Couldn")) status.setAttribute("data-testid", `${id}-error`);
    if (status?.matches("span")) status.setAttribute("data-testid", `${id}-pending`);
    if (status?.matches("p") && status.textContent === "No comments yet.") status.setAttribute("data-testid", `${id}-empty`);
    if (status?.matches("p") && status.textContent?.startsWith("No ") && status.textContent !== "No comments yet.") status.setAttribute("data-testid", `${id}-empty-filter`);
    Array.from(section.querySelectorAll(":scope > p")).find((paragraph) => paragraph.textContent?.startsWith("Threads are unavailable"))
      ?.setAttribute("data-testid", `${id}-threads-unavailable`);
  }
};

function MenuTagger() {
  useLayoutEffect(() => {
    const fixture = document.getElementById("fixture");
    if (!fixture) return;
    const tag = () => {
      const opener = fixture.querySelector('button[aria-expanded="true"][data-testid$="-filter"]')?.getAttribute("data-testid")?.replace(/-filter$/, "");
      for (const menu of Array.from(document.querySelectorAll('[role="menu"]'))) {
        if (!opener) continue;
        menu.querySelectorAll('[role="menuitemradio"]').forEach((item) => {
          const value = FILTERS.get(item.querySelector("span")?.textContent ?? "");
          if (value) item.setAttribute("data-testid", `${opener}-filter-${value}`);
        });
        const portal = menu.closest("body > *");
        if (portal && portal !== fixture && !fixture.contains(portal)) fixture.append(portal);
      }
    };
    const observer = new MutationObserver(tag);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-expanded"] });
    tag();
    return () => observer.disconnect();
  }, []);
  return null;
}

function SectionFrame({ state: entry }: { state: ReferenceCommentsSectionState }) {
  const { id, width, direction, state, total, activity, attachments, newestFirst, toggleThreads } = entry;
  const [lost, setLost] = useState(entry.threadsUnavailable === true);
  return (
    <div dir={direction} data-testid={`${id}-frame`} style={{ width }}>
      {toggleThreads ? (
        <button type="button" data-testid={`${id}-toggle-threads`} className="h-6 rounded-[5px] border px-2 text-[12px]" onClick={() => setLost(true)}>Lose the thread read</button>
      ) : null}
      <ReferenceCommentsSection
        state={state}
        total={total}
        activity={activity}
        now={REFERENCE_COMMENTS_NOW}
        newestFirst={newestFirst}
        threadsUnavailable={lost}
        attachments={attachments ? { onAttach: () => undefined, onAttachAll: () => undefined } : undefined}
      />
    </div>
  );
}

export function ReferenceCommentsSectionFixture() {
  return (
    <I18nProvider>
      <TooltipProvider>
        <MenuTagger />
        <Tagger apply={tagParts} />
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {referenceCommentsSectionStates.map((state) => (
            <SectionFrame key={state.id} state={state} />
          ))}
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
