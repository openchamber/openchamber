import { isEnterpriseMode } from './enterprise-mode.js';

export const isDoNotTrackSet = (env: NodeJS.ProcessEnv = process.env) => {
  const value = (env.DO_NOT_TRACK ?? '').trim().toLowerCase();
  return value !== '' && value !== '0' && value !== 'false';
};

export const isUsageReportingAllowed = (requested: boolean | undefined) =>
  requested !== false && !isEnterpriseMode() && !isDoNotTrackSet();
