import { computed } from "nsh";

import { failureOfError, spaceFailureText } from "@/components/session/spaces/spaceFailureText";
import {
  defaultKeySource,
  isAccessChoiceComplete,
  modelGrantOf,
  usableHostLoginOf,
  useSpaceHostLogins,
  useSpaceModelProviders,
} from "@/components/session/spaces/spaceModelKeys";
import { useOpenSpaceDomain, useSpaceJournal } from "@/components/session/spaces/spaceNetwork";
import { SPACE_LOGIN_ONLY_PROVIDERS } from "@/lib/spaces/model-access";
import { blockedAttemptsOf, isDomainName, providerAccessOf } from "@/lib/spaces/space-access";
import { grantSpaceAccess, providerGrantOf, type SpaceEntry, type SpaceFailure } from "@/lib/spaces/spaces-api";
import { runSpaceAction, spaceMenuActionsOf } from "@/lib/spaces/space-repair";
import { refreshSpacesJourney, useSpacesStore } from "@/lib/spaces/spaces-store";
import { useUIStore } from "@/stores/useUIStore";

import { translate } from "../../lib/i18n";
import { select } from "../../state/bind";
import { useHook } from "../../state/hooks/use-hook";
import { SpaceAccessDialog } from "../../ui/space-access-dialog";
import type { SpaceAccessDialogProps, SpaceAccessHelpers } from "../../ui/space-access-dialog";

type AccessTarget = NonNullable<SpaceAccessDialogProps["target"]>;

const HELPERS: SpaceAccessHelpers = {
  providerAccessOf,
  blockedAttemptsOf,
  isDomainName,
  providerGrantOf,
  usableHostLoginOf,
  defaultKeySource,
  isAccessChoiceComplete,
  modelGrantOf,
};

const failureText = (failure: SpaceFailure, params?: { name: string }) => spaceFailureText(translate, failure, params);

function OpenSpaceAccessDialog(props: { target: AccessTarget; entry: SpaceEntry | undefined; isMobile: boolean }) {
  const data = useHook(() => {
    const entry = props.entry;
    const hostLogins = useSpaceHostLogins(entry !== undefined);
    const loginOnly = entry === undefined
      ? []
      : SPACE_LOGIN_ONLY_PROVIDERS.filter((id) => hostLogins.logins?.has(id) || entry.grants.some((grant) => grant.kind === "login" && grant.provider === id));
    const providers = useSpaceModelProviders(entry?.projectDirectory, loginOnly);
    const journal = useSpaceJournal(entry?.id ?? "", entry !== undefined && entry.state === "running");
    const domains = useOpenSpaceDomain(entry?.id ?? "");
    return { hostLogins, providers, journal, domains };
  });
  const actions = select(useSpacesStore, (state) => state.actions);
  const journey = select(useSpacesStore, (state) => state.journey);
  const startAction = computed(() => (props.entry ? actions().get(props.entry.id) : undefined));
  const canStart = computed(() => spaceMenuActionsOf(props.entry ? journey()?.get(props.entry.id) : undefined).includes("start"));
  const close = () => useSpacesStore.getState().closeAccessDialog();
  const refreshJourney = async () => {
    const spaceId = props.target.spaceId;
    await refreshSpacesJourney();
    return useSpacesStore.getState().journey?.has(spaceId) === true;
  };
  const onStart = () => {
    if (props.entry) void runSpaceAction(props.entry.id, "start");
  };
  const grantAccess: NonNullable<SpaceAccessDialogProps["grantAccess"]> = async (spaceId, request) => {
    const grant = await grantSpaceAccess(spaceId, request);
    useSpacesStore.getState().noteGrantGiven(spaceId, grant);
    await refreshSpacesJourney().catch(() => undefined);
    return grant;
  };
  return (
    <SpaceAccessDialog
      isMobile={props.isMobile}
      target={props.target}
      entry={props.entry}
      onClose={close}
      refreshJourney={refreshJourney}
      failureText={failureText}
      failureOf={failureOfError}
      hostLogins={data().hostLogins}
      providers={data().providers}
      journal={data().journal}
      domains={data().domains}
      startAction={startAction()}
      canStart={canStart()}
      onStart={onStart}
      grantAccess={grantAccess}
      helpers={HELPERS}
    />
  );
}

export function SpaceAccessDialogHost() {
  const target = select(useSpacesStore, (state) => state.accessDialog);
  const journey = select(useSpacesStore, (state) => state.journey);
  const isMobile = select(useUIStore, (state) => state.isMobile);
  const targets = computed(() => {
    const current = target();
    return current ? [current] : [];
  });
  return (
    <Each of={targets()} key={(current) => current.spaceId}>
      {(current) => (
        <OpenSpaceAccessDialog
          target={current()}
          entry={journey()?.get(current().spaceId)}
          isMobile={isMobile()}
        />
      )}
    </Each>
  );
}
