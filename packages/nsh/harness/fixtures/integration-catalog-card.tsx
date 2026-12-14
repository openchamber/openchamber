import { signal, Text, View } from "nsh";

import { t } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { Icon } from "../../src/ui/icon";
import { IntegrationCatalogCard } from "../../src/ui/integration-catalog-card";
import {
  integrationCatalogCardRtlCopy,
  integrationCatalogCardStates,
  integrationCatalogCardStatusKeys,
} from "../../src/ui/integration-catalog-card.states";
import type { IntegrationCatalogCardState } from "../../src/ui/integration-catalog-card.states";
import { probe } from "../probe";

function CardFixture({ state }: { state: IntegrationCatalogCardState }) {
  const { id, width, inset, direction, props, badge, action } = state;
  const open = signal(props.open);
  const tone = signal(props.statusTone);
  const description = () => direction === "rtl"
    ? integrationCatalogCardRtlCopy.description
    : t("settings.sourceControl.provider.description.pullRequest", { provider: props.name });
  const status = () => direction === "rtl"
    ? integrationCatalogCardRtlCopy.status
    : t(integrationCatalogCardStatusKeys[tone()]);
  const badgeText = () => t("integrationsCatalog.status.beta");
  const recordOpen = probe(`${id}:open`);
  const recordClose = probe(`${id}:close`);

  return (
    <View testID={`${id}-frame`} style={{ width, direction, paddingHorizontal: inset }}>
      <IntegrationCatalogCard
        {...props}
        testID={id}
        logo={<Icon name="github-fill" class="size-5 text-foreground" />}
        description={description()}
        containerWidth={inset === undefined ? undefined : width}
        status={status()}
        statusTone={tone()}
        badges={badge ? <Text testID={`${id}-badge`} class="shrink-0 text-[12px] leading-[16px] text-muted-foreground">{badgeText()}</Text> : null}
        accessibilityLabel={badge ? [props.name, description(), badgeText(), status()].join(" ") : undefined}
        open={open()}
        onOpenChange={(next) => {
          if (next) recordOpen();
          else recordClose();
          open.set(next);
        }}
      >
        {action ? (
          <View class="items-start">
            <Button
              testID={`${id}-action`}
              size="sm"
              variant="outline"
              disabled={action === "disabled"}
              label={t("settings.integrations.tracker.actions.connect")}
              onPress={() => { probe(`${id}:connect`)(); tone.set("success"); }}
            />
          </View>
        ) : null}
      </IntegrationCatalogCard>
    </View>
  );
}

export function IntegrationCatalogCardFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {integrationCatalogCardStates.map((state) => <CardFixture state={state} />)}
    </View>
  );
}
