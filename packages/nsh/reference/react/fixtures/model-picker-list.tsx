import * as React from "react";

import { Icon } from "@/components/icon/Icon";
import { ModelPickerList, type ModelPickerEntry } from "@/components/model-picker/ModelPickerList";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";
import { useModelPickerSectionsStore } from "@/stores/useModelPickerSectionsStore";

import {
  MODEL_PICKER_LABELS,
  MODEL_PICKER_LABELS_UK,
  MODEL_PICKER_LEADING,
  MODEL_PICKER_LEADING_ACTION,
  MODEL_PICKER_SEARCH_ACTION,
  modelPickerListStates,
  type ModelPickerFixtureRef,
  type ModelPickerListState,
} from "../../../src/ui/model-picker-list.states";
import { PortalsInFixture } from "./portals";
import { Tagger } from "./tag";

useModelPickerSectionsStore.setState({ collapsedSections: {} });

const key = (ref: { providerID: string; modelID: string }) => `${ref.providerID}:${ref.modelID}`;

const set = (element: Element | null | undefined, id: string) => element?.setAttribute("data-testid", id);

function tagState(root: HTMLElement, state: ModelPickerListState) {
  const frame = root.querySelector(`[data-testid="${state.id}-frame"]`);
  if (!frame) return;
  const id = state.id;
  const labels = state.locale === "uk" ? MODEL_PICKER_LABELS_UK : MODEL_PICKER_LABELS;
  const providers = state.props.providers;
  set(frame.querySelector('input[role="combobox"]'), `${id}-search`);
  const searchAction = frame.querySelector(`button[aria-label="${MODEL_PICKER_SEARCH_ACTION}"]`);
  set(searchAction, `${id}-search-action`);
  const listbox = frame.querySelector('[role="listbox"]');
  const footer = frame.lastElementChild?.classList.contains("border-t") ? frame.lastElementChild : null;
  set(footer, `${id}-footer`);
  if (!listbox) return;
  for (const header of listbox.querySelectorAll("button[aria-expanded], [role='button'][aria-expanded]")) {
    const label = header.querySelector("span.truncate");
    const text = label?.textContent ?? "";
    const sectionKey =
      text === labels.favorites ? "favorites" : text === labels.recent ? "recent" : `provider-${providers.find((provider) => provider.name === text)?.id ?? text}`;
    set(header, `${id}-header-${sectionKey}`);
    set(label, `${id}-header-${sectionKey}-label`);
  }
  for (const option of listbox.querySelectorAll('[role="option"]')) {
    const name = option.querySelector('[id$="-name"]');
    if (!name) {
      const text = option.textContent ?? "";
      set(option, `${id}-${text === MODEL_PICKER_LEADING_ACTION ? "leading-action" : "trailing-action"}`);
      continue;
    }
    const groupLabel = option.closest('[role="group"]')?.getAttribute("aria-label");
    const section = groupLabel == null ? "leading" : groupLabel === labels.favorites ? "fav" : groupLabel === labels.recent ? "recent" : "provider";
    const provider = section === "provider" ? providers.find((candidate) => candidate.name === groupLabel) : null;
    const candidates: { providerID: string; model: { id: string; name: string } }[] =
      section === "leading"
        ? [{ providerID: MODEL_PICKER_LEADING.providerID, model: MODEL_PICKER_LEADING.model }]
        : (provider ? [provider] : providers).flatMap((item) => item.models.map((model) => ({ providerID: item.id, model })));
    const match = candidates.find((candidate) => candidate.model.name === name.textContent);
    if (!match) continue;
    if (section === "fav" || section === "recent") {
      const providerName = option.querySelector('[id$="-provider"]')?.textContent;
      const exact = providers.find((candidate) => candidate.name === providerName);
      if (exact) match.providerID = exact.id;
    }
    const rowID = `${id}-row-${section}-${match.providerID}-${match.model.id}`;
    set(option, rowID);
    set(name, `${rowID}-name`);
    set(option.querySelector('[id$="-context"]'), `${rowID}-context`);
    set(option.querySelector('[id$="-count"]'), `${rowID}-count`);
    set(option.querySelector("button.model-favorite-button"), `${rowID}-favorite`);
  }
  for (const button of listbox.querySelectorAll("button:not([aria-expanded])")) {
    if (button.closest('[role="option"]')) continue;
    if (button.textContent?.includes(labels.notSelected ?? "")) set(button, `${id}-not-selected`);
  }
  const empty = [...listbox.querySelectorAll("div")].find((element) => element.classList.contains("text-center"));
  set(empty, `${id}-no-results`);
}

