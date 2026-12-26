import type { I18nKey } from '@/lib/i18n';

import type { SideRelayError } from './side-relay';

type SideRelayFailureText = { title: I18nKey; description: I18nKey };

export const sideRelayFailureText = ({ reason }: SideRelayError, notSentTitle: I18nKey): SideRelayFailureText => {
  if (reason === 'unconfirmed') return { title: 'secrets.relay.unconfirmed', description: 'secrets.relay.unconfirmedNote' };
  return { title: notSentTitle, description: reason === 'pair-again' ? 'secrets.relay.pairAgain' : 'secrets.relay.failed' };
};
