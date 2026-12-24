import { computed } from "nsh";
import type { Accessor } from "nsh";

import { failureOfError, spaceFailureText } from "@/components/session/spaces/spaceFailureText";
import { SPACE_LOGIN_NAMES } from "@/lib/spaces/model-access";
import { spaceAccessNoticeOf } from "@/lib/spaces/space-access";
import { runSpaceAction, spaceConditionOf } from "@/lib/spaces/space-repair";
import { providerGrantOf } from "@/lib/spaces/spaces-api";
import type { SpaceEntry, SpaceFailure } from "@/lib/spaces/spaces-api";
import { useSpacesStore } from "@/lib/spaces/spaces-store";
import { useConfigStore } from "@/stores/useConfigStore";

import { translate } from "../lib/i18n";
import { select } from "../state/bind";
import type { SpaceStatusLinesProps } from "./space-status";

export type SpaceFailureParams = { machine?: string; name?: string };
export type DescribeSpaceFailure = (failure: SpaceFailure | Error, params?: SpaceFailureParams) => string;
export type LiveSpaceStatus = Omit<SpaceStatusLinesProps, "spaceId" | "className" | "hideStopped">;

export const describeSpaceFailure: DescribeSpaceFailure = (failure, params) =>
  spaceFailureText(translate, failure instanceof Error ? failureOfError(failure) : failure, params);

export function liveSpaceStatus(input: {
  entry: () => SpaceEntry | undefined;
  describe?: () => DescribeSpaceFailure | undefined;
  testID?: () => string | undefined;
}): Accessor<LiveSpaceStatus> {
  const marks = select(useSpacesStore, (state) => state.spaces);
  const actions = select(useSpacesStore, (state) => state.actions);
  const catalog = select(useConfigStore, (state) => state.providers);
  return computed(() => {
    const entry = input.entry();
    const testID = input.testID?.();
    if (!entry) return { testID };
    const describe = input.describe?.() ?? describeSpaceFailure;
    const mark = marks().get(entry.id);
    const action = actions().get(entry.id);
    const nameOf = (provider: string) => SPACE_LOGIN_NAMES.get(provider) ?? catalog().find(({ id }) => id === provider)?.name ?? provider;
    return {
      testID,
      entry,
      mark,
      action,
      spaceCondition: spaceConditionOf(entry, mark, action),
      spaceAccessNotice: spaceAccessNoticeOf(entry),
      providerGrants: new Map(entry.grants.flatMap((grant) => "provider" in grant ? [[grant.provider, providerGrantOf(entry.grants, grant.provider)] as const] : [])),
      spaceFailureText: {
        creation: entry.failure ? describe(entry.failure) : undefined,
        action: action?.kind === "failed" ? describe(action.failure) : undefined,
        access: entry.accessFailures.map((failure) => describe(failure, { name: nameOf(failure.provider) })),
      },
      runSpaceAction: (spaceId, next) => void runSpaceAction(spaceId, next),
      openDeleteDialog: (spaceId) => useSpacesStore.getState().openDeleteDialog(spaceId),
      openAccessDialog: (spaceId, providerId) => useSpacesStore.getState().openAccessDialog(spaceId, providerId),
      openSetupOutputDialog: (spaceId) => useSpacesStore.getState().openSetupOutputDialog(spaceId),
    };
  });
}
