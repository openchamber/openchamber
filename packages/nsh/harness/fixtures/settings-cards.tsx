import { signal, Text, View } from "nsh";
import type { JSX } from "nsh";

import { t } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import {
  SettingsAddCard,
  SettingsBackButton,
  SettingsCard,
  SettingsCardChip,
  SettingsCardIcon,
  SettingsCardPill,
  SettingsCardSearch,
  SettingsCardToolbar,
} from "../../src/ui/settings-cards";
import { settingsCardsStates } from "../../src/ui/settings-cards.states";
import type { SettingsCardFixtureState, SettingsCardsState } from "../../src/ui/settings-cards.states";
import { probe } from "../probe";

function Card(props: { state: SettingsCardFixtureState }) {
  const s = props.state;
  return (
    <SettingsCard
      testID={s.id}
      icon={<SettingsCardIcon name={s.icon} />}
      title={s.title}
      subtitle={s.subtitle}
      description={s.description ? t("settings.plugins.grid.description") : undefined}
      muted={s.muted}
      badges={s.pills ? (
        <>
          {s.pills.map((pill, index) => <SettingsCardPill testID={`${s.id}-pill-${index}`} tone={pill.tone}>{pill.text}</SettingsCardPill>)}
        </>
      ) : undefined}
      footer={s.footerKind ? (
        <>
          <Text>{t("settings.plugins.sidebar.kind.file")}</Text>
          {s.projectChip ? <SettingsCardChip testID={`${s.id}-chip`}>{t("settings.plugins.grid.scope.project")}</SettingsCardChip> : null}
        </>
      ) : undefined}
      onOpen={s.openable ? probe(`${s.id}-open`) : undefined}
      actionsLabel={t("settings.plugins.grid.actionsAria", { name: s.title })}
      actions={s.actions?.map((action) => ({
        label: t(action.labelKey),
        icon: action.icon,
        destructive: action.destructive,
        onSelect: probe(`${s.id}-${action.labelKey}`),
      }))}
      control={s.control ? <View testID={`${s.id}-control`} class="h-5 w-9 rounded-full bg-primary" /> : undefined}
    />
  );
}

function Search(props: { id: string; value: string; compact: boolean }) {
  const value = signal(props.value);
  return (
    <SettingsCardSearch
      testID={props.id}
      value={value()}
      onChange={(next) => value.set(next)}
      placeholder={t("settings.plugins.grid.searchPlaceholder")}
      compact={props.compact}
    />
  );
}

function Toolbar(props: { id: string; search: boolean }) {
  const value = signal("");
  return (
    <SettingsCardToolbar
      testID={props.id}
      search={props.search ? { value: value(), onChange: (next) => value.set(next), placeholder: t("settings.plugins.grid.searchPlaceholder") } : null}
      actions={<Button testID={`${props.id}-action`} variant="outline" size="sm" label={t("settings.common.actions.rename")} />}
    />
  );
}

function Case(props: { state: SettingsCardsState }): JSX.Element {
  const s = props.state;
  switch (s.kind) {
    case "card":
      return <Card state={s} />;
    case "pill":
      return <View class="flex-row"><SettingsCardPill testID={s.id} tone={s.tone}>{s.text}</SettingsCardPill></View>;
    case "chip":
      return <View class="flex-row text-[12px] leading-[17px]"><SettingsCardChip testID={s.id}>{t("settings.plugins.grid.scope.project")}</SettingsCardChip></View>;
    case "add":
      return (
        <SettingsAddCard
          testID={s.id}
          label={t("settings.plugins.sidebar.actions.addTitle")}
          hint={s.hint ? t("settings.plugins.grid.addHint") : undefined}
          onClick={probe(`${s.id}-click`)}
        />
      );
    case "search":
      return <Search id={s.id} value={s.value} compact={s.compact} />;
    case "toolbar":
      return <Toolbar id={s.id} search={s.search} />;
    case "back":
      return <View class="flex-row ps-2"><SettingsBackButton testID={s.id} label={t("settings.plugins.page.back")} onClick={probe(`${s.id}-click`)} /></View>;
    case "icon":
      return <View class="flex-row"><SettingsCardIcon testID={s.id} name={s.name} /></View>;
  }
}

export function SettingsCardsFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {settingsCardsStates.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
          <Case state={state} />
        </View>
      ))}
    </View>
  );
}
