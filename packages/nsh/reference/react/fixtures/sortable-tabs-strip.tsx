import { Icon } from "@/components/icon/Icon";
import { SortableTabsStrip } from "@/components/ui/sortable-tabs-strip";
import { I18nProvider, useI18n } from "@/lib/i18n";
import { I18nContext } from "@/lib/i18n/react-context";

import { tabStripItems, tabStripStates } from "../../../src/ui/sortable-tabs-strip.states";
import { Tagger } from "./tag";

const tag = (root: HTMLElement) => {
  root.querySelectorAll<HTMLElement>("[data-strip]").forEach((frame) => {
    const id = frame.dataset.strip;
    frame.firstElementChild?.setAttribute("data-testid", id!);
    frame.querySelector('[role="tablist"]')?.setAttribute("data-testid", `${id}-list`);
    frame.querySelectorAll("[data-sortable-tab-id]").forEach((wrapper) => {
      const tabId = `${id}-${wrapper.getAttribute("data-sortable-tab-id")}`;
      wrapper.querySelector('[role="tab"]')?.setAttribute("data-testid", tabId);
      wrapper.querySelector('[aria-label^="Close "]')?.setAttribute("data-testid", `${tabId}-close`);
    });
  });
};

function Strips() {
  const i18n = useI18n();
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12, padding: 16 }}>
      <Tagger apply={tag} />
      {tabStripStates.map((state) => {
        const direction = "direction" in state ? state.direction : "ltr";
        return (
          <I18nContext.Provider key={state.id} value={{ ...i18n, direction }}>
            <div dir={direction} data-strip={state.id} style={{ display: "flex", width: state.width, height: state.height }}>
              <SortableTabsStrip
                {...state}
                activeId="first"
                items={tabStripItems.map((item) => ({
                  ...item,
                  icon: item.id === "third" ? <Icon name="file-edit" className="size-4" /> : undefined,
                }))}
                onSelect={() => {}}
                onClose={() => {}}
                onReorder={() => {}}
                scrollWithWheel
              />
            </div>
          </I18nContext.Provider>
        );
      })}
    </div>
  );
}

export function SortableTabsStripFixture() {
  return <I18nProvider><Strips /></I18nProvider>;
}
