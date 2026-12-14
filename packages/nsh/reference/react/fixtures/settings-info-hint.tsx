import { useState } from "react";

import { SettingsInfoHint } from "@/components/sections/shared/SettingsInfoHint";
import { Button } from "@/components/ui/button";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider, useI18n, type I18nKey } from "@/lib/i18n";

import { settingsInfoHintCases, settingsInfoHintControls } from "../../../src/ui/settings-info-hint.states";
import { PortalsInFixture } from "./portals";
import { Tagger } from "./tag";

type HintCase = {
  id: string;
  labelKey: I18nKey;
  contentKey: I18nKey;
  triggerClass?: string;
  contentClass?: string;
  optional?: boolean;
};

function tagHints(root: HTMLElement) {
  for (const { id } of settingsInfoHintCases) {
    const trigger = root.querySelector(`[data-testid="${id}"] > button`);
    trigger?.setAttribute("data-testid", `${id}-trigger`);
    trigger?.querySelector("svg")?.setAttribute("data-testid", `${id}-icon`);

    root.querySelector(`[data-testid="${id}-text"]`)
      ?.closest('[data-slot="tooltip-content"]')
      ?.setAttribute("data-testid", `${id}-popup`);
  }
}

function HintRow({ hint, show }: { hint: HintCase; show: boolean }) {
  const { t } = useI18n();
  return (
    <div data-testid={hint.id} className="flex items-center gap-2 typography-meta text-muted-foreground">
      <span data-testid={`${hint.id}-label`}>{t(hint.labelKey)}</span>
      {show ? (
        <SettingsInfoHint className={hint.triggerClass} contentClassName={hint.contentClass}>
          <span data-testid={`${hint.id}-text`}>{t(hint.contentKey)}</span>
        </SettingsInfoHint>
      ) : null}
    </div>
  );
}

function SettingsInfoHintExamples() {
  const { t } = useI18n();
  const [showOptional, setShowOptional] = useState(true);
  const [defaultHint, ...otherHints] = settingsInfoHintCases;
  const remainingHints: readonly HintCase[] = otherHints;

  return (
    <div style={{ display: "grid", justifyItems: "start", gap: 48, padding: "72px 112px 96px", width: 520 }}>
      <HintRow hint={defaultHint} show />
      <Button variant="ghost" size="xs" data-testid={settingsInfoHintControls.outside}>
        {t("gitView.common.done")}
      </Button>
      {remainingHints.map((hint) => (
        <HintRow key={hint.id} hint={hint} show={!hint.optional || showOptional} />
      ))}
      <Button
        variant="chip"
        size="xs"
        data-testid={settingsInfoHintControls.toggle}
        aria-pressed={showOptional}
        onClick={() => setShowOptional((shown) => !shown)}
      >
        {t("chat.permissionCard.showDetails")}
      </Button>
    </div>
  );
}

export function SettingsInfoHintFixture() {
  return (
    <I18nProvider>
      <TooltipProvider delayDuration={300} skipDelayDuration={150}>
        <PortalsInFixture />
        <Tagger apply={tagHints} />
        <SettingsInfoHintExamples />
      </TooltipProvider>
    </I18nProvider>
  );
}
