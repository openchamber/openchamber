import React from 'react';
import { useChatActionUnavailable } from '@/components/connection/connectionRecovery';

export type ControlFeedback = 'pending' | 'success' | null;

export function useBlockDelivery(initiallySent: boolean, clearDraft?: (draft: null) => void) {
  const [sending, setSending] = React.useState(false);
  const [sent, setSent] = React.useState(initiallySent);
  const [failed, setFailed] = React.useState(false);
  const [origin, setOrigin] = React.useState<string | null>(null);
  const delivering = React.useRef(false);
  const deliver = React.useCallback((from: string, send: () => Promise<void>) => {
    if (delivering.current) return Promise.resolve(false);
    delivering.current = true;
    setOrigin(from);
    setSending(true);
    setFailed(false);
    return send().then(() => {
      clearDraft?.(null);
      setSent(true);
      return true;
    }, () => {
      delivering.current = false;
      setOrigin(null);
      setFailed(true);
      return false;
    }).finally(() => setSending(false));
  }, [clearDraft]);
  const offline = useChatActionUnavailable();
  const feedback = (control: string): ControlFeedback => (origin !== control ? null : sending ? 'pending' : sent ? 'success' : null);
  return { feedback, origin, sending, sent, setSent, failed, delivering, deliver, offline };
}
