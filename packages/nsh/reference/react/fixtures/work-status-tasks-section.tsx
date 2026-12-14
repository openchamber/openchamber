import { useLayoutEffect, useState } from "react";

import { WorkStatusTasksSection } from "@/components/chat/work-status/WorkStatusTasksSection";
import { WorkStatusTouchContext } from "@/components/chat/work-status/touchContext";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { dict as arabic } from "@/lib/i18n/messages/ar";
import { useSessionTodosStore } from "@/stores/useSessionTodosStore";
import { useUIStore } from "@/stores/useUIStore";

import { taskFrames } from "../../../src/ui/work-status-tasks-section.states";
import { Tagger } from "./tag";

const params = new URLSearchParams(location.search);
const states = taskFrames(params.get("state") ?? undefined);

function tag(element: Element | null | undefined, id: string) {
  element?.setAttribute("data-testid", id);
}

function tagTasks(root: HTMLElement) {
  for (const { id } of states) {
    const frame = root.querySelector(`[data-testid="${id}-frame"]`);
    const section = frame?.querySelector('[data-work-status-section="tasks"]');
    const list = section?.querySelector(".overlay-scrollbar-target");
    const trigger = section?.querySelector("button[aria-expanded]");
    const title = trigger?.getAttribute("aria-labelledby");
    const summary = trigger?.getAttribute("aria-describedby");
    tag(section, id);
    tag(trigger, `${id}-trigger`);
    if (title) tag(document.getElementById(title), `${id}-title`);
    if (summary) tag(document.getElementById(summary), `${id}-summary`);
    tag(list, `${id}-list`);
    tag(list?.parentElement, `${id}-list-frame`);
    if (list) {
      Array.from(list.children).forEach((row, index) => tag(row, `${id}-row-${index}`));
    } else {
      tag(section?.querySelector('[data-slot="tooltip-trigger"]'), `${id}-preview`);
    }
  }
}

function TagTaskTooltips() {
  useLayoutEffect(() => {
    const root = document.getElementById("fixture");
    if (!root) return;
    const tagTooltips = () => {
      const anchors = new Map<string | null, string | undefined>(
        Array.from(
          root.querySelectorAll<HTMLElement>('[data-slot="tooltip-trigger"][data-popup-open][data-testid]'),
          (row) => [row.textContent, row.dataset.testid]),
      );
      for (const popup of document.querySelectorAll('[data-slot="tooltip-content"]')) {
        const anchor = popup.hasAttribute("data-open") ? anchors.get(popup.textContent) : undefined;
        if (anchor) tag(popup, `${anchor}-tooltip`);
        else popup.removeAttribute("data-testid");
      }
    };
    const observer = new MutationObserver(tagTooltips);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-open", "data-popup-open"] });
    tagTooltips();
    return () => observer.disconnect();
  }, []);
  return null;
}

export function WorkStatusTasksSectionFixture() {
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    const previousEntries = useSessionTodosStore.getState().entries;
    const previousExpansion = useUIStore.getState().workStatusExpandedSections;
    const { locale, dictionary } = useI18nStore.getState();
    const useArabic = params.get("locale") === "ar";
    const entries: typeof previousEntries = {};

    for (const { props, storeState, failures } of states) {
      if (!props.sessionId || !storeState) continue;
      entries[props.sessionId] = {
        directory: "/fixture",
        state: storeState,
        todos: [...(props.todos ?? [])],
        revision: storeState === "loading" ? null : 1,
        failures: failures ?? 0,
      };
    }
    useSessionTodosStore.setState({ entries });
    useUIStore.setState({ workStatusExpandedSections: states[0]?.props.expanded === false ? { tasks: false } : {} });
    if (useArabic) useI18nStore.setState({ locale: "ar", dictionary: arabic });
    setReady(true);

    return () => {
      useSessionTodosStore.setState({ entries: previousEntries });
      useUIStore.setState({ workStatusExpandedSections: previousExpansion });
      if (useArabic) useI18nStore.setState({ locale, dictionary });
    };
  }, []);

  if (!ready) return null;
  return (
    <I18nProvider>
      <div dir="ltr" style={{ display: "flex", alignItems: "flex-start", gap: 12, padding: 16 }}>
        <Tagger apply={tagTasks} />
        <TagTaskTooltips />
        {([0, 1] as const).map((column) => {
          const cells = states.filter((state) => state.column === column);
          if (cells.length === 0) return null;
          return (
            <div key={column} style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12 }}>
              {cells.map(({ id, width, direction, props }) => (
                <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
                  <WorkStatusTouchContext.Provider value={props.touch ?? false}>
                    <WorkStatusTasksSection sessionId={props.sessionId} />
                  </WorkStatusTouchContext.Provider>
                </div>
              ))}
            </div>
          );
        })}
      </div>
    </I18nProvider>
  );
}
