import { z } from 'zod';
import { binding } from './native.js';
import type { Response } from './lib/shared/http-contracts.js';

interface Cookie { name: string; value: string; path: string; maxAge: number; secure: boolean; sameSite?: 'Lax'; expires?: string }
export const buildCookie = binding<(cookie: Cookie) => string>('uiAuth.cookie');
const text = z.string().catch('');
const header = z.union([z.string().transform(value => [value]), z.array(z.string())]).catch([]);
export const readCookie = (raw: string | undefined, name: string): string => {
  for (const part of text.parse(raw).split(';')) {
    const [key = '', ...rest] = part.split('=');
    if (key.trim() === name) return rest.join('=').trim();
  }
  return '';
};
export const appendCookie = (res: Response, cookie: string): void => {
  res.setHeader('Set-Cookie', [...header.parse(res.getHeader('Set-Cookie')), cookie]);
};
