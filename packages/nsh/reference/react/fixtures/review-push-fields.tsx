import { Popover } from "@base-ui/react/popover";
import { useLayoutEffect, useState } from "react";

import { TooltipProvider } from "@/components/ui/tooltip";
import { ReviewPushFields } from "@/components/views/git/ReviewPushFields";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { dict } from "@/lib/i18n/messages/fr";

import { REVIEW_PUSH_FIELDS_LOCALE, reviewPushFieldsRows } from "../../../src/ui/review-push-fields.states";
type State = (typeof reviewPushFieldsRows)[number][number];

function tag(root: Element, id: string, suffix: string, selector: string) {
  root.querySelector(selector)?.setAttribute("data-testid", `${id}-${suffix}`);
}

function tagFrame(frame: HTMLDivElement, id: string) {
  const fields = frame.firstElementChild;
  if (!fields) return;
  fields.setAttribute("data-testid", id);
  tag(fields, id, "subject-label", ":scope > div:first-child > :nth-child(1)");
  tag(fields, id, "subject", ":scope > div:first-child > :nth-child(2)");
  tag(fields, id, "subject-hint", ":scope > div:first-child > :nth-child(3)");
  tag(fields, id, "loading", ":scope > div:first-child svg");
  tag(fields, id, "topic-label", ":scope > div:nth-child(2) > label:first-child > div");
  tag(fields, id, "topic", ":scope > div:nth-child(2) > label:first-child > input");
  tag(fields, id, "hashtags-label", ":scope > div:nth-child(2) > label:last-child > div");
  tag(fields, id, "hashtags", ":scope > div:nth-child(2) > label:last-child > input");
  for (const [part, position] of [["wip", "first"], ["private", "last"]] as const) {
    const selector = `:scope > div:nth-child(3) > label:${position}-child`;
    tag(fields, id, part, selector);
    tag(fields, id, `${part}-checkbox`, `${selector} [role="checkbox"]`);
    const mark = fields.querySelector(`${selector} svg`);
    if (mark?.closest("[data-checked]")) mark.setAttribute("data-testid", `${id}-${part}-checkbox-mark`);
    else mark?.removeAttribute("data-testid");
  }
  tag(fields, id, "notice", ":scope > div:last-child");
  tag(fields, id, "add", ":scope > div:last-child button");
}

function ReviewPushFieldsFrame({ state }: { state: State }) {
  const { id, width, direction = "ltr", props, addChangeId } = state;
  const [topic, setTopic] = useState(props.topic);
  const [hashtags, setHashtags] = useState(props.hashtags);
  const [wip, setWip] = useState(props.wip);
  const [privateChange, setPrivateChange] = useState(props.privateChange);
  return (
    <div ref={(frame) => { if (frame) tagFrame(frame, id); }} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
      <ReviewPushFields
        {...props}
        topic={topic}
        onTopicChange={setTopic}
        hashtags={hashtags}
        onHashtagsChange={setHashtags}
        wip={wip}
        onWipChange={setWip}
        privateChange={privateChange}
        onPrivateChange={setPrivateChange}
        onAddChangeId={addChangeId ? () => undefined : undefined}
      />
    </div>
  );
}

export function ReviewPushFieldsFixture() {
  useLayoutEffect(() => {
    useI18nStore.setState({ locale: REVIEW_PUSH_FIELDS_LOCALE, dictionary: dict });
    const observer = new MutationObserver(() => {
      const trigger = document.querySelector('[data-slot="tooltip-trigger"][data-popup-open] > button');
      const popup = document.querySelector('[data-slot="tooltip-content"]');
      const id = trigger?.getAttribute("data-testid");
      if (id && popup) popup.setAttribute("data-testid", `${id}-tooltip`);
    });
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-popup-open"] });
    return () => observer.disconnect();
  }, []);

  return (
    <I18nProvider>
      <TooltipProvider delayDuration={300} skipDelayDuration={150}>
        <Popover.Root open={false}>
          <Popover.Portal keepMounted container={document.getElementById("fixture")}>
            <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
              {reviewPushFieldsRows.map((row) => (
                <div key={row[0].id} style={{ display: "flex", alignItems: "flex-start", gap: 12 }}>
                  {row.map((state) => <ReviewPushFieldsFrame key={state.id} state={state} />)}
                </div>
              ))}
            </div>
          </Popover.Portal>
        </Popover.Root>
      </TooltipProvider>
    </I18nProvider>
  );
}
