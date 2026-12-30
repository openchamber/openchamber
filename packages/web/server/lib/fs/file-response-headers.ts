import type { Response } from '../shared/http-contracts.js';

const sandboxFileResponse = (res: Response, policy: string) => {
  const existing = res.getHeader('Content-Security-Policy');
  res.setHeader('Content-Security-Policy', existing ? `${policy}; ${existing}` : policy);
  res.setHeader('X-Content-Type-Options', 'nosniff');
};

export const setPreviewHeaders = (res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  sandboxFileResponse(res, 'sandbox allow-scripts allow-forms allow-popups allow-modals allow-downloads');
  if (!res.getHeader('Access-Control-Allow-Origin')) res.setHeader('Access-Control-Allow-Origin', 'null');
};

export const setRawFileHeaders = (res: Response, mimeType: string, fileName: string, download: boolean) => {
  const html = mimeType === 'text/html' || mimeType === 'application/xhtml+xml';
  if (html || mimeType.endsWith('+xml') || mimeType.endsWith('/xml') || mimeType.endsWith('/javascript')) {
    sandboxFileResponse(res, 'sandbox');
  }
  if (html || download || mimeType === 'application/pdf') {
    const asciiOnly = fileName.replace(/[^\p{ASCII}]|\p{Cc}|["\\]/gu, '');
    const fallback = asciiOnly || 'file';
    const encoded = encodeURIComponent(fileName);
    const disposition = html || download ? 'attachment' : 'inline';
    res.setHeader('Content-Disposition', `${disposition}; filename="${fallback}"; filename*=UTF-8''${encoded}`);
  }
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Accept-Ranges', 'bytes');
};
