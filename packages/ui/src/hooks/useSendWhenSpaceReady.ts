import React from 'react';

import type { SubmitOptions } from '@/components/chat/composer/input/chatInputProps';
import type { ComposerSendHandlers } from '@/components/chat/composer/input/composerSendHandlers';
import { spaceOfTarget, type SpaceTarget } from '@/lib/spaces/space-model-offer';
import { pendingSpaceSendStep, settleShownSpaceModel, type PendingSpaceSend, type SpaceSendModel } from '@/lib/spaces/space-send';
import { runSpaceAction } from '@/lib/spaces/space-repair';
import { useSpacesStore } from '@/lib/spaces/spaces-store';

type Composer = {
  draftKey: string | null;
  spaceTarget: SpaceTarget | null;
  shown: SpaceSendModel | null;
  isBtwActive: boolean;
  handleSubmitRef: ComposerSendHandlers['handleSubmitRef'];
};

type Pending = PendingSpaceSend & { options: SubmitOptions; isCurrent: () => boolean };

export function useSendWhenSpaceReady({ draftKey, spaceTarget, shown, isBtwActive, handleSubmitRef }: Composer) {
  const [pending, setPending] = React.useState<Pending | null>(null);
  const spaceState = useSpacesStore((state) => (pending ? state.journey?.get(pending.spaceId)?.state : undefined));
  const actionKind = useSpacesStore((state) => (pending ? state.actions.get(pending.spaceId)?.kind : undefined));
  const directory = spaceTarget && spaceOfTarget(spaceTarget)?.directory;
  const owner = React.useMemo(() => ({ draftKey, directory }), [draftKey, directory]);
  const latest = React.useRef({ owner, shown });
  React.useLayoutEffect(() => { latest.current = { owner, shown }; });
  const model = pending?.options.queuedOnly ? pending.model : shown;
  React.useEffect(() => {
    if (!pending) return;
    const step = pending.isCurrent() ? pendingSpaceSendStep(pending, {
      draftKey: owner.draftKey, providerId: model?.providerId ?? '', modelId: model?.modelId ?? '',
    }) : 'drop';
    if (step === 'wait') return;
    setPending(null);
    if (step === 'send') void handleSubmitRef.current({ ...pending.options, startedInDraft: pending.draftKey });
  }, [actionKind, handleSubmitRef, model?.modelId, model?.providerId, owner, pending, spaceState]);

  return (spaceId: string, queuedModel: SpaceSendModel | null, options: SubmitOptions, modeSignal: AbortSignal, isRuntime: () => boolean) => {
    const isCurrent = () => latest.current.owner === owner && !modeSignal.aborted && isRuntime();
    if (!isCurrent()) return;
    const selected = options.queuedOnly ? queuedModel : latest.current.shown;
    if (selected && draftKey && directory) {
      if (!options.queuedOnly && !isBtwActive) settleShownSpaceModel(selected, spaceId);
      setPending({ spaceId, directory, draftKey, model: selected, options: { ...options, spaceSendModel: selected }, isCurrent });
    }
    void runSpaceAction(spaceId, 'start');
  };
}
