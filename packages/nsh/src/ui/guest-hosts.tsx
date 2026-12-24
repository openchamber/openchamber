import type { ActionResultPayload, GuestActionItem, GuestItem, GuestModelRef, HostActionMessage } from "@openchamber/sdk";
import { effect, View } from "nsh";

import { useGuestDialogStore } from "@/lib/guests/dialog-store";
import { setGuestScopePaths } from "@/lib/guests/folders";
import { useGuestActionHostStore } from "@/lib/guests/run-action";
import { useGuestResolveHostStore } from "@/lib/guests/run-command";
import { pluginModeFromId } from "@/lib/surfaces/modes";

import { select } from "../state/bind";
import { GuestAttachDialog } from "./guest-attach-dialog";
import { GuestModelPicker } from "./guest-model-picker";
import { GuestPageLeaveDialog } from "./guest-page-leave-dialog";
import { PluginPane } from "./plugin-pane";

type BackgroundAction = {
  id: string;
  guestId: string;
  item: GuestActionItem;
  isActive: () => boolean;
  takeMessage: () => HostActionMessage | null;
  complete: (outcome: ActionResultPayload | { ok: false; reason: "timeout" | "unavailable" }) => void;
};

type ModelPickRequest = {
  guestId: string;
  directory: string | null;
  current: GuestModelRef | null;
  settle: (model: GuestModelRef | null) => void;
};

export type GuestHostsProps = {
  scopePaths?: readonly string[];
  dialogRequest?: { guestId: string; item: GuestItem } | null;
  closeDialog?: () => void;
  actionRequests?: readonly BackgroundAction[];
  resolveGuestId?: string | null;
  modelPickRequest?: ModelPickRequest | null;
  modelPickLoadFailed?: boolean;
  modelPicker?: Omit<Parameters<typeof GuestModelPicker>[0], "request" | "loadFailed">;
  attachment?: Omit<Parameters<typeof GuestAttachDialog>[0], "guestId" | "item" | "onOpenChange">;
};

const OFFSCREEN = "pointer-events-none fixed top-0 -inset-s-[9999px] h-px w-px overflow-hidden";

function GuestActionSurfaces(props: Pick<GuestHostsProps, "actionRequests" | "dialogRequest" | "closeDialog" | "attachment">) {
  return (
    <>
      <Each of={props.actionRequests ?? []} key={(request) => request.id}>
        {(request) => (
          <View testID={`guest-hosts-action-${request().id}`} accessibilityElementsHidden disabled focusable={false} class={OFFSCREEN}>
            <PluginPane mode={pluginModeFromId(request().guestId)} surface="background" headless backgroundAction={request()} />
          </View>
        )}
      </Each>
      <If when={props.dialogRequest}>
        {(request) => (
          <GuestAttachDialog
            {...props.attachment}
            guestId={request().guestId}
            item={request().item}
            onOpenChange={(open: boolean) => {
              if (!open) props.closeDialog?.();
            }}
          />
        )}
      </If>
    </>
  );
}

export function GuestActionHosts() {
  const actions = select(useGuestActionHostStore, (state) => state.requests);
  const dialog = select(useGuestDialogStore, (state) => state.request);
  const resolving = select(useGuestResolveHostStore, (state) => state.guestId);
  return (
    <>
      <GuestActionSurfaces
        actionRequests={actions()}
        dialogRequest={dialog()}
        closeDialog={() => useGuestDialogStore.getState().close()}
      />
      <GuestResolverSurface guestId={resolving()} />
      <GuestPageLeaveDialog testID="guest-page-leave" />
    </>
  );
}

function GuestResolverSurface(props: { guestId?: string | null }) {
  return (
    <If when={props.guestId}>
      {(guestId) => (
        <View testID={`guest-hosts-resolve-${guestId()}`} accessibilityElementsHidden disabled focusable={false} class={OFFSCREEN}>
          <PluginPane mode={pluginModeFromId(guestId())} surface="panel" headless />
        </View>
      )}
    </If>
  );
}

export function GuestHosts(props: GuestHostsProps) {
  effect(() => setGuestScopePaths(props.scopePaths ?? []));

  return (
    <>
      <GuestActionSurfaces
        actionRequests={props.actionRequests}
        dialogRequest={props.dialogRequest}
        closeDialog={props.closeDialog}
        attachment={props.attachment}
      />
      <If when={props.modelPickRequest}>
        {(request) => <GuestModelPicker {...props.modelPicker} request={request()} loadFailed={props.modelPickLoadFailed ?? false} />}
      </If>
      <GuestResolverSurface guestId={props.resolveGuestId} />
    </>
  );
}
