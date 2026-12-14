import { useState } from "react";

import { ReviewScopeAccordion } from "@/components/views/git/ReviewScopeAccordion";
import { useI18n, useI18nStore } from "@/lib/i18n";

import { reviewScopeAccordionExpanded, reviewScopes } from "../../../src/ui/review-scope-accordion.states";
import { LogoProviders } from "./openchamber-logo";
import { Tagger } from "./tag";

function Scope({ scope, pin, listKey }: { scope: (typeof reviewScopes)[number]; pin: boolean; listKey: string }) {
  const { id, files, width, height, dir, findRevealKey } = scope;
  const [expanded, setExpanded] = useState(() => new Set(reviewScopeAccordionExpanded));
  const toggle = (path: string, open: boolean) => setExpanded((previous) => {
    const next = new Set(previous);
    if (open) next.add(path);
    else next.delete(path);
    return next;
  });
  return (
    <div data-testid={`${id}-frame`} dir={dir} style={{ display: "flex", flexDirection: "column", width, height }}>
      <ReviewScopeAccordion listKey={listKey} files={files} expandedFiles={expanded}
        findRevealKey={pin ? findRevealKey : null} registerSectionRef={() => undefined}
        onToggle={toggle} onLiveChange={() => undefined}
        renderEntry={(entry, handles) => (
          <div data-testid={`${id}-${entry.path}`}>
            <div data-testid={`${id}-${entry.path}-header`} role="button" tabIndex={0} aria-label={entry.path}
              aria-expanded={expanded.has(entry.path)} ref={handles.headerRef}
              onClick={() => toggle(entry.path, !expanded.has(entry.path))}
              onKeyDown={(event) => {
                if (event.target !== event.currentTarget || (event.key !== "Enter" && event.key !== " ")) return;
                event.preventDefault();
                toggle(entry.path, !expanded.has(entry.path));
              }}
              className="flex h-9 items-center border-b border-border px-3">
              <span className="truncate text-[13.5px] leading-[20px]">{entry.path}</span>
            </div>
            {expanded.has(entry.path) ? <div data-testid={`${id}-${entry.path}-expanded`} className="h-40 px-3 py-2">Review changes</div> : null}
          </div>
        )} />
    </div>
  );
}

function Samples() {
  const { label } = useI18n();
  const [pin, setPin] = useState(true);
  const [alternate, setAlternate] = useState(false);
  return (
    <div className="flex flex-col items-start gap-3 bg-background p-4 text-foreground antialiased">
      <Tagger apply={(root) => {
        for (const { id } of reviewScopes) {
          const frame = root.querySelector(`[data-testid="${id}-frame"]`);
          frame?.querySelector("[data-diff-virtual-root]")?.setAttribute("data-testid", id);
          [...frame?.querySelectorAll("[data-stacked-diff-path]") ?? []].forEach((row, index) => {
            row.querySelector(":scope > button")?.setAttribute("data-testid", `${id}-row-${index}-placeholder`);
          });
        }
      }} />
      <div className="flex gap-2">
        <button type="button" data-testid="review-pin" onClick={() => setPin(!pin)}>Toggle find result</button>
        <button type="button" data-testid="review-list-key" onClick={() => setAlternate(!alternate)}>Switch review scope</button>
        <button type="button" data-testid="review-language" onClick={() => void useI18nStore.getState().setLocale("ar")}>{label("ar")}</button>
      </div>
      {reviewScopes.map((scope) => <Scope key={scope.id} scope={scope} pin={pin} listKey={alternate ? "alternate" : "working"} />)}
    </div>
  );
}

export function ReviewScopeAccordionFixture() {
  return <LogoProviders><Samples /></LogoProviders>;
}
