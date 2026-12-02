import React from 'react';

import { LiveActivityInteractionContext } from '@/components/chat/components/liveActivityContext';
import { foldInteractionOf } from '@/components/chat/components/liveActivityRegistry';

const noSubscription = () => () => {};

export const useLiveActivityHold = (held: boolean, target?: Element | null): boolean | null => {
    const interaction = React.useContext(LiveActivityInteractionContext);
    const fold = interaction ? null : foldInteractionOf(target ?? null);
    const hold = interaction?.hold ?? fold?.hold;
    const release = interaction?.release ?? fold?.release;
    React.useEffect(() => {
        if (!hold || !release || !held) return;
        hold();
        return release;
    }, [hold, release, held]);
    const foldPagesShown = React.useSyncExternalStore(fold?.subscribe ?? noSubscription, () => fold?.pagesShown ?? null, () => null);
    return interaction ? interaction.pagesShown : held ? foldPagesShown : null;
};
