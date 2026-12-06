import { isQrScanSupported, scanQrText } from '@/apps/mobileQrScan';
import { compareSafetyScan, type SafetyScanOutcome } from '@/lib/account/safetyLink';

export const canScanSafetyCode = (): boolean => isQrScanSupported();

export async function scanSafetyCode(shown: { accountId: string | null; root: string }): Promise<SafetyScanOutcome | 'failed' | null> {
  const scanned = await scanQrText();
  if (scanned.status === 'cancelled') return null;
  return scanned.status === 'ok' ? compareSafetyScan(scanned.text, shown) : 'failed';
}
