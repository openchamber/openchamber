import React from 'react';

import type { InputHistoryScope } from '@/lib/inputHistoryScope';
import type { InputHistoryEntry } from '@/stores/useInputHistoryStore';
import type { UserMessageHistorySnapshot } from '@/sync/user-message-history';
import { buildComposerHistoryValues } from '../../inputHistory';

type Args = {
    inputMode: 'normal' | 'shell';
    scope: InputHistoryScope;
    transcript: Pick<UserMessageHistorySnapshot, 'history' | 'commands'>;
    entries: readonly InputHistoryEntry[];
};

const NO_TRANSCRIPT_ITEMS: UserMessageHistorySnapshot['history'] = [];
const NO_ENTRIES: readonly InputHistoryEntry[] = [];

export function useComposerHistoryValues({ inputMode, scope, transcript, entries }: Args) {
    const shell = inputMode === 'shell';
    const prompts = shell ? NO_TRANSCRIPT_ITEMS : transcript.history;
    const promptEntries = shell ? NO_ENTRIES : entries;
    const promptScope = shell ? 'session' : scope;
    const commands = shell ? transcript.commands : NO_TRANSCRIPT_ITEMS;
    return React.useMemo(
        () => buildComposerHistoryValues({ inputMode, scope: promptScope, prompts, commands, entries: promptEntries }),
        [commands, inputMode, promptEntries, promptScope, prompts],
    );
}
