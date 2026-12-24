import { computed, effect, signal, untracked } from "nsh";

import { openSpaceApply, pickSpaceAction, useSpaceMenuActions } from "@/components/session/spaces/spaceActionsState";
import { useOpenSpaceDomain, useSpaceJournal } from "@/components/session/spaces/spaceNetwork";
import { setupBlockedDomainsOf } from "@/lib/spaces/space-access";
import { applyRefusalOf, applySpace, branchNameOfSpace, closesChanges, useAgentWorkingInSpace } from "@/lib/spaces/space-apply";
import type { SpaceApplyRefusal } from "@/lib/spaces/space-apply";
import { isSpaceApplicable, runSpaceAction } from "@/lib/spaces/space-repair";
import { previewSpaceApply, readSpaceSetup } from "@/lib/spaces/spaces-api";
import { useSpacesStore } from "@/lib/spaces/spaces-store";
import { useUIStore } from "@/stores/useUIStore";

import { select } from "../state/bind";
import { useHook } from "../state/hooks/use-hook";
import { SpaceActionsSheet, SpaceDeleteDialog } from "./space-actions";
import { SpaceApplyDialog } from "./space-apply-dialog";
import type { ApplyPreviewRead, ApplyRefusal, SpaceApplyDialogProps } from "./space-apply-dialog";
import { describeSpaceFailure, liveSpaceStatus } from "./space-live";
import { SpaceSetupOutputDialog } from "./space-setup-output";
import type { SpaceSetupOutputDialogProps } from "./space-setup-output";

const journeyEntry = (spaceId: () => string | null) => select(useSpacesStore, (state) => {
  const id = spaceId();
  return id ? state.journey?.get(id) : undefined;
});

export function SpaceDeleteDialogHost(props: { testID?: string }) {
  const spaceId = select(useSpacesStore, (state) => state.deleteDialog);
  const unsaved = select(useSpacesStore, (state) => state.deleteUnsaved);
  const archivedNotice = select(useSpacesStore, (state) => state.archivedNotice);
  const entry = journeyEntry(spaceId);
  return (
    <SpaceDeleteDialog
      testID={props.testID}
      spaceId={spaceId()}
      name={entry()?.name ?? ""}
      unsaved={unsaved()}
      applicable={isSpaceApplicable(entry())}
      archivedNotice={archivedNotice()}
      onArchivedNoticeShown={() => useSpacesStore.getState().noteChatsArchived(null)}
      onClose={() => useSpacesStore.getState().closeDeleteDialog()}
      onConfirm={(id, options) => void runSpaceAction(id, "remove", options)}
      onApplyFirst={openSpaceApply}
    />
  );
}

export function SpaceActionsSheetHost() {
  const spaceId = select(useSpacesStore, (state) => state.actionsSheet);
  const entry = journeyEntry(spaceId);
  const menu = useHook(() => useSpaceMenuActions(spaceId() ?? ""));
  const status = liveSpaceStatus({ entry });
  return (
    <SpaceActionsSheet
      spaceId={spaceId()}
      name={entry()?.name}
      menu={menu()}
      status={status()}
      onClose={() => useSpacesStore.getState().closeActionsSheet()}
      onApply={openSpaceApply}
      onAccess={(id) => useSpacesStore.getState().openAccessDialog(id)}
      onPick={pickSpaceAction}
    />
  );
}

const shownRefusal = (refusal: SpaceApplyRefusal): ApplyRefusal =>
  refusal.kind === "other" ? { kind: "other", failureText: describeSpaceFailure(refusal.failure) } : refusal;

const apply: NonNullable<SpaceApplyDialogProps["applySpace"]> = async (spaceId, request) => {
  const result = await applySpace(spaceId, request);
  return result.kind === "refused"
    ? { kind: "refused", refusal: { ...shownRefusal(result.refusal), changesClosed: closesChanges(result.refusal) } }
    : result;
};

const start: NonNullable<SpaceApplyDialogProps["startSpace"]> = async (spaceId) => {
  await runSpaceAction(spaceId, "start");
  const after = useSpacesStore.getState().actions.get(spaceId);
  return after?.kind === "failed" && after.action === "start"
    ? { kind: "failed", failureText: describeSpaceFailure(after.failure) }
    : { kind: "started" };
};

