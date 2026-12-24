import { formatQuotaResetDuration, formatQuotaResetLabel, formatQuotaWindowValueLabel, formatWindowLabel } from "@/lib/quota";

import { translate } from "../../lib/i18n";
import type { TimeFormatPreference } from "../../lib/timeFormat";
import type { UsagePageProps } from "../../ui/usage-page";

type UsageDisplay = NonNullable<UsagePageProps["display"]>;

export function usageDisplay(choice: Pick<UsageDisplay, "displayMode" | "resetDisplay">, timeFormat: TimeFormatPreference): UsageDisplay {
  return {
    displayMode: choice.displayMode,
    resetDisplay: choice.resetDisplay,
    format: {
      valueLabel: (window, percent, mode) => formatQuotaWindowValueLabel(window, percent, translate, mode),
      resetLabel: (resetAt, fallback, providerId) => formatQuotaResetLabel(resetAt, fallback, timeFormat, providerId),
      resetDuration: (resetAt, now) => formatQuotaResetDuration(resetAt, { now }),
      windowLabel: formatWindowLabel,
    },
  };
}
