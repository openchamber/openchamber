import type { Application } from '../shared/http-contracts.js';

export const ACCOUNTS_OFF_ERROR = 'Accounts are not available on this server';

export const answerAccountsOff = (app: Application, prefix: string) => {
  app.use(prefix, (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.status(404).json({ error: ACCOUNTS_OFF_ERROR, code: 'not_launched' });
  });
};
