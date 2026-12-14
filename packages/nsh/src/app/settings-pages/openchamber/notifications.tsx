import { platform } from "nsh";
import type { Accessor } from "nsh";

import { usePushDeliveryLocalOnly } from "@/hooks/usePushDeliveryLocalOnly";
import { useJevBlockedByEnterprise } from "@/stores/useEnterprisePolicyStore";

import { useHook } from "../../../state/hooks/use-hook";
import type { OpenChamberChildSettings } from "../../../ui/open-chamber-page";

const phone = () => platform.idiom === "phone" || platform.idiom === "pad";

export function notificationsData(): Accessor<OpenChamberChildSettings> {
  const native = phone();
  const jevBlocked = useHook(() => useJevBlockedByEnterprise());
  const pushLocalOnly = useHook(() => usePushDeliveryLocalOnly(native));
  return () => ({
    notifications: {
      runtime: native ? "native" : "desktop",
      jevBlocked: jevBlocked(),
      pushLocalOnly: native ? pushLocalOnly() : null,
    },
  });
}
