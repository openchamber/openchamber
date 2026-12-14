import { host, platform, signal, View } from "nsh";

import { currentIntlLocale, direction, locale, showLocale, t } from "../../src/lib/i18n";
import { dateToLocaleString } from "../../src/lib/i18n/intl";
import { Button } from "../../src/ui/button";
import { Toaster } from "../../src/ui/sonner";
import { UsageLimitResetButton } from "../../src/ui/usage-limit-reset-button";
import type { LimitResetSpendResult } from "../../src/ui/usage-limit-reset-button";
import { RESET_ERROR, RESET_UNCONFIRMED, RESET_UNIT, usageLimitResetButtonStates } from "../../src/ui/usage-limit-reset-button.states";
import { probe } from "../probe";

export function UsageLimitResetButtonFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const isVSCode = signal(false);
  const releaseRequest = signal<(() => void) | null>(null);
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background px-16 py-20 text-foreground" style={{ direction: direction() }}>
      {usageLimitResetButtonStates.map(({ id, width, direction: rowDirection, props, outcome }) => (
        <View testID={`${id}-frame`} class="items-start" style={{ width, direction: rowDirection }}>
          <UsageLimitResetButton
            {...props}
            testID={id}
            isVSCode={isVSCode()}
            until={props.reset.expiresAt ? dateToLocaleString(props.reset.expiresAt, currentIntlLocale(), {
              month: "short", day: "numeric", weekday: "short", hour: "numeric", minute: "2-digit", hour12: false,
            }) : undefined}
            spendLimitReset={async (providerId, reset, account, machine): Promise<LimitResetSpendResult> => {
              probe(`${id}:spend:${JSON.stringify([providerId, reset, account, machine])}`)();
              if (outcome === "pending") await new Promise<void>((resolve) => releaseRequest.set(resolve));
              if (outcome === "failed") return { status: "failed", description: RESET_ERROR };
              if (outcome === "unconfirmed") return { status: "unconfirmed", description: RESET_UNCONFIRMED };
              return { status: "used" };
            }}
            fetchProviderQuota={async (providerId, invalidate, machine) => {
              probe(`${id}:refresh:${JSON.stringify([providerId, invalidate, machine])}`)();
              return true;
            }}
            onSettled={async () => probe(`${id}:settled`)()}
          />
        </View>
      ))}
      <Button testID={`${RESET_UNIT}-${locale() === "ar" ? "language-ready" : "language"}`} size="sm" label={t("common.language.arabic")} onPress={() => void showLocale("ar")} />
      <Button testID={`${RESET_UNIT}-vscode`} size="sm" label="VS Code" onPress={() => isVSCode.set(true)} />
      {releaseRequest() ? (
        <Button testID={`${RESET_UNIT}-release`} size="sm" label={t("dialog.common.actions.close")} onPress={() => {
          const release = releaseRequest();
          releaseRequest.set(null);
          release?.();
        }} />
      ) : null}
      <Toaster rtl={direction() === "rtl"} closeLabel={t("dialog.common.actions.close")} testIDs={{ "toast-1": `${RESET_UNIT}-toast` }} />
    </View>
  );
}
