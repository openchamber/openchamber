import { useGuestScopeSync } from "@/hooks/useGuestScopeSync";
import { useMachineGuestsSync } from "@/lib/guests/machine-store";

import { useHook } from "../../state/hooks/use-hook";

export function syncGuestScope(): void {
  useHook(() => {
    useGuestScopeSync();
    useMachineGuestsSync();
  });
}
