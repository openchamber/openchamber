import { signal, View } from "nsh";

import { showLocale, t } from "../../src/lib/i18n";
import { Toaster } from "../../src/ui/sonner";
import { toasterOf } from "../../src/ui/toast";
import { UsageGiftResetButton } from "../../src/ui/usage-gift-reset-button";
import {
  GIFT_RESET_FIXTURE_ERROR, GIFT_RESET_FIXTURE_FRAME, GIFT_RESET_FIXTURE_LOCALE, usageGiftResetButtonStates,
} from "../../src/ui/usage-gift-reset-button.states";
import { probe } from "../probe";

export function UsageGiftResetButtonFixture() {
  const ready = signal(false);
  void showLocale(GIFT_RESET_FIXTURE_LOCALE).then(ready.set);
  const toaster = toasterOf();

  return () => (
    <View testID="fixture" class="self-start items-start bg-background text-foreground antialiased" style={GIFT_RESET_FIXTURE_FRAME}>
      {ready() ? usageGiftResetButtonStates.map((state) => (
        <View testID={`${state.id}-frame`} class="items-start" style={{ width: state.width, direction: state.direction }}>
          <UsageGiftResetButton
            testID={state.id}
            {...state.props}
            pending={state.pending}
            defaultTooltipOpen={state.tooltipOpen}
            activateGiftReset={async (providerId, recordId, resetType, grantType, options) => {
              probe(`activate:${providerId}:${recordId}:${resetType}:${grantType}:${options?.machine}`)();
              if (state.outcome === "hold") await new Promise<void>(() => {});
              if (state.outcome === "error") throw new Error(GIFT_RESET_FIXTURE_ERROR);
            }}
            fetchProviderQuota={async (providerId, invalidate, machine) => {
              probe(`refresh:${providerId}:${invalidate}:${machine}`)();
              return true;
            }}
          />
        </View>
      )) : null}
      {ready() ? <Toaster rtl closeLabel={t("dialog.common.actions.close")} testIDs={Object.fromEntries(
        Object.values(toaster.contents()).map(({ id, kind }) => [id, `usage-gift-reset-button-toast-${kind}`]),
      )} /> : null}
    </View>
  );
}
