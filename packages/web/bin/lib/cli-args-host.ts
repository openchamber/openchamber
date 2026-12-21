import { resolveAccountApiUrl } from '../../server/lib/openchamber-account/endpoint.js';
import { TunnelCliError, EXIT_CODE } from './cli-errors.js';

export interface HostCliOptions {
  invite?: string;
  firstSync?: 'account' | 'local';
  startup?: boolean;
}

export const parseHostFlag = (name: 'invite' | 'first-sync', value: string | undefined): HostCliOptions => {
  if (name === 'invite') {
    if (!value) throw new TunnelCliError('Missing value for --invite.', EXIT_CODE.USAGE_ERROR);
    return { invite: value };
  }
  if (value !== 'account' && value !== 'local') {
    throw new TunnelCliError('Invalid --first-sync. Use account (take what the account holds) or local (keep this machine\'s copy).', EXIT_CODE.USAGE_ERROR);
  }
  return { firstSync: value };
};

export const hostHelpLine = () => (resolveAccountApiUrl(process.env) ? '  host           Sign this machine in to your account and keep it ready\n' : '');
