import { effect, signal, untracked } from "nsh";

import { refuseSpaceModel, stoppedSpaceText } from "@/components/chat/composer/input/refuseSpaceModel";
import { useAuthSessionStore } from "@/lib/runtime-auth-expiry";
import { stoppedSpaceOfTarget } from "@/lib/spaces/space-model-access";
import type { SpaceTarget } from "@/lib/spaces/space-model-offer";
import { runSpaceAction } from "@/lib/spaces/space-repair";
import { pendingSpaceSendStep, settleShownSpaceModel, type PendingSpaceSend, type SpaceSendModel } from "@/lib/spaces/space-send";
import { useSpacesStore } from "@/lib/spaces/spaces-store";

import { translateUi } from "../../lib/i18n/ui-translate";
import { select } from "../../state/bind";
import { captureRuntimeInstance } from "../../state/runtime-switch";
import { toast } from "../../ui/toast";

type SendChecksHost = {
  key: () => string;
  target: () => SpaceTarget | null;
  shownModel: () => SpaceSendModel | null;
  aside: () => boolean;
};

type Resend = () => void;
type Waiting = PendingSpaceSend & { queued: boolean; resend: Resend };

const loggedOut = select(useAuthSessionStore, (state) => state.state !== "ok");

export function createSendChecks(host: SendChecksHost) {
  const waiting = signal<Waiting | null>(null);
  const journey = select(useSpacesStore, (state) => state.journey);
  const actions = select(useSpacesStore, (state) => state.actions);

  const stopped = () => {
    const target = host.target();
    return target ? stoppedSpaceOfTarget(target) : null;
  };

  const refusesLogin = (): boolean => {
    if (!untracked(loggedOut)) return false;
    toast.error(translateUi("sessionAuth.expired.sendBlocked"));
    return true;
  };

  const startAndSend = (spaceId: string, from: string, resend: Resend, queuedModel?: SpaceSendModel) => {
    const model = queuedModel ?? host.shownModel();
    const target = host.target();
    if (model && host.key() === from) {
      if (!queuedModel && !host.aside()) settleShownSpaceModel(model, spaceId);
      waiting.set({ spaceId, directory: target?.directory ?? null, draftKey: from, model, queued: queuedModel !== undefined, resend });
    }
    void runSpaceAction(spaceId, "start");
  };

  const refusesSpace = (resend: Resend, queuedModel?: SpaceSendModel): boolean => untracked(() => {
    const target = host.target();
    const space = stopped();
    const model = queuedModel ?? host.shownModel();
    if (space) {
      const from = host.key();
      const sameRuntime = captureRuntimeInstance();
      toast.error(stoppedSpaceText(translateUi, space.reason), space.start ? {
        action: {
          label: translateUi(model ? "spaces.actions.startAndSend" : "spaces.actions.start"),
          onClick: () => { if (sameRuntime()) untracked(() => startAndSend(space.spaceId, from, resend, queuedModel)); },
        },
      } : undefined);
      return true;
    }
    return Boolean(target && model && refuseSpaceModel(translateUi, target, model.providerId));
  });

  const sendWaiting = ({ model, queued, resend }: Waiting) => {
    const shown = queued ? model : host.shownModel();
    if (shown?.providerId === model.providerId && shown.modelId === model.modelId) return resend();
    const target = host.target();
    if (refusesLogin() || (target && refuseSpaceModel(translateUi, target, model.providerId))) return;
    toast.error(translateUi("spaces.draft.modelChanged"));
  };

  effect(() => {
    const current = waiting();
    if (!current) return;
    journey();
    actions();
    const model = current.queued ? current.model : host.shownModel();
    const step = pendingSpaceSendStep(current, { draftKey: host.key(), providerId: model?.providerId ?? "", modelId: model?.modelId ?? "" });
    if (step === "wait") return;
    untracked(() => {
      waiting.set(null);
      if (step === "send") sendWaiting(current);
    });
  });

  return {
    refusesLogin,
    refusesSpace,
    refuses: (resend: Resend, queuedModel?: SpaceSendModel) => refusesLogin() || refusesSpace(resend, queuedModel),
  };
}
