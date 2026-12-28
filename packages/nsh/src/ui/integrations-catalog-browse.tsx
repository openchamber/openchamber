import { Text, View } from "nsh";

import {
  CATALOG_CATEGORY_ORDER,
  CATALOG_ENTRIES,
  CATALOG_FEATURED_IDS,
  getCatalogEntry,
  type CatalogCategory,
  type CatalogEntry,
} from "@/lib/integrations-catalog/registry";

import { t, translate } from "../lib/i18n";
import { formatNumberToLocaleString } from "../lib/i18n/intl";
import { Button } from "./button";
import { cx } from "./class-names";
import { Icon } from "./icon";
import { Input } from "./input/input";
import { BrandTile, CATEGORY_LABEL_KEY, part, SectionHeading, type IntegrationsCatalogViewProps } from "./integrations-catalog-model";
import type { IntegrationsCatalog } from "./integrations-catalog-state";
import { ScrollableOverlay } from "./scrollable-overlay";

export function createCatalogBrowse(catalog: IntegrationsCatalog, props: IntegrationsCatalogViewProps) {
  const { showEntry, rowAction, searchResults, query, category, installedEntries, selectedEntry, selectedId, statusOf } = catalog;

  const row = (entry: CatalogEntry, group: string) => {
    const rowID = part(props.testID, `${group}-row-${entry.id}`);
    return (
      <View
        testID={rowID}
        role="button"
        onPress={() => showEntry(entry.id)}
        class="group min-w-0 flex-row items-center gap-3 rounded-xl py-2.5 focus-visible:ring-2 focus-visible:ring-interactive-focus-ring"
      >
        <BrandTile entry={entry} size="md" vendorLogo={props.vendorLogo} />
        <View class="min-w-0 flex-1">
          <View class="min-w-0 flex-row items-center gap-1.5">
            <Text class="truncate text-[14px] leading-[20px] font-medium text-foreground">{entry.name}</Text>
            {entry.status === "beta" ? (
              <Text class="shrink-0 rounded-full bg-surface-muted px-1.5 text-[12px] leading-[17px] text-muted-foreground">{t("integrationsCatalog.status.beta")}</Text>
            ) : null}
          </View>
          <Text class="truncate text-[14px] leading-[20px] text-muted-foreground transition-colors group-hover:text-foreground/80">{translate(entry.descriptionKey)}</Text>
        </View>
        {rowAction(entry, rowID)}
      </View>
    );
  };

  const rows = (entries: readonly CatalogEntry[], group: string) => (
    <View class="mt-2 grid gap-x-10" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(300px, 1fr))" }}>
      {entries.map((entry) => row(entry, group))}
    </View>
  );

  const entriesIn = (target: CatalogCategory) => CATALOG_ENTRIES.filter((entry) => entry.categories.includes(target));

  const browseSections = () => {
    const results = searchResults();
    if (results) {
      return results.length === 0 ? (
        <Text testID={part(props.testID, "no-matches")} class="py-16 text-center text-[14px] leading-[20px] text-muted-foreground">
          {t("integrationsCatalog.empty.noMatches", { query: query().trim() })}
        </Text>
      ) : (
        <View>
          <SectionHeading title={t("integrationsCatalog.section.results")} count={results.length} />
          {rows(results, "results")}
        </View>
      );
    }
    const chosen = category();
    if (chosen) {
      const entries = entriesIn(chosen);
      return (
        <View>
          <SectionHeading title={translate(CATEGORY_LABEL_KEY[chosen])} count={entries.length} />
          {rows(entries, chosen)}
        </View>
      );
    }
    const featured = CATALOG_FEATURED_IDS.flatMap((id) => {
      const entry = getCatalogEntry(id);
      return entry ? [entry] : [];
    });
    return (
      <View class="flex-col gap-10">
        <View>
          <SectionHeading title={t("integrationsCatalog.section.featured")} />
          {rows(featured, "featured")}
        </View>
        {CATALOG_CATEGORY_ORDER.map((target) => {
          const entries = entriesIn(target);
          if (entries.length === 0) return null;
          return (
            <View>
              <View role="header" class="flex-row border-b border-interactive-border pb-2.5">
                <View
                  testID={part(props.testID, `heading-${target}`)}
                  role="button"
                  onPress={() => category.set(target)}
                  class="group flex-row items-center gap-1 rounded-sm focus-visible:ring-2 focus-visible:ring-interactive-focus-ring"
                >
                  <Text class="text-[16px] leading-[24px] font-semibold text-foreground">{translate(CATEGORY_LABEL_KEY[target])}</Text>
                  <Text class="ms-1 text-[14px] leading-[20px] text-muted-foreground">{formatNumberToLocaleString(entries.length, "en-US", { useGrouping: false })}</Text>
                  <Icon name="arrow-right-s" class="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5 rtl:group-hover:-translate-x-0.5" />
                </View>
              </View>
              {rows(entries, target)}
            </View>
          );
        })}
      </View>
    );
  };

  const browse = () => (
    <View testID={part(props.testID, "browse")} class="w-full max-w-[920px] self-center px-8 pb-12">
      <View class="flex-row flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <Text role="header" class="min-w-0 text-[24px] leading-[32px] font-semibold text-foreground">{t("integrationsCatalog.page.title")}</Text>
        <View class="relative w-full max-w-xs flex-row items-center">
          <Input
            testID={part(props.testID, "search")}
            value={query()}
            onChange={(next) => query.set(next)}
            placeholder={t("integrationsCatalog.search.placeholder")}
            label={t("integrationsCatalog.search.placeholder")}
            inputClass="ps-[1.375rem]"
          />
          <View accessibilityElementsHidden class="pointer-events-none absolute start-2.5 top-0 bottom-0 justify-center">
            <Icon name="search" class="size-3.5 text-muted-foreground" />
          </View>
        </View>
      </View>
      {searchResults() ? null : (
        <View role="group" accessibilityLabel={t("integrationsCatalog.info.category")} class="mt-4 flex-row flex-wrap gap-1.5">
          <Button testID={part(props.testID, "category-all")} variant="chip" size="sm" class="rounded-full" pressed={category() === null} onPress={() => category.set(null)} label={t("integrationsCatalog.category.all")} />
          {CATALOG_CATEGORY_ORDER.map((target) => (
            <Button
              testID={part(props.testID, `category-${target}`)}
              variant="chip"
              size="sm"
              class="rounded-full"
              pressed={category() === target}
              onPress={() => category.set(category() === target ? null : target)}
              label={translate(CATEGORY_LABEL_KEY[target])}
            />
          ))}
        </View>
      )}
      <View class="mt-8">{browseSections()}</View>
    </View>
  );

  const rail = () => {
    const installed = installedEntries();
    return (
      <View testID={part(props.testID, "rail")} class="w-56 shrink-0 flex-col border-e border-edge">
        <ScrollableOverlay outerClass="flex-1 min-h-0" contentClass="p-2" disableHorizontal>
          <View
            testID={part(props.testID, "rail-discover")}
            role="button"
            accessibilityState={{ pressed: !selectedEntry() }}
            onPress={() => showEntry(null)}
            class={cx(
              "w-full flex-row items-center gap-2 rounded-md px-2 py-1.5 transition-colors focus-visible:ring-2 focus-visible:ring-ring",
              !selectedEntry() ? "bg-interactive-selection text-interactive-selection-foreground" : "text-muted-foreground transition-colors hover:text-foreground",
            )}
          >
            <Icon name="compass-3" class="size-4 shrink-0" />
            <Text class="min-w-0 flex-1 truncate text-[13.5px] leading-[20px]">{t("integrationsCatalog.rail.discover")}</Text>
          </View>
          <View class="mt-5 flex-row items-baseline gap-1.5 px-2 pb-1.5">
            <Text class="text-[12px] leading-[17px] font-medium text-muted-foreground">{t("integrationsCatalog.filter.installed")}</Text>
            <Text class="text-[12px] leading-[17px] text-muted-foreground">{formatNumberToLocaleString(installed.length, "en-US", { useGrouping: false })}</Text>
          </View>
          {installed.length === 0 ? (
            <Text testID={part(props.testID, "rail-empty")} class="px-2 text-[12px] leading-[17px] text-muted-foreground">{t("integrationsCatalog.rail.installedEmpty")}</Text>
          ) : (
            installed.map((entry) => {
              const selected = selectedId() === entry.id;
              const status = statusOf(entry);
              return (
                <View
                  testID={part(props.testID, `rail-${entry.id}`)}
                  role="button"
                  accessibilityState={{ pressed: selected }}
                  onPress={() => showEntry(entry.id)}
                  class={cx(
                    "w-full flex-row items-center gap-2 rounded-md px-2 py-1.5 transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                    selected ? "bg-interactive-selection text-interactive-selection-foreground" : "text-foreground/80 transition-colors hover:text-foreground",
                  )}
                >
                  <BrandTile entry={entry} size="sm" vendorLogo={props.vendorLogo} />
                  <Text class="min-w-0 flex-1 truncate text-[13.5px] leading-[20px]">{entry.name}</Text>
                  {status.tone === "warning" ? <View role="image" accessibilityLabel={status.label} tooltip={<Text>{status.label}</Text>} class="size-1.5 shrink-0 rounded-full bg-status-warning" /> : null}
                </View>
              );
            })
          )}
        </ScrollableOverlay>
      </View>
    );
  };

  return { rail, browse };
}

export type CatalogBrowse = ReturnType<typeof createCatalogBrowse>;
