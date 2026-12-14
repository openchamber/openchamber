import { t } from "../lib/i18n";
import { SettingsCheckboxRow } from "./settings-section";

export type ProviderAccountSwitchToggleProps = {
  providerId: string;
  directory: string | null;
  accountCount: number;
  borrows: boolean;
  enabled?: boolean | null;
  pending?: boolean;
  error?: boolean;
  onEnabledChange?: (checked: boolean) => void;
  testID?: string;
};

export function ProviderAccountSwitchToggle(props: ProviderAccountSwitchToggleProps) {
  const canSwitch = () => props.accountCount > 1;
  const enabled = () => props.enabled ?? null;
  const disabled = () => !canSwitch() || props.pending === true || enabled() === null;
  const label = () => t(props.borrows
    ? "settings.providers.accounts.borrowOnLimit"
    : "settings.providers.accounts.switchOnLimit");
  const description = () => {
    if (props.error) {
      return t(enabled() === null ? "common.unavailable" : "settings.common.status.saveFailed");
    }
    return canSwitch() ? undefined : t("settings.providers.accounts.switchOnLimitNeedsAccounts");
  };

  return (
    <SettingsCheckboxRow
      testID={props.testID}
      checked={canSwitch() && enabled() === true}
      disabled={disabled()}
      onChange={(checked: boolean) => {
        if (!disabled()) props.onEnabledChange?.(checked);
      }}
      label={label()}
      ariaLabel={label()}
      info={t(props.borrows
        ? "settings.providers.accounts.borrowOnLimitInfo"
        : "settings.providers.accounts.switchOnLimitInfo")}
      description={description()}
    />
  );
}
