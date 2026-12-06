import type { Response } from '../shared/http-contracts.js';

export type SessionStatusBody = {
  authenticated: boolean;
  locked?: true;
  disabled?: true;
  clientAuthRequired?: true;
  scope?: 'client';
};

export const sendSessionStatus = (res: Response, status: number, body: SessionStatusBody) => {
  const text = JSON.stringify(body);
  res.status(status);
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Length', Buffer.byteLength(text));
  res.end(text);
};
