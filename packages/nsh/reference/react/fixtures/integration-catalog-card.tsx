import { useState } from "react";

import { Icon } from "@/components/icon/Icon";
import { IntegrationCatalogCard } from "@/components/sections/integrations/IntegrationCatalogCard";
import { Button } from "@/components/ui/button";
import { I18nProvider, useI18n } from "@/lib/i18n";

import {
  integrationCatalogCardRtlCopy,
  integrationCatalogCardStates,
  integrationCatalogCardStatusKeys,
} from "../../../src/ui/integration-catalog-card.states";
import type { IntegrationCatalogCardState } from "../../../src/ui/integration-catalog-card.states";
import { Tagger } from "./tag";

function tagCards(root: HTMLElement) {
  for (const { id } of integrationCatalogCardStates) {
    const frame = root.querySelector(`[data-testid="${id}-frame"]`);
    const trigger = frame?.querySelector("button[aria-expanded]");
    const tile = trigger?.parentElement;
    const panel = trigger?.nextElementSibling;
    const logo = trigger?.firstElementChild;
    const labels = logo?.nextElementSibling;
    const description = labels?.lastElementChild;

    tile?.setAttribute("data-testid", id);
    trigger?.setAttribute("data-testid", `${id}-trigger`);
    logo?.setAttribute("data-testid", `${id}-logo`);
    labels?.firstElementChild?.setAttribute("data-testid", `${id}-name`);
    if (description?.getClientRects().length) description.setAttribute("data-testid", `${id}-description`);
    trigger?.querySelector(':scope > [aria-live="polite"]')?.setAttribute("data-testid", `${id}-status`);
    trigger?.querySelector(":scope > svg")?.setAttribute("data-testid", `${id}-chevron`);
    panel?.setAttribute("data-testid", `${id}-panel`);
  }
}

function CardFixture({ state }: { state: IntegrationCatalogCardState }) {
  const { id, width, inset, direction, props, badge, action } = state;
  const { t } = useI18n();
  const [open, setOpen] = useState(props.open);
  const [tone, setTone] = useState(props.statusTone);
  const description = direction === "rtl"
    ? integrationCatalogCardRtlCopy.description
    : t("settings.sourceControl.provider.description.pullRequest", { provider: props.name });
  const status = direction === "rtl" ? integrationCatalogCardRtlCopy.status : t(integrationCatalogCardStatusKeys[tone]);

  return (
    <div data-testid={`${id}-frame`} dir={direction} style={{ width, containerType: "inline-size" }}>
      <div style={{ paddingInline: inset }}>
        <IntegrationCatalogCard
          {...props}
          logo={<Icon name="github-fill" className="size-5 text-foreground" />}
          description={description}
          status={status}
          statusTone={tone}
          badges={badge ? (
            <span data-testid={`${id}-badge`} className="shrink-0 text-xs text-muted-foreground">
              {t("integrationsCatalog.status.beta")}
            </span>
          ) : null}
          open={open}
          onOpenChange={setOpen}
        >
          {action ? (
            <div>
              <Button data-testid={`${id}-action`} type="button" size="sm" variant="outline" disabled={action === "disabled"} onClick={() => setTone("success")}>
                {t("settings.integrations.tracker.actions.connect")}
              </Button>
            </div>
          ) : null}
        </IntegrationCatalogCard>
      </div>
    </div>
  );
}

export function IntegrationCatalogCardFixture() {
  return (
    <I18nProvider>
      <div className="flex w-fit flex-col items-start gap-3 bg-background p-4 text-foreground">
        {integrationCatalogCardStates.map((state) => <CardFixture key={state.id} state={state} />)}
      </div>
      <Tagger apply={tagCards} />
    </I18nProvider>
  );
}
