import { normalizeEnrolmentCode } from '../enrolment.ts';

export type AddDeviceLink = { type: 'add-device'; accountId: string; enrolmentId: string; code: string };
export type JoinAccountLink = { type: 'join-account'; accountId: string; code: string };
export type AccountLink = AddDeviceLink | JoinAccountLink;

const SCHEME = 'openchamber:';
const ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

export const accountLinkText = (link: AccountLink): string => {
  const query = new URLSearchParams({ a: link.accountId, c: normalizeEnrolmentCode(link.code) });
  if (link.type === 'add-device') query.set('e', link.enrolmentId);
  return `${SCHEME}//${link.type}?${query.toString()}`;
};

export const parseAccountLink = (raw: string): AccountLink | null => {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  if (url.protocol !== SCHEME) return null;
  const type = url.hostname || url.pathname.replace(/^\/+/, '');
  const accountId = url.searchParams.get('a') ?? '';
  const enrolmentId = url.searchParams.get('e') ?? '';
  let code: string;
  try {
    code = normalizeEnrolmentCode(url.searchParams.get('c') ?? '');
  } catch {
    return null;
  }
  if (!ID_PATTERN.test(accountId)) return null;
  if (type === 'join-account') return { type, accountId, code };
  if (type === 'add-device' && ID_PATTERN.test(enrolmentId)) return { type, accountId, enrolmentId, code };
  return null;
};