function tag(root: HTMLElement) {
  for (const state of modelPickerListStates) tagState(root, state);
}

function Picker({ state }: { state: ModelPickerListState }) {
  const { props: initial } = state;
  const [query, setQuery] = React.useState(initial.searchQuery);
  const [selected, setSelected] = React.useState<ModelPickerFixtureRef | null>(initial.selected);
  const [favorites, setFavorites] = React.useState(initial.favorites);
  const providers = initial.providers;
  const entryOf = (ref: ModelPickerFixtureRef): ModelPickerEntry | null => {
    const model = providers.find((provider) => provider.id === ref.providerID)?.models.find((candidate) => candidate.id === ref.modelID);
    return model ? { providerID: ref.providerID, modelID: ref.modelID, model } : null;
  };
  const entries = (refs: readonly ModelPickerFixtureRef[]) => refs.map(entryOf).filter((entry): entry is ModelPickerEntry => entry !== null);
  const space = initial.space;
  return (
    <ModelPickerList
      providers={providers}
      favoriteModels={entries(favorites)}
      recentModels={entries(initial.recents)}
      searchQuery={query}
      onSearchQueryChange={setQuery}
      onSelect={(entry) => setSelected({ providerID: entry.providerID, modelID: entry.modelID })}
      labels={state.locale === "uk" ? MODEL_PICKER_LABELS_UK : MODEL_PICKER_LABELS}
      selectedModel={selected}
      leadingEntry={initial.leading ? MODEL_PICKER_LEADING : null}
      leadingAction={initial.leadingAction ? { label: MODEL_PICKER_LEADING_ACTION, icon: <Icon name="search" className="h-3.5 w-3.5 flex-shrink-0" />, onSelect: () => {} } : null}
      includeNotSelected={initial.includeNotSelected}
      onSelectNone={() => setSelected(null)}
      providersStartCollapsed={initial.providersStartCollapsed}
      disabled={initial.disabled}
      selectionCount={initial.counts ? (entry) => initial.counts?.[key(entry)] ?? 0 : undefined}
      isFavorite={initial.favoriteToggle ? (entry) => favorites.some((ref) => key(ref) === key(entry)) : undefined}
      onToggleFavorite={
        initial.favoriteToggle
          ? (entry) =>
              setFavorites((current) =>
                current.some((ref) => key(ref) === key(entry)) ? current.filter((ref) => key(ref) !== key(entry)) : [...current, { providerID: entry.providerID, modelID: entry.modelID }],
              )
          : undefined
      }
      searchAction={initial.searchAction ? { label: MODEL_PICKER_SEARCH_ACTION, icon: "refresh", iconOnly: initial.searchAction === "icon", onSelect: () => {} } : null}
      showKeyboardHints={initial.showKeyboardHints}
      sheetCaptions={initial.sheetCaptions}
      stickyHeaders={initial.stickyHeaders}
      sectionRail={initial.sectionRail}
      hiddenModels={initial.hidden}
      allowedProviderIds={initial.allowedProviderIds}
      space={
        space
          ? {
              allows: (providerId) => space.allowed.includes(providerId),
              noResults: space.noResults,
              giveAccess: space.giveAccess ? { label: space.giveAccess, onSelect: () => {} } : null,
            }
          : null
      }
      autoFocus={false}
      tooltipsEnabled={initial.tooltipsEnabled ?? false}
    />
  );
}

export function ModelPickerListFixture() {
  return (
    <I18nProvider>
      <TooltipProvider>
        <PortalsInFixture />
        <Tagger apply={tag} />
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {modelPickerListStates.map((state) => (
            <div key={state.id} data-testid={`${state.id}-frame`} dir={state.direction} className="flex flex-col rounded-xl bg-[var(--surface-elevated)]" style={{ width: state.width }}>
              <Picker state={state} />
            </div>
          ))}
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
