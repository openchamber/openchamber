import { useLayoutEffect, useState } from "react";
import { Popover } from "@base-ui/react/popover";

import { KnowledgeBackButton, KnowledgeEntryView } from "@/components/session/project-context/KnowledgeEntryView";
import { I18nProvider, useI18n } from "@/lib/i18n";
import { projectKnowledgeI18n } from "@/lib/i18n/messages/project-knowledge.i18n";

import { knowledgeEntryKeys as keys, knowledgeEntryStatesFor } from "../../../src/ui/knowledge-entry-view.states";
import type { KnowledgeEntryState } from "../../../src/ui/knowledge-entry-view.states";
import { Tag } from "./tag";

function useTooltipIds() {
  useLayoutEffect(() => {
    const fixture = document.getElementById("fixture");
    if (!fixture) return;
    const tag = () => {
      const trigger = fixture.querySelector<HTMLElement>('[data-slot="tooltip-trigger"][data-popup-open][data-testid]');
      const popup = fixture.querySelector('[data-slot="tooltip-content"][data-open]');
      if (trigger && popup) {
        popup.setAttribute("data-testid", `${trigger.dataset.testid}-tooltip`);
      }
    };
    const observer = new MutationObserver(tag);
    observer.observe(fixture, { attributes: true, attributeFilter: ["data-popup-open", "data-open"], childList: true, subtree: true });
    tag();
    return () => observer.disconnect();
  }, []);
}

function EntryFrame(state: KnowledgeEntryState) {
  const id = (part: string) => `${state.id}-${part}`;
  const { t } = useI18n();
  const text = (key: (typeof keys)[keyof typeof keys]) => state.direction === "rtl" ? projectKnowledgeI18n.ar[key] : t(key);
  const [closed, setClosed] = useState(false);
  const [actionCount, setActionCount] = useState(0);
  const close = () => setClosed(true);
  const tagBack = (frame: HTMLDivElement | null) => {
    frame?.querySelector('button[data-slot="tooltip-trigger"]')?.setAttribute("data-testid", state.standalone ? state.id : id("back"));
  };

  return (
    <div ref={tagBack} dir={state.direction} data-testid={id("frame")} style={{ width: state.width, height: state.height, flexShrink: 0 }}>
      {closed ? (
        <div data-testid={id("returned")}>{text(keys.returned)}</div>
      ) : state.standalone ? (
        <div className="flex">
          <KnowledgeBackButton label={text(keys.memoryBack)} onClick={close} />
        </div>
      ) : (
        <Tag id={state.id}>
          <KnowledgeEntryView
            backLabel={text(keys.notesBack)}
            showBack={state.showBack}
            onClose={close}
            meta={state.empty ? null : <div data-testid={id("meta")} className="truncate text-start">{text(state.long ? keys.longMeta : keys.meta)}</div>}
            actions={state.action ? (
              <button
                type="button"
                data-testid={id("action")}
                data-activation-count={actionCount}
                aria-label={text(keys.action)}
                disabled={state.action === "disabled"}
                onClick={() => setActionCount((count) => count + 1)}
                className="inline-flex h-6 shrink-0 items-center justify-center whitespace-nowrap rounded-[7px] px-2 hover:bg-interactive-hover disabled:opacity-40"
              >
                {text(keys.action)}
              </button>
            ) : null}
          >
            {state.editor ? (
              <input
                data-testid={id("editor")}
                className="h-7 w-full rounded-[7px] bg-muted px-2 text-[14px] leading-5 text-foreground"
                aria-label={text(keys.editor)}
              />
            ) : state.empty ? null : (
              <div data-testid={id("body")} className="text-start">{text(state.long ? keys.longBody : keys.body)}</div>
            )}
          </KnowledgeEntryView>
        </Tag>
      )}
    </div>
  );
}

function KnowledgeEntryFrames() {
  useTooltipIds();
  const states = knowledgeEntryStatesFor(new URLSearchParams(location.search).get("state"));
  return (
    <Popover.Root>
      <Popover.Portal keepMounted container={document.getElementById("fixture")}>
        <div className="inline-flex flex-col items-start gap-3 bg-background p-4 text-[14px] leading-5 text-foreground antialiased">
          {states.map((state) => <EntryFrame key={state.id} {...state} />)}
        </div>
      </Popover.Portal>
    </Popover.Root>
  );
}

export function KnowledgeEntryViewFixture() {
  return <I18nProvider><KnowledgeEntryFrames /></I18nProvider>;
}
