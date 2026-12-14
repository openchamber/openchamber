import { host, platform, signal, View } from "nsh";

import { Icon } from "../../src/ui/icon";
import { ModelPickerList } from "../../src/ui/model-picker-list";
import type { ModelPickerEntry, ModelPickerSectionsState } from "../../src/ui/model-picker-list";
import {
  MODEL_PICKER_LABELS,
  MODEL_PICKER_LABELS_UK,
  MODEL_PICKER_LEADING,
  MODEL_PICKER_LEADING_ACTION,
  MODEL_PICKER_SEARCH_ACTION,
  modelPickerListStates,
  type ModelPickerFixtureRef,
  type ModelPickerListState,
} from "../../src/ui/model-picker-list.states";
import { probe } from "../probe";

const key = (ref: { providerID: string; modelID: string }) => `${ref.providerID}:${ref.modelID}`;

const collapsed = signal<Record<string, boolean>>({});

const sectionsState = (): ModelPickerSectionsState => ({
  collapsedSections: collapsed(),
  toggleSection: (sectionKey) => {
    const next = { ...collapsed() };
    if (next[sectionKey]) delete next[sectionKey];
    else next[sectionKey] = true;
    collapsed.set(next);
  },
  setSectionCollapsed: (sectionKey, value) => {
    const next = { ...collapsed() };
    if (value) {
      next[sectionKey] = true;
      delete next[`open:${sectionKey}`];
    } else {
      delete next[sectionKey];
      next[`open:${sectionKey}`] = true;
    }
    collapsed.set(next);
  },
});

function Picker(props: { state: ModelPickerListState }) {
  const { id, props: initial } = props.state;
  const query = signal(initial.searchQuery);
  const selected = signal<ModelPickerFixtureRef | null>(initial.selected);
  const favorites = signal(initial.favorites);
  const providers = initial.providers;
  const entryOf = (ref: ModelPickerFixtureRef): ModelPickerEntry | null => {
    const model = providers.find((provider) => provider.id === ref.providerID)?.models.find((candidate) => candidate.id === ref.modelID);
    return model ? { providerID: ref.providerID, modelID: ref.modelID, model } : null;
  };
  const entries = (refs: readonly ModelPickerFixtureRef[]) => refs.map(entryOf).filter((entry): entry is ModelPickerEntry => entry !== null);
  const space = initial.space;
  return (
    <ModelPickerList
      testID={id}
      providers={providers}
      favoriteModels={entries(favorites())}
      recentModels={entries(initial.recents)}
      searchQuery={query()}
      onSearchQueryChange={(value) => query.set(value)}
      onSelect={(entry) => {
        probe(`${id}:select:${key(entry)}`)();
        selected.set({ providerID: entry.providerID, modelID: entry.modelID });
      }}
      labels={props.state.locale === "uk" ? MODEL_PICKER_LABELS_UK : MODEL_PICKER_LABELS}
      selectedModel={selected()}
      leadingEntry={initial.leading ? MODEL_PICKER_LEADING : null}
      leadingAction={initial.leadingAction ? { label: MODEL_PICKER_LEADING_ACTION, icon: <Icon name="search" class="h-3.5 w-3.5 shrink-0" />, onSelect: probe(`${id}:leading-action`) } : null}
      includeNotSelected={initial.includeNotSelected}
      onSelectNone={() => {
        probe(`${id}:none`)();
        selected.set(null);
      }}
      providersStartCollapsed={initial.providersStartCollapsed}
      disabled={initial.disabled}
      selectionCount={initial.counts ? (entry) => initial.counts?.[key(entry)] ?? 0 : undefined}
      isFavorite={initial.favoriteToggle ? (entry) => favorites().some((ref) => key(ref) === key(entry)) : undefined}
      onToggleFavorite={
        initial.favoriteToggle
          ? (entry) => {
              probe(`${id}:favorite:${key(entry)}`)();
              const current = favorites();
              favorites.set(current.some((ref) => key(ref) === key(entry)) ? current.filter((ref) => key(ref) !== key(entry)) : [...current, { providerID: entry.providerID, modelID: entry.modelID }]);
            }
          : undefined
      }
      searchAction={
        initial.searchAction
          ? { label: MODEL_PICKER_SEARCH_ACTION, icon: "refresh", iconOnly: initial.searchAction === "icon", onSelect: probe(`${id}:search-action`) }
          : null
      }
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
              giveAccess: space.giveAccess ? { label: space.giveAccess, onSelect: probe(`${id}:give-access`) } : null,
            }
          : null
      }
      onEscape={probe(`${id}:escape`)}
      autoFocus={false}
      tooltipsEnabled={initial.tooltipsEnabled ?? false}
      sectionsState={sectionsState()}
    />
  );
}

export function ModelPickerListFixture() {
  if (host.params.reportPlatform) probe(`platform:${platform.os}`)();
  const only = host.params.state;
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {modelPickerListStates
        .filter((state) => !only || state.id === only)
        .map((state) => (
          <View testID={`${state.id}-frame`} class="rounded-xl bg-surface-elevated" style={{ width: state.width, direction: state.direction }}>
            <Picker state={state} />
          </View>
        ))}
    </View>
  );
}
