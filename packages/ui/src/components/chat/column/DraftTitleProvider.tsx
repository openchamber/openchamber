import React from 'react';
import { DraftTitleMount, DraftTitleTarget } from '../composer/input/ComposerDraftTitle';

export function DraftTitleProvider({ children }: React.PropsWithChildren) {
    const [target, setTarget] = React.useState<HTMLDivElement | null>(null);
    return (
        <DraftTitleMount.Provider value={setTarget}>
            <DraftTitleTarget.Provider value={target}>{children}</DraftTitleTarget.Provider>
        </DraftTitleMount.Provider>
    );
}
