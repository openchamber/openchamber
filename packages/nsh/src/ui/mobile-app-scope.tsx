import { cleanup, context, effect, untracked } from "nsh";
import type { Accessor, JSX } from "nsh";
import type { MobileAppActions } from "@/apps/MobileAppScope";

import { provide, provideToEveryHook } from "../state/hooks/use-hook";
import { DedicatedMobileAppContext } from "../state/mobile-app-context";

export type { MobileAppActions };

export type MobileAppScopeProps = {
  actions: MobileAppActions;
  children: JSX.Element;
  mountTrackerItemRequests?: (actions: Accessor<MobileAppActions>) => void | (() => void);
};

const MobileAppActionsContext = context<Accessor<MobileAppActions | null>>(() => null);

let shell: Accessor<MobileAppActions> | null = null;
provideToEveryHook(provide(DedicatedMobileAppContext, () => shell?.() ?? null));

export function useMobileAppActions() {
  return MobileAppActionsContext();
}

export function MobileAppScope(props: MobileAppScopeProps) {
  const actions = () => props.actions;
  shell = actions;
  cleanup(() => { if (shell === actions) shell = null; });
  effect(() => {
    const mount = props.mountTrackerItemRequests;
    return mount && untracked(() => mount(actions));
  });
  return <MobileAppActionsContext.Provider value={actions}>{props.children}</MobileAppActionsContext.Provider>;
}
