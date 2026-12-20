import type { I18nKey } from '@/lib/i18n';
import { pairingLinkHeaderRefusal, type PairingConnectionPayload } from '@/lib/connectionPayload';
import { maskedPairingHeaderLines, pairingHeaderOrigin, type PairingHeaderRefusal } from '@/lib/pairingHeaders';

type Translate = (key: I18nKey, params?: Record<string, string>) => string;
type Confirm = (request: { title: string; message: string; action: string }) => Promise<boolean>;

const REFUSAL_KEYS = {
  'invalid-headers': 'connectLink.headers.error.invalid-headers',
  'insecure-origin': 'connectLink.headers.error.insecure-origin',
  'single-address': 'connectLink.headers.error.single-address',
} satisfies Record<PairingHeaderRefusal, I18nKey>;

export const invalidConnectLinkKey = (link: string): I18nKey => {
  const refusal = pairingLinkHeaderRefusal(link);
  return refusal ? REFUSAL_KEYS[refusal] : 'settings.remoteInstances.direct.error.invalidConnectLink';
};

export const mobileConnectLinkRefusalKey = (payload: PairingConnectionPayload): I18nKey | null =>
  (payload.headers ? 'connectLink.headers.mobileUnsupported' : null);

export const computerConnectLinkRefusalKey = (payload: PairingConnectionPayload): I18nKey | null =>
  (payload.headers ? 'connectLink.headers.computerUnsupported' : null);

export const confirmConnectLinkHeaders = async (
  payload: PairingConnectionPayload,
  confirm: Confirm,
  t: Translate,
): Promise<boolean> => {
  if (!payload.headers) return true;
  const target = pairingHeaderOrigin(payload.candidates);
  if (!target.ok) return false;
  return confirm({
    title: t('connectLink.headers.confirmTitle'),
    message: t('connectLink.headers.confirmMessage', {
      origin: target.origin,
      headers: maskedPairingHeaderLines(Object.keys(payload.headers)),
    }),
    action: t('connectLink.headers.confirmAction'),
  });
};
