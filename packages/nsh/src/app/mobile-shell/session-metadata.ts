import type { Accessor } from "nsh";

import { useUsageProviderGroups } from "@/components/usage/usageGroups";
import { nodeIdOfLocation } from "@/lib/locations/location";
import { formatQuotaResetLabel, formatQuotaResetRelative, formatQuotaWindowValueLabel } from "@/lib/quota";
import { useQuotaAutoRefresh, useQuotaScope, useQuotaStore } from "@/stores/useQuotaStore";
import { useUIStore } from "@/stores/useUIStore";

import { translate } from "../../lib/i18n";
import { memo } from "../../state/bind";
import { useHook } from "../../state/hooks/use-hook";
import { sameJson } from "../../state/same-json";
import type { MobileHeaderProps } from "../../ui/mobile-header";
import { workStatusContextUsage } from "../chat/work-status-card";

type MetadataProps = NonNullable<MobileHeaderProps["metadataProps"]>;

const FORMATTERS = {
  formatQuotaWindowValueLabel: (window, percent, mode) => formatQuotaWindowValueLabel(window, percent, translate, mode),
  formatQuotaResetLabel,
  formatQuotaResetRelative: (resetAt, now) => formatQuotaResetRelative(resetAt, { now }),
} satisfies MetadataProps;

export function mobileSessionMetadata(input: {
  sessionId: Accessor<string | null>;
  directory: Accessor<string | null>;
  open: Accessor<boolean>;
}): MetadataProps {
  const context = memo(() => {
    const usage = workStatusContextUsage();
    const reading = usage?.reading;
    return {
      limit: usage?.contextLimit ?? 0,
      fill: reading && reading.sessionId === input.sessionId() ? reading.fill : null,
    };
  }, sameJson);
  const limits = useHook(() => {
    const machine = nodeIdOfLocation(input.directory());
    useQuotaAutoRefresh(input.open(), false, machine);
    return {
      groups: useUsageProviderGroups(machine),
      displayMode: useQuotaStore((state) => state.displayMode),
      resetDisplay: useQuotaStore((state) => state.resetDisplay),
      loading: useQuotaScope(machine, (scope) => scope.isLoading),
      stale: useQuotaScope(machine, (scope) => scope.unavailable !== null),
      timeFormat: useUIStore((state) => state.timeFormatPreference),
    };
  });
  return {
    get contextLimit() { return context().limit; },
    get contextFill() { return context().fill; },
    get usageGroups() { return limits().groups; },
    get usageDisplayMode() { return limits().displayMode; },
    get resetDisplay() { return limits().resetDisplay; },
    get isUsageLoading() { return limits().loading; },
    get isUsageStale() { return limits().stale; },
    get timeFormatPreference() { return limits().timeFormat; },
    ...FORMATTERS,
  };
}
