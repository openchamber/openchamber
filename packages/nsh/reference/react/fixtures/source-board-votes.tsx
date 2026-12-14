import * as React from "react";

import { SourceBoardVotes } from "@/components/sourceBoard/SourceBoardVotes";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider, useI18nStore } from "@/lib/i18n";

import { sourceBoardVotesStates, VOTES_LOCALE } from "../../../src/ui/source-board-votes.states";

function Frame({ id, width, direction, props }: (typeof sourceBoardVotesStates)[number]) {
  const [votes, setVotes] = React.useState(props.votes);
  const ref = React.useRef<HTMLDivElement>(null);

  React.useLayoutEffect(() => {
    const frame = ref.current;
    const group = frame?.querySelector('[role="group"]');
    if (!frame || !group) return;
    group.setAttribute("data-testid", id);
    const labels = props.labels.filter((label) => label.permitted.length > 0);
    for (const [index, row] of Array.from(group.children).entries()) {
      const rowId = `${id}-row-${index}`;
      row.setAttribute("data-testid", rowId);
      row.children[0]?.setAttribute("data-testid", `${rowId}-name`);
      row.children[2]?.setAttribute("data-testid", `${rowId}-history`);
      const values = [...labels[index].permitted].sort((a, b) => a - b);
      for (const [position, button] of Array.from(row.querySelectorAll("button")).entries()) {
        const buttonId = `${rowId}-vote-${values[position]}`;
        button.setAttribute("data-testid", buttonId);
        button.parentElement?.setAttribute("data-testid", `${buttonId}-trigger`);
      }
    }
  }, [id, props.labels]);

  return (
    <div ref={ref} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
      <SourceBoardVotes {...props} votes={votes} onChange={setVotes} />
    </div>
  );
}

function TagVoteTooltip() {
  React.useLayoutEffect(() => {
    const tag = () => {
      const triggers = document.querySelectorAll("#fixture [data-slot=tooltip-trigger][data-popup-open]");
      const popups = document.querySelectorAll("[data-slot=tooltip-content][data-open]");
      for (const popup of document.querySelectorAll("[data-slot=tooltip-content][data-closed][data-testid]")) {
        popup.removeAttribute("data-testid");
      }
      if (triggers.length !== 1 || popups.length !== 1) return;
      const triggerId = triggers[0].getAttribute("data-testid");
      if (triggerId) popups[0].setAttribute("data-testid", `${triggerId.slice(0, -"-trigger".length)}-tooltip`);
    };
    const observer = new MutationObserver(tag);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-popup-open", "data-open"] });
    tag();
    return () => observer.disconnect();
  }, []);
  return null;
}

export function SourceBoardVotesFixture() {
  const locale = useI18nStore((state) => state.locale);
  React.useEffect(() => {
    void useI18nStore.getState().setLocale(VOTES_LOCALE);
  }, []);
  if (locale !== VOTES_LOCALE) return null;

  return (
    <I18nProvider>
      <TooltipProvider delayDuration={300} skipDelayDuration={150}>
        <TagVoteTooltip />
        <div dir="ltr" style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: "48px 32px" }}>
          {sourceBoardVotesStates.map((state) => <Frame key={state.id} {...state} />)}
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