function OpenSpaceApplyDialog(props: { spaceId: string }) {
  const entry = journeyEntry(() => props.spaceId);
  const isMobile = select(useUIStore, (state) => state.isMobile);
  const agentWorking = useHook(() => useAgentWorkingInSpace(props.spaceId));
  const read = signal<ApplyPreviewRead>({ kind: "reading" });
  const turn = signal(0);
  effect(() => {
    turn();
    const controller = new AbortController();
    untracked(() => read.set({ kind: "reading" }));
    previewSpaceApply(props.spaceId, controller.signal).then(
      (preview) => { if (!controller.signal.aborted) read.set({ kind: "read", preview }); },
      (error: Error) => { if (!controller.signal.aborted) read.set({ kind: "refused", refusal: shownRefusal(applyRefusalOf(error, null)) }); },
    );
    return () => controller.abort();
  });
  return (
    <SpaceApplyDialog
      spaceId={props.spaceId}
      name={entry()?.name ?? ""}
      isMobile={isMobile()}
      agentWorking={agentWorking()}
      gatekeeperGone={entry()?.damage === "gatekeeper_gone"}
      branchNameOfSpace={branchNameOfSpace(entry()?.name ?? "")}
      previewRead={read()}
      applySpace={apply}
      startSpace={start}
      reloadPreview={() => turn.update((value) => value + 1)}
      onClose={() => useSpacesStore.getState().closeApplyDialog()}
    />
  );
}

export function SpaceApplyDialogHost() {
  const spaceId = select(useSpacesStore, (state) => state.applyDialog);
  const open = computed(() => {
    const id = spaceId();
    return id ? [id] : [];
  });
  return <Each of={open()} key={(id) => id}>{(id) => <OpenSpaceApplyDialog spaceId={id()} />}</Each>;
}

type SetupDomains = Pick<SpaceSetupOutputDialogProps, "blockedDomains" | "domainAccess">;

function SetupBlockedDomains(props: { spaceId: string; span: Parameters<typeof setupBlockedDomainsOf>[1]; onChange: (access: SetupDomains) => void }) {
  const network = useHook(() => ({ journal: useSpaceJournal(props.spaceId, true), domains: useOpenSpaceDomain(props.spaceId) }));
  effect(() => {
    const { journal, domains } = network();
    const blockedDomains = journal.state.kind === "ready" ? setupBlockedDomainsOf(journal.state.journal.records, props.span) : [];
    untracked(() => props.onChange({ blockedDomains, domainAccess: domains }));
  });
  effect(() => () => props.onChange({}));
  return null;
}

export function SpaceSetupOutputDialogHost() {
  const spaceId = select(useSpacesStore, (state) => state.setupOutputDialog);
  const entry = journeyEntry(spaceId);
  const read = signal<NonNullable<SpaceSetupOutputDialogProps["outputRead"]>>({ kind: "reading" });
  const failedAt = computed(() => {
    const setup = entry()?.setup;
    return setup?.state === "failed" ? `${setup.index}:${setup.command}` : null;
  });
  effect(() => {
    const id = spaceId();
    failedAt();
    if (!id) return;
    const controller = new AbortController();
    untracked(() => read.set({ kind: "reading" }));
    readSpaceSetup(id, controller.signal).then(
      (answer) => { if (!controller.signal.aborted) read.set({ kind: "read", answer }); },
      (error: Error) => { if (!controller.signal.aborted) read.set({ kind: "failed", reason: describeSpaceFailure(error) }); },
    );
    return () => controller.abort();
  });
  const failed = computed(() => {
    const current = read();
    const setup = current.kind === "read" ? current.answer.setup : null;
    const space = entry();
    return setup?.state === "failed" && space?.state === "running" && space.network?.mode === "allowlist" ? setup : null;
  });
  const runs = computed(() => {
    const id = spaceId();
    const setup = failed();
    return id && setup ? [{ id, setup, key: `${id}:${failedAt()}` }] : [];
  });
  const access = signal<SetupDomains>({});
  return (
    <>
      <Each of={runs()} key={(run) => run.key}>
        {(run) => <SetupBlockedDomains spaceId={run().id} span={run().setup} onChange={(next) => access.set(next)} />}
      </Each>
      <SpaceSetupOutputDialog
        spaceId={spaceId()}
        entry={entry()}
        outputRead={read()}
        blockedDomains={access().blockedDomains}
        domainAccess={access().domainAccess}
        closeSetupOutputDialog={() => useSpacesStore.getState().closeSetupOutputDialog()}
        runSpaceAction={(id, action) => void runSpaceAction(id, action)}
      />
    </>
  );
}

export function SpaceDialogHosts() {
  const enabled = select(useUIStore, (state) => state.isolatedSpacesEnabled);
  return (
    <If when={enabled()}>
      <SpaceActionsSheetHost />
      <SpaceApplyDialogHost />
      <SpaceDeleteDialogHost testID="space-delete" />
      <SpaceSetupOutputDialogHost />
    </If>
  );
}
