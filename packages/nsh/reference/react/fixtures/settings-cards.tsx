import * as React from "react";

import {
  SettingsAddCard,
  SettingsBackButton,
  SettingsCard,
  SettingsCardChip,
  SettingsCardIcon,
  SettingsCardPill,
  SettingsCardSearch,
  SettingsCardToolbar,
} from "@/components/sections/shared/SettingsCards";
import { Button } from "@/components/ui/button";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider, useI18n } from "@/lib/i18n";

import { settingsCardsStates } from "../../../src/ui/settings-cards.states";
import type { SettingsCardFixtureState, SettingsCardsState } from "../../../src/ui/settings-cards.states";
import { Tag, Tagger } from "./tag";

function tagParts(root: HTMLElement) {
  for (const state of settingsCardsStates) {
    const frame = root.querySelector(`[data-testid="${state.id}-frame"]`);
    const top = frame?.firstElementChild?.firstElementChild;
    if (state.kind === "card") {
      const wrapped = Boolean(state.actions?.length) || Boolean(state.control);
      const card = wrapped ? top?.firstElementChild : top;
      if (wrapped) card?.setAttribute("data-testid", `${state.id}-card`);
      const header = card?.children[0];
      header?.children[0]?.setAttribute("data-testid", `${state.id}-icon`);
      if (state.pills) header?.children[1]?.setAttribute("data-testid", `${state.id}-badges`);
      card?.children[2]?.setAttribute("data-testid", `${state.id}-footer`);
    } else if (state.kind === "search") {
      top?.querySelector("input")?.setAttribute("data-testid", `${state.id}-input`);
    } else if (state.kind === "toolbar" && state.search) {
      const search = top?.firstElementChild;
      search?.setAttribute("data-testid", `${state.id}-search`);
      search?.querySelector("input")?.setAttribute("data-testid", `${state.id}-search-input`);
    }
  }
}

const noop = () => undefined;

function Card({ state: s }: { state: SettingsCardFixtureState }) {
  const { t } = useI18n();
  return (
    <SettingsCard
      icon={<SettingsCardIcon name={s.icon} />}
      title={s.title}
      subtitle={s.subtitle}
      description={s.description ? t("settings.plugins.grid.description") : undefined}
      muted={s.muted}
      badges={s.pills ? (
        <>
          {s.pills.map((pill, index) => (
            <Tag key={index} id={`${s.id}-pill-${index}`}>
              <SettingsCardPill tone={pill.tone}>{pill.text}</SettingsCardPill>
            </Tag>
          ))}
        </>
      ) : undefined}
      footer={s.footerKind ? (
        <>
          <span>{t("settings.plugins.sidebar.kind.file")}</span>
          {s.projectChip ? (
            <Tag id={`${s.id}-chip`}>
              <SettingsCardChip>{t("settings.plugins.grid.scope.project")}</SettingsCardChip>
            </Tag>
          ) : null}
        </>
      ) : undefined}
      onOpen={s.openable ? noop : undefined}
      actionsLabel={t("settings.plugins.grid.actionsAria", { name: s.title })}
      actions={s.actions?.map((action) => ({
        label: t(action.labelKey),
        icon: action.icon,
        destructive: action.destructive,
        onSelect: noop,
      }))}
      control={s.control ? <span data-testid={`${s.id}-control`} className="block h-5 w-9 rounded-full bg-primary" /> : undefined}
    />
  );
}

function Search({ value: initial, compact }: { value: string; compact: boolean }) {
  const { t } = useI18n();
  const [value, setValue] = React.useState(initial);
  return <SettingsCardSearch value={value} onChange={setValue} placeholder={t("settings.plugins.grid.searchPlaceholder")} compact={compact} />;
}

function Toolbar({ id, search }: { id: string; search: boolean }) {
  const { t } = useI18n();
  const [value, setValue] = React.useState("");
  return (
    <SettingsCardToolbar
      search={search ? { value, onChange: setValue, placeholder: t("settings.plugins.grid.searchPlaceholder") } : null}
      actions={<Button data-testid={`${id}-action`} variant="outline" size="sm">{t("settings.common.actions.rename")}</Button>}
    />
  );
}

function Case({ state: s }: { state: SettingsCardsState }) {
  const { t } = useI18n();
  switch (s.kind) {
    case "card":
      return <Tag id={s.id}><Card state={s} /></Tag>;
    case "pill":
      return <div style={{ display: "flex" }}><Tag id={s.id}><SettingsCardPill tone={s.tone}>{s.text}</SettingsCardPill></Tag></div>;
    case "chip":
      return <div className="typography-micro" style={{ display: "flex" }}><Tag id={s.id}><SettingsCardChip>{t("settings.plugins.grid.scope.project")}</SettingsCardChip></Tag></div>;
    case "add":
      return (
        <Tag id={s.id}>
          <SettingsAddCard
            label={t("settings.plugins.sidebar.actions.addTitle")}
            hint={s.hint ? t("settings.plugins.grid.addHint") : undefined}
            onClick={noop}
          />
        </Tag>
      );
    case "search":
      return <Tag id={s.id}><Search value={s.value} compact={s.compact} /></Tag>;
    case "toolbar":
      return <Tag id={s.id}><Toolbar id={s.id} search={s.search} /></Tag>;
    case "back":
      return <div className="flex ps-2"><Tag id={s.id}><SettingsBackButton label={t("settings.plugins.page.back")} onClick={noop} /></Tag></div>;
    case "icon":
      return <div style={{ display: "flex" }}><Tag id={s.id}><SettingsCardIcon name={s.name} /></Tag></div>;
  }
}

export function SettingsCardsFixture() {
  return (
    <I18nProvider>
      <TooltipProvider>
        <Tagger apply={tagParts} />
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {settingsCardsStates.map((state) => (
            <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
              <Case state={state} />
            </div>
          ))}
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
