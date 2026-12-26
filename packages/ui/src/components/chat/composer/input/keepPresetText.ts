import { getChatDraftIdentityKey, type ChatDraftIdentity } from '@/lib/chatDraftPersistence';
import { withPresetText } from '../text';
import type { SubmitOptions } from './chatInputProps';

type Dependencies = {
    own: ChatDraftIdentity | null;
    shown: ChatDraftIdentity | null;
    text: () => string;
    setMessage: (text: string) => void;
    updateAwayDraft: (target: ChatDraftIdentity, update: (text: string) => string) => void;
};

export const isShownDraft = (own: ChatDraftIdentity | null, shown: ChatDraftIdentity | null): boolean => (
    (own && getChatDraftIdentityKey(own)) === (shown && getChatDraftIdentityKey(shown))
);

export const keepPresetText = (options: SubmitOptions | undefined, { own, shown, text, setMessage, updateAwayDraft }: Dependencies): void => {
    const { presetText, composerTextAtStart = text() } = options ?? {};
    if (presetText === undefined || presetText === composerTextAtStart) return;
    if (isShownDraft(own, shown)) setMessage(withPresetText(text(), presetText));
    else if (own) updateAwayDraft(own, (saved) => withPresetText(saved, presetText));
};
