import { useLayoutEffect, useRef } from "react";

import { InlineCommentCard } from "@/components/comments/InlineCommentCard";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";

import { inlineCommentCardColumns } from "../../../src/ui/inline-comment-card.states";
import type { InlineCommentCardState } from "../../../src/ui/inline-comment-card.states";
import { PortalsInFixture } from "./portals";

function CardCase({ state: { id, width, direction, props } }: { state: InlineCommentCardState }) {
  const frame = useRef<HTMLDivElement>(null);
  const { defaultExpanded, editorContentWidth, ...cardProps } = props;
  const editorWidth = editorContentWidth === undefined ? {} : { "--oc-editor-width": `${editorContentWidth}px` };
  useLayoutEffect(() => {
    const card = frame.current?.querySelector("[data-comment-card]");
    if (!card) return;

    card.setAttribute("data-testid", id);
    const header = card.firstElementChild;
    const [file, separator, range] = Array.from(header?.querySelectorAll(":scope > span") ?? []);
    const [edit, remove] = Array.from(header?.querySelectorAll("button") ?? []);
    file?.setAttribute("data-testid", `${id}-file`);
    separator?.setAttribute("data-testid", `${id}-separator`);
    range?.setAttribute("data-testid", `${id}-range`);
    edit?.setAttribute("data-testid", `${id}-edit`);
    remove?.setAttribute("data-testid", `${id}-delete`);
    if (card.children.length === 3) card.children[1].querySelector("span")?.setAttribute("data-testid", `${id}-warning`);
    const disclosure = card.lastElementChild?.firstElementChild;
    if (cardProps.draft.text) disclosure?.firstElementChild?.setAttribute("data-testid", `${id}-body`);
    const toggle = disclosure?.querySelector("button");
    toggle?.setAttribute("data-testid", `${id}-toggle`);
    if (defaultExpanded && toggle?.getAttribute("aria-expanded") === "false") toggle.click();
  }, [id, cardProps.draft.text, defaultExpanded]);

  return (
    <div ref={frame} dir={direction ?? "ltr"} data-testid={`${id}-frame`} style={{ width, ...editorWidth }}>
      <InlineCommentCard {...cardProps} onEdit={() => undefined} onDelete={() => undefined} />
    </div>
  );
}

function TooltipTags() {
  useLayoutEffect(() => {
    const tag = () => {
      const triggers = [...document.querySelectorAll<HTMLButtonElement>('[data-slot="tooltip-trigger"][data-testid][data-popup-open]')];
      for (const tooltip of document.querySelectorAll<HTMLElement>('[data-slot="tooltip-content"]')) {
        const trigger = tooltip.hasAttribute("data-open")
          ? triggers.find((button) => button.getAttribute("aria-label") === tooltip.textContent)
          : undefined;
        if (trigger) tooltip.dataset.testid = `${trigger.dataset.testid}-tooltip`;
        else delete tooltip.dataset.testid;
      }
    };
    const observer = new MutationObserver(tag);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-open", "data-popup-open"] });
    return () => observer.disconnect();
  }, []);
  return null;
}

export function InlineCommentCardFixture() {
  return (
    <I18nProvider>
      <TooltipProvider delayDuration={300} skipDelayDuration={150}>
        <TooltipTags />
        <PortalsInFixture />
        <div style={{ display: "flex", alignItems: "flex-start", gap: 32, padding: "48px 16px 16px" }}>
          {inlineCommentCardColumns.map((column) => (
            <div key={column[0].id} style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12 }}>
              {column.map((state) => <CardCase key={state.id} state={state} />)}
            </div>
          ))}
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
