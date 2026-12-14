import { context, effect, untracked } from "nsh";
import type { Accessor, JSX } from "nsh";
import type { MobileAppActions } from "@/apps/MobileAppScope";

export type { MobileAppActions };

export type MobileAppScopeProps = {
  actions: MobileAppActions;
  children: JSX.Element;
  mountTrackerItemRequests?: (actions: Accessor<MobileAppActions>) => void | (() => void);
};

const MobileAppActionsContext = context<Accessor<MobileAppActions | null>>(() => null);

export function useMobileAppActions() {
  return MobileAppActionsContext();
}

export function MobileAppScope(props: MobileAppScopeProps) {
  const actions = () => props.actions;
  effect(() => {
    const mount = props.mountTrackerItemRequests;
    return mount && untracked(() => mount(actions));
  });
  return <MobileAppActionsContext.Provider value={actions}>{props.children}</MobileAppActionsContext.Provider>;
}
