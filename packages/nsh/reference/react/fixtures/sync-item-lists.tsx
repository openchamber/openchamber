import { useLayoutEffect, useRef } from "react";

import { SyncItemLists } from "@/components/sections/account/storage/SyncItemLists";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { dict } from "@/lib/i18n/messages/uk";

import { syncItemListsStates } from "../../../src/ui/sync-item-lists.states";
import type { SyncItemListsState } from "../../../src/ui/sync-item-lists.states";
import { Tagger } from "./tag";

function tag(root: HTMLElement) {
  for (const { id } of syncItemListsStates) {
    const disclosure = root.querySelector(`[data-testid="${id}-frame"]`)?.firstElementChild;
    disclosure?.setAttribute("data-testid", id);
    disclosure?.querySelector("button")?.setAttribute("data-testid", `${id}-trigger`);
    const list = disclosure?.querySelector("ul");
    list?.setAttribute("data-testid", `${id}-list`);
    list?.querySelectorAll(":scope > li").forEach((row, index) => {
      row.setAttribute("data-testid", `${id}-row-${index}`);
    });
  }
}

function Example({ state: { id, width, direction, props, open } }: { state: SyncItemListsState }) {
  const frame = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const trigger = frame.current?.querySelector("button");
    if (open && trigger?.getAttribute("aria-expanded") === "false") trigger.click();
  }, [open]);

  return (
    <div ref={frame} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
      <SyncItemLists {...props} />
    </div>
  );
}

export function SyncItemListsFixture() {
  useLayoutEffect(() => {
    const { locale, dictionary } = useI18nStore.getState();
    useI18nStore.setState({ locale: "uk", dictionary: dict });
    return () => useI18nStore.setState({ locale, dictionary });
  }, []);

  return (
    <I18nProvider>
      <div dir="ltr" style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        <Tagger apply={tag} />
        {syncItemListsStates.map((state) => <Example key={state.id} state={state} />)}
      </div>
    </I18nProvider>
  );
}
