import { GUEST_ITEM_MESSAGE_TEXT_MAX } from '@openchamber/sdk';

import type { I18nKey, I18nParams } from '@/lib/i18n';
import { guestActionsWhere, type GuestActionEntry } from '@/lib/guests/actions';
import { useChatGuestScope } from '@/lib/guests/machine-scope-context';
import { runGuestAction } from '@/lib/guests/run-action';

type Translate = (key: I18nKey, params?: I18nParams) => string;

export const useGuestSelectionActions = ({
  entries, sessionId, messageId, directory, text, onRun, t,
}: {
  entries: readonly GuestActionEntry[];
  sessionId: string | null;
  messageId: string | null;
  directory: string;
  text: string;
  onRun: () => void;
  t: Translate;
}) => {
  const chatScope = useChatGuestScope();
  const selectionActions = sessionId && messageId ? guestActionsWhere(entries, 'selection') : [];
  const runSelectionAction = (entry: GuestActionEntry) => {
    if (!sessionId || !messageId) return;
    void runGuestAction(entry, {
      kind: 'selection',
      action: entry.action.id,
      sessionId,
      directory: directory || null,
      messageId,
      text: text.slice(0, GUEST_ITEM_MESSAGE_TEXT_MAX),
    }, t, undefined, chatScope);
    onRun();
  };
  return { selectionActions, runSelectionAction };
};
