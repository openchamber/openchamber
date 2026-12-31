import type { Application } from '../shared/http-contracts.js';

export const ACCOUNTS_OFF_ERROR = 'Accounts are not available on this server';

export function answerAccountsOff(app: Application, prefix: string, passes: (path: string) => boolean = () => false) {
  app.use(prefix, (req, res, next) => {
    if (passes(req.path)) return next();
    res.setHeader('Cache-Control', 'no-store');
    res.status(404).json({ error: ACCOUNTS_OFF_ERROR, code: 'not_launched' });
  });
}
