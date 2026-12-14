import { useState } from "react";

import { SettingsSplitStage } from "@/components/views/SettingsSplitStage";
import { I18nProvider, useI18n } from "@/lib/i18n";

import {
  settingsSplitStageError, settingsSplitStageRows, settingsSplitStageTranslatedText,
} from "../../../src/ui/settings-split-stage.states";
import type { SettingsSplitStageState } from "../../../src/ui/settings-split-stage.states";
import { Tag } from "./tag";

function BrokenPane(): never {
  throw new Error(settingsSplitStageError);
}

function PaneText({ testID, text }: { testID?: string; text: string }) {
  return <div data-testid={testID} className="px-3 py-1 text-start text-[14px] leading-5">{text}</div>;
}

function StageButton({ testID, label, onClick }: { testID: string; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      data-testid={testID}
      className="flex h-10 w-full items-center justify-center bg-muted text-[14px] leading-5 hover:bg-interactive-hover focus-visible:bg-interactive-hover"
      onClick={onClick}
    >
      {label}
    </button>
  );
}

function StageFrame({ state }: { state: SettingsSplitStageState }) {
  const { id, width, height = 100, direction = "ltr", props } = state;
  const { t } = useI18n();
  const [detail, setDetail] = useState(false);
  const sidebar = () => {
    switch (props.sidebar) {
      case "item":
        return (
          <div className="h-36">
            <StageButton testID={`${id}-open`} label={t("settings.page.skills.title")} onClick={() => setDetail(true)} />
          </div>
        );
      case "error":
        return <BrokenPane />;
      case "translated":
        return <PaneText testID={`${id}-list`} text={settingsSplitStageTranslatedText} />;
      case "text":
        return <PaneText testID={props.showSidebar ? `${id}-list` : undefined} text={t("settings.page.agents.title")} />;
    }
  };
  const content = () => {
    if (detail) {
      return <StageButton testID={`${id}-back`} label={t("settings.view.actions.back")} onClick={() => setDetail(false)} />;
    }
    switch (props.content) {
      case "error":
        return <BrokenPane />;
      case "long":
        return <PaneText testID={`${id}-page`} text={t("settings.skills.page.field.descriptionHint")} />;
      case "text":
        return <PaneText testID={`${id}-page`} text={t("settings.page.commands.title")} />;
      default:
        return props.content;
    }
  };
  return (
    <div data-testid={`${id}-frame`} dir={direction} className="flex flex-col" style={{ width, height }}>
      <Tag id={id}>
        <SettingsSplitStage showSidebar={props.showSidebar && !detail} sidebar={sidebar()} content={content()} />
      </Tag>
    </div>
  );
}

export function SettingsSplitStageFixture() {
  return (
    <I18nProvider>
      <div className="flex flex-col items-start gap-3 bg-background p-4 text-foreground antialiased">
        {settingsSplitStageRows.map((row) => (
          <div key={row[0].id} className="flex gap-3">
            {row.map((state) => <StageFrame key={state.id} state={state} />)}
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}
