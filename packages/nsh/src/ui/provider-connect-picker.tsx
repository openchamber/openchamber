import { Text, View, computed, signal } from "nsh";
import type { JSX } from "nsh";

import type { ConnectableProvider, splitConnectableProviders as SplitConnectableProviders } from "@/components/sections/providers/connectableProviders";
import { matchesRankQuery, rankByQuery } from "@/lib/search/fuzzySearch";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { Icon } from "./icon";
import { ProviderLogo } from "./provider-logo";
import { SETTINGS_CARD_GRID_CLASS, SettingsAddCard, SettingsCard, SettingsCardPill, SettingsCardSearch } from "./settings-cards";
import { SettingsSection } from "./settings-section";

const NOTE_KEYS = [
  "settings.providers.connect.note.openai",
  "settings.providers.connect.note.opencodeGo",
  "settings.providers.connect.note.openrouter",
  "settings.providers.connect.note.anthropic",
  "settings.providers.connect.note.githubCopilot",
  "settings.providers.connect.note.google",
  "settings.providers.connect.note.vercel",
] as const;
type NoteKey = (typeof NOTE_KEYS)[number];
const isNoteKey = (key: string): key is NoteKey => NOTE_KEYS.some((note) => note === key);

const ROW_GRID_CLASS = "grid grid-cols-1 gap-0.5 @xl:grid-cols-2 @3xl:grid-cols-3";
const ROW_CLASS = "min-w-0 flex-row items-center gap-2 rounded-md px-2 py-1.5 text-start text-foreground hover:bg-interactive-hover focus-visible:ring-2 focus-visible:ring-interactive-focus-ring";
const META = "py-6 text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground";

function ColumnGrid(props: { gridClass: string; testID?: string; children: JSX.Element[] }) {
  return <View testID={props.testID} class={props.gridClass}>{props.children}</View>;
}

function ProviderRow(props: { provider: ConnectableProvider; onSelect: (providerId: string) => void; testID?: string }) {
  return (
    <View testID={props.testID} role="button" accessibilityLabel={props.provider.name} class={ROW_CLASS} onPress={() => props.onSelect(props.provider.id)}>
      <ProviderLogo providerId={props.provider.id} class="size-4 shrink-0" />
      <Text class="truncate text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]">{props.provider.name}</Text>
    </View>
  );
}

export type ProviderConnectPickerProps = {
  providers: readonly ConnectableProvider[] | null;
  loadFailed: boolean;
  onSelect: (providerId: string) => void;
  onSelectCustom: (() => void) | null;
  splitConnectableProviders?: typeof SplitConnectableProviders;
  testID?: string;
};

const nothingPopular: typeof SplitConnectableProviders = (providers) => ({ popular: [], others: [...providers] });

export function ProviderConnectPicker(props: ProviderConnectPickerProps) {
  const id = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);
  const query = signal("");
  const showAll = signal(false);
  const groups = computed(() => (props.splitConnectableProviders ?? nothingPopular)(props.providers ?? []));
  const customLabel = () => t("settings.providers.page.custom.title");
  const searching = computed(() => query().trim().length > 0);
  const matches = computed(() => (searching() && props.providers ? rankByQuery(props.providers, query(), (provider) => [provider.name, provider.id]) : []));
  const customMatches = computed(() => Boolean(props.onSelectCustom) && searching() && matchesRankQuery([customLabel(), "other", "custom", "openai-compatible"], query()));

  const search = () => (
    <SettingsCardSearch
      testID={id("search")}
      value={query()}
      onChange={(value: string) => query.set(value)}
      placeholder={t("settings.providers.connect.searchPlaceholder")}
    />
  );

  const results = () => (matches().length === 0 && !customMatches() ? (
    <Text testID={id("no-results")} class={META}>{t("settings.providers.page.connect.noProvidersFound")}</Text>
  ) : (
    <ColumnGrid gridClass={ROW_GRID_CLASS} testID={id("results")}>
      {[
        ...matches().map((provider, index) => <ProviderRow testID={id(`result-${index}`)} provider={provider} onSelect={props.onSelect} />),
        ...(customMatches() ? [(
          <View testID={id("result-custom")} role="button" accessibilityLabel={customLabel()} class={ROW_CLASS} onPress={() => props.onSelectCustom?.()}>
            <Icon name="add" class="size-4 shrink-0 text-muted-foreground" />
            <Text class="truncate text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]">{customLabel()}</Text>
          </View>
        )] : []),
      ]}
    </ColumnGrid>
  ));

  const catalog = () => (
    <>
      <SettingsSection testID={id("popular")} title={t("settings.providers.connect.popular")} settingsItem="providers.connect">
        <ColumnGrid gridClass={SETTINGS_CARD_GRID_CLASS} testID={id("cards")}>
          {[
            ...groups().popular.map((provider) => (
              <SettingsCard
                testID={id(`card-${provider.id}`)}
                icon={<ProviderLogo providerId={provider.id} class="size-5" />}
                title={provider.name}
                badges={provider.recommended ? <SettingsCardPill tone="neutral">{t("settings.providers.connect.recommended")}</SettingsCardPill> : null}
                description={isNoteKey(provider.noteKey) ? t(provider.noteKey) : ""}
                onOpen={() => props.onSelect(provider.id)}
              />
            )),
            ...(props.onSelectCustom ? [(
              <SettingsAddCard testID={id("card-custom")} label={customLabel()} hint={t("settings.providers.connect.customHint")} onClick={() => props.onSelectCustom?.()} />
            )] : []),
          ]}
        </ColumnGrid>
      </SettingsSection>

      {groups().others.length > 0 ? (
        <SettingsSection testID={id("all")} title={t("settings.providers.connect.all")}>
          {showAll() ? (
            <ColumnGrid gridClass={ROW_GRID_CLASS} testID={id("others")}>
              {groups().others.map((provider, index) => <ProviderRow testID={id(`other-${index}`)} provider={provider} onSelect={props.onSelect} />)}
            </ColumnGrid>
          ) : (
            <Button
              testID={id("show-all")}
              variant="outline"
              size="sm"
              class="self-start !font-normal"
              label={t("settings.providers.connect.showAll", { count: groups().others.length })}
              onPress={() => showAll.set(true)}
            />
          )}
        </SettingsSection>
      ) : null}
    </>
  );

  return (
    <View testID={props.testID}>
      {props.providers === null ? (
        <Text testID={id("state")} class={META}>
          {props.loadFailed ? t("settings.providers.page.state.unableToLoadProviderList") : t("settings.providers.page.state.loading")}
        </Text>
      ) : (
        <>
          {search()}
          {searching() ? results() : catalog()}
        </>
      )}
    </View>
  );
}
