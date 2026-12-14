import { signal, Text, View } from "nsh";
import type { DiscoveredModel } from "@/components/sections/providers/discovered-model";
import { formatGoalTokens } from "@/lib/sessionGoalMetadata";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { Icon } from "./icon";
import { Input, InputEscapeAction } from "./input/input";
import { ScrollableOverlay } from "./scrollable-overlay";
import { SETTINGS_FIELD_LABEL_CLASS, SETTINGS_HELPER_CLASS, SettingsCheckboxRow } from "./settings-section";

const SEARCH_THRESHOLD = 8;

export type CustomProviderModelDiscoveryProps = {
  models: readonly DiscoveredModel[];
  existingIds: ReadonlySet<string>;
  onAdd: (selected: DiscoveredModel[]) => void;
  onCancel: () => void;
  testID?: string;
};

export function CustomProviderModelDiscovery(props: CustomProviderModelDiscoveryProps) {
  const id = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);
  const query = signal("");
  const selected = signal<ReadonlySet<string>>(
    new Set(props.models.filter((model) => !props.existingIds.has(model.id)).map((model) => model.id)),
  );

  return () => {
    const normalizedQuery = query().trim().toLocaleLowerCase();
    const visible = normalizedQuery
      ? props.models.filter((model) =>
          [model.id, model.name, model.metadata?.name].some((value) => value?.toLocaleLowerCase().includes(normalizedQuery)))
      : props.models;
    const selectable = visible.filter((model) => !props.existingIds.has(model.id));
    const chosen = selected();
    const allVisibleSelected = selectable.length > 0 && selectable.every((model) => chosen.has(model.id));
    const toggleAll = () => {
      const next = new Set(selected());
      for (const model of selectable) {
        if (allVisibleSelected) next.delete(model.id);
        else next.add(model.id);
      }
      selected.set(next);
    };
    const setChecked = (modelId: string, checked: boolean) => {
      const next = new Set(selected());
      if (checked) next.add(modelId);
      else next.delete(modelId);
      selected.set(next);
    };

    return (
      <View testID={props.testID} class="gap-2">
        <View class="flex-row items-end justify-between gap-2">
          <View class="min-w-0">
            <Text testID={id("title")} class={SETTINGS_FIELD_LABEL_CLASS}>{t("settings.providers.page.custom.discovery.review")}</Text>
            <Text testID={id("counts")} class={SETTINGS_HELPER_CLASS}>
              {t("settings.providers.page.custom.discovery.counts", {
                matching: visible.length,
                total: props.models.length,
                selected: chosen.size,
              })}
            </Text>
          </View>
          <Button
            testID={id("toggle-all")}
            variant="ghost"
            size="xs"
            disabled={selectable.length === 0}
            onPress={toggleAll}
            label={allVisibleSelected ? t("settings.providers.page.custom.discovery.deselectAll") : t("settings.providers.page.custom.discovery.selectAll")}
          />
        </View>

        {props.models.length > SEARCH_THRESHOLD ? (
          <View class="relative">
            <InputEscapeAction.Provider
              value={() => {
                if (query()) query.set("");
              }}
            >
              <Input
                testID={id("search")}
                value={query()}
                onChange={(next) => query.set(next)}
                placeholder={t("settings.agents.modelSelector.searchPlaceholder")}
                label={t("settings.agents.modelSelector.searchPlaceholder")}
                class="h-8 rounded-md ps-8"
              />
            </InputEscapeAction.Provider>
            <View class="pointer-events-none absolute inset-y-0 start-2.5 justify-center" accessibilityElementsHidden>
              <Icon name="search" class="size-3.5 text-muted-foreground" />
            </View>
          </View>
        ) : null}

        <ScrollableOverlay
          testID={id("list")}
          outerClass="bg-tile-inset max-h-[288px] rounded-md"
          class="px-2 py-1"
          disableHorizontal
          useScrollShadow
        >
          {visible.length > 0 ? (
            visible.map((model, index) => {
              const added = props.existingIds.has(model.id);
              const context = model.limit?.context ?? model.metadata?.limit?.context;
              const output = model.limit?.output ?? model.metadata?.limit?.output;
              const limits = [
                context ? t("settings.providers.page.custom.discovery.contextValue", { value: formatGoalTokens(context) }) : null,
                output ? t("settings.providers.page.custom.discovery.outputValue", { value: formatGoalTokens(output) }) : null,
              ]
                .filter(Boolean)
                .join(" · ");
              return (
                <SettingsCheckboxRow
                  testID={id(`model-${index}`)}
                  checked={added || chosen.has(model.id)}
                  disabled={added}
                  onChange={(checked: boolean) => setChecked(model.id, checked)}
                  label={<Text class="truncate whitespace-nowrap font-mono text-[12px] leading-[16px]">{model.id}</Text>}
                  description={added ? t("settings.providers.page.custom.discovery.alreadyAdded") : limits || undefined}
                  ariaLabel={model.id}
                  class="py-1.5"
                />
              );
            })
          ) : (
            <Text testID={id("empty")} class="px-2 py-6 text-center text-[12.5px] leading-[18px] text-muted-foreground">
              {t("settings.agents.modelSelector.state.noModelsFound")}
            </Text>
          )}
        </ScrollableOverlay>

        <View class="flex-row flex-wrap items-center gap-2 pt-1">
          <Button
            testID={id("import")}
            size="xs"
            class="font-normal"
            disabled={chosen.size === 0}
            onPress={() => props.onAdd(props.models.filter((model) => selected().has(model.id)))}
            label={t("settings.providers.page.custom.discovery.importSelected", { count: chosen.size })}
          />
          <Button
            testID={id("cancel")}
            variant="ghost"
            size="xs"
            class="font-normal"
            onPress={props.onCancel}
            label={t("settings.providers.page.custom.discovery.cancel")}
          />
        </View>
      </View>
    );
  };
}
