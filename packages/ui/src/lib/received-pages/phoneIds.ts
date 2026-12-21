const PHONE_PAGE_PREFIX = 'phone.';

export const phonePageId = (accountId: string, shareId: string) => `${PHONE_PAGE_PREFIX}${accountId}.${shareId}`;

export const isPhonePageId = (id: string) => id.startsWith(PHONE_PAGE_PREFIX);

export const parsePhonePageId = (id: string): { accountId: string; shareId: string } | null => {
  if (!isPhonePageId(id)) return null;
  const parts = id.slice(PHONE_PAGE_PREFIX.length).split('.');
  return parts.length === 2 && parts[0] && parts[1] ? { accountId: parts[0], shareId: parts[1] } : null;
};
