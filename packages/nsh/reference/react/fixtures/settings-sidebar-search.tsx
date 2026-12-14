import { useLayoutEffect, useState } from "react";
import { SettingsSidebarNoMatches, SettingsSidebarSearch } from "@/components/sections/shared/SettingsSidebarSearch";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { dict } from "@/lib/i18n/messages/uk";

import { settingsSidebarSearchStates } from "../../../src/ui/settings-sidebar-search.states";
import type { SettingsSidebarSearchState } from "../../../src/ui/settings-sidebar-search.states";
import { Tag, Tagger } from "./tag";

function tagFields(root: HTMLElement) {
  for (const { id } of settingsSidebarSearchStates) {
    const frame = root.querySelector(`[data-testid="${id}-frame"]`);
    frame?.querySelector("input")?.setAttribute("data-testid", id);
    frame?.querySelector("svg")?.setAttribute("data-testid", `${id}-icon`);
  }
}

function SearchState({ id, width, direction, value }: SettingsSidebarSearchState) {
  const [query, setQuery] = useState(value);
  return (
    <div dir={direction} data-testid={`${id}-frame`} style={{ display: "flow-root", width }}>
      <SettingsSidebarSearch value={query} onChange={setQuery} />
      {query.trim() ? (
        <Tag id={`${id}-message`}><SettingsSidebarNoMatches query={query} /></Tag>
      ) : null}
    </div>
  );
}

export function SettingsSidebarSearchFixture() {
  useLayoutEffect(() => {
    const { locale, dictionary } = useI18nStore.getState();
    useI18nStore.setState({ locale: "uk", dictionary: dict });
    return () => useI18nStore.setState({ locale, dictionary });
  }, []);

  return (
    <I18nProvider>
      <Tagger apply={tagFields} />
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {settingsSidebarSearchStates.map((state) => <SearchState key={state.id} {...state} />)}
      </div>
    </I18nProvider>
  );
}
