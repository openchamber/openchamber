import { z } from 'zod';

import { getDirectDesktopBridge } from './direct-desktop-bridge';

export const DIRECT_DOCUMENT_SCHEME = 'openchamber-direct-document';

const ABSOLUTE_URL_PATTERN = /^[a-z][a-z\d+.-]*:\/\//i;
const capabilityUrl = z.string().min(1);

export const withDirectDocumentProtocol = (urlValue: string): string => {
  if (globalThis.window === undefined || !ABSOLUTE_URL_PATTERN.test(urlValue)) return urlValue;
  const rewrite = getDirectDesktopBridge()?.directDocumentUrl;
  if (!rewrite) return urlValue;
  try {
    return capabilityUrl.safeParse(rewrite(urlValue)).data ?? urlValue;
  } catch {
    return urlValue;
  }
};

export const directDocumentFilePath = (rawUrl: string): string | null => {
  try {
    const url = new URL(rawUrl);
    if (url.protocol !== `${DIRECT_DOCUMENT_SCHEME}:`) return null;
    const filePath = url.pathname.split('/').map((segment) => decodeURIComponent(segment)).join('/');
    return /^\/[A-Za-z]:\//.test(filePath) ? filePath.slice(1) : filePath;
  } catch {
    return null;
  }
};
