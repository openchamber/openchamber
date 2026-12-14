import { useLayoutEffect, useState } from "react";
import { Popover } from "@base-ui/react/popover";

import { BrowserAddressSuggestions } from "@/components/browser/BrowserAddressSuggestions";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";

import { addressAnchorHeight, addressFrameHeight, browserAddressSuggestionsStates } from "../../../src/ui/browser-address-suggestions.states";
import type { BrowserAddressSuggestionsState } from "../../../src/ui/browser-address-suggestions.states";
import { Tagger } from "./tag";

function tagSuggestions(root: HTMLElement) {
  for (const { id } of browserAddressSuggestionsStates) {
    const listbox = root.querySelector(`[data-testid="${id}-frame"] [role="listbox"]`);
    listbox?.setAttribute("data-testid", id);
    listbox?.querySelectorAll('[role="option"]').forEach((row, index) => {
      const rowId = `${id}-row-${index}`;
      row.setAttribute("data-testid", rowId);
      row.querySelector("button")?.setAttribute("data-testid", `${rowId}-forget`);
      row.querySelectorAll(".typography-micro").forEach((line, lineIndex) => {
        if (line.textContent) line.setAttribute("data-testid", `${rowId}-${lineIndex === 0 ? "title" : "url"}`);
      });
    });
  }
}

function TagSuggestionTooltips() {
  useLayoutEffect(() => {
    const fixture = document.getElementById("fixture");
    if (!fixture) return;
    const tagTooltips = () => {
      const trigger = fixture.querySelector('button[data-testid$="-forget"][data-popup-open]');
      const content = fixture.querySelector('[data-slot="tooltip-content"][data-open]');
      if (trigger && content) content.setAttribute("data-testid", `${trigger.getAttribute("data-testid")}-tooltip`);
    };
    const observer = new MutationObserver(tagTooltips);
    observer.observe(fixture, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-popup-open", "data-open"] });
    tagTooltips();
    return () => observer.disconnect();
  }, []);
  return null;
}

function AddressFrame({ state }: { state: BrowserAddressSuggestionsState }) {
  const { id, width, direction, props } = state;
  const [entries, setEntries] = useState(props.entries);
  const [activeIndex, setActiveIndex] = useState(props.activeIndex);
  return (
    <div data-testid={`${id}-frame`} dir={direction} style={{ width, height: addressFrameHeight(state) }}>
      <div style={{ position: "relative", height: addressAnchorHeight }}>
        <BrowserAddressSuggestions
          entries={entries}
          activeIndex={activeIndex}
          onSelect={() => {
            setEntries([]);
            setActiveIndex(-1);
          }}
          onForget={(url) => setEntries((current) => current.filter((entry) => entry.url !== url))}
          onHighlight={setActiveIndex}
        />
      </div>
    </div>
  );
}

export function BrowserAddressSuggestionsFixture() {
  return (
    <I18nProvider>
      <TooltipProvider delayDuration={300} skipDelayDuration={150}>
        <Tagger apply={tagSuggestions} />
        <TagSuggestionTooltips />
        <Popover.Root>
          <Popover.Portal keepMounted container={document.getElementById("fixture")}>
            <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: "16px 96px 16px 16px" }}>
              {browserAddressSuggestionsStates.map((state) => <AddressFrame key={state.id} state={state} />)}
            </div>
          </Popover.Portal>
        </Popover.Root>
      </TooltipProvider>
    </I18nProvider>
  );
}
