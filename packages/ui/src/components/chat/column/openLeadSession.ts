import { openSessionLink, openSessionOnMachine } from '@/lib/router/openSessionFromRoute';

export function openLeadSession(sessionId: string, nodeId: string | null, onNavigate?: () => void) {
  if (nodeId) {
    void openSessionOnMachine(sessionId, nodeId).then((opened) => { if (opened) onNavigate?.(); });
    return;
  }
  onNavigate?.();
  void openSessionLink(sessionId, null);
}
