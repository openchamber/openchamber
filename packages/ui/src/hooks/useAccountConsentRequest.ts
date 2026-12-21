import React from 'react';

import { answerAccountConsent, readAccountConsentRequests, type AccountConsentRequest } from '@/lib/locations/machine-work-api';
import { subscribeOpenchamberEvents } from '@/lib/openchamberEvents';

export function useAccountConsentRequest() {
  const [requests, setRequests] = React.useState<AccountConsentRequest[]>([]);
  const [answering, setAnswering] = React.useState<boolean | null>(null);
  const [failed, setFailed] = React.useState(false);
  const [now, setNow] = React.useState(() => Date.now());

  const load = React.useCallback(() => {
    void readAccountConsentRequests().then((next) => {
      setRequests(next);
      setNow(Date.now());
    }, () => undefined);
  }, []);

  React.useEffect(() => {
    load();
    return subscribeOpenchamberEvents((event) => {
      if (event.type === 'account-consent-changed' || event.type === 'event-stream-ready') load();
    });
  }, [load]);

  const current = requests.find((entry) => entry.expiresAt > now) ?? null;

  React.useEffect(() => {
    if (!current) return;
    const timer = setTimeout(() => setNow(Date.now()), Math.max(0, current.expiresAt - Date.now()) + 50);
    return () => clearTimeout(timer);
  }, [current]);

  const answer = React.useCallback(async (id: string, allow: boolean) => {
    setAnswering(allow);
    setFailed(false);
    try {
      await answerAccountConsent(id, allow);
      setRequests((entries) => entries.filter((entry) => entry.id !== id));
    } catch {
      setFailed(true);
      load();
    } finally {
      setAnswering(null);
    }
  }, [load]);

  return { current, answering, failed, answer };
}
