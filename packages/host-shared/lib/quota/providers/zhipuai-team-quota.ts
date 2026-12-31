import { createHash } from 'node:crypto';
import { fetchWithOutboundProxy } from '../../outbound-proxy.js';
import { asNonEmptyString, isNumber, isRecord, isString } from '../../shared/object-guards.js';
import { hasDataFields, isLimitArray, planLabelFrom, usageWindowsFrom } from './zhipuai-windows.js';
import type { EnvelopeFields, QuotaEnvelope } from './zhipuai-windows.js';

const TEAM_QUOTA_URL = 'https://open.bigmodel.cn/api/monitor/usage/quota/limit?type=2';
const CUSTOMER_INFO_URL = 'https://open.bigmodel.cn/api/biz/customer/getCustomerInfo';
const PERSONAL_PLAN_MISSING_PATTERN = /不存在\s*coding\s*plan|no\s+coding\s+plan/i;
const TEAM_PROJECT_TYPE = 2;
const SCOPE_TTL_MS = 30 * 60 * 1000;
const NO_TEAM_TTL_MS = 15 * 60 * 1000;

interface TeamScope {
  organizationId: string;
  projectId: string;
}

let cachedScope: { fingerprint: string; scope: TeamScope | null; validUntil: number } | null = null;

const fingerprintOf = (apiKey: string) => createHash('sha256').update(apiKey).digest('hex');

const isPersonalPlanMissing = (payload: EnvelopeFields | null) =>
  payload?.code === 500 && PERSONAL_PLAN_MISSING_PATTERN.test(asNonEmptyString(payload.msg) ?? '');

const fetchSuccessfulEnvelope = async (url: string, apiKey: string, headers: Record<string, string> = {}) => {
  const response = await fetchWithOutboundProxy(url, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      ...headers
    }
  });
  if (!response.ok) return null;
  const payload: unknown = await response.json();
  return isRecord(payload) && payload.code === 200 && payload.success !== false ? payload : null;
};

const discoverTeamScopes = async (apiKey: string): Promise<TeamScope[] | null> => {
  const payload = await fetchSuccessfulEnvelope(CUSTOMER_INFO_URL, apiKey);
  if (!isRecord(payload?.data) || !Array.isArray(payload.data.organizations)) return null;
  const organizations: unknown[] = payload.data.organizations;
  const scopes: TeamScope[] = [];
  for (const organization of organizations) {
    if (!isRecord(organization) || !Array.isArray(organization.projects)) return null;
    const projects: unknown[] = organization.projects;
    for (const project of projects) {
      if (!isRecord(project) || !isNumber(project.projectType)) return null;
      if (project.projectType !== TEAM_PROJECT_TYPE) continue;
      const organizationId = asNonEmptyString(organization.organizationId);
      const projectId = asNonEmptyString(project.projectId);
      if (!organizationId || !projectId) return null;
      scopes.push({ organizationId, projectId });
    }
  }
  return scopes;
};

const readableWindowsFrom = (payload: QuotaEnvelope | null) => {
  const data = hasDataFields(payload?.data) ? payload.data : null;
  if (!isLimitArray(data?.limits)) return null;
  const hasBlankAmount = data.limits.some((limit) => isRecord(limit)
    && [limit.percentage, limit.currentValue, limit.usage].some((amount) => isString(amount) && !amount.trim()));
  if (hasBlankAmount) return null;
  const windows = usageWindowsFrom(payload);
  return Object.values(windows).some((window) => Number.isFinite(window.usedPercent)) ? windows : null;
};

const fetchTeamQuota = async (apiKey: string, scope: TeamScope) => {
  const payload = await fetchSuccessfulEnvelope(TEAM_QUOTA_URL, apiKey, {
    'bigmodel-organization': scope.organizationId,
    'bigmodel-project': scope.projectId
  });
  const windows = readableWindowsFrom(payload);
  if (!windows) return null;
  return { ok: true, usage: { windows }, planLabel: planLabelFrom(payload) };
};

export const readTeamQuotaAfterFailure = async (apiKey: string, payload: EnvelopeFields | null, failure: string) => {
  const failed = { ok: false, error: failure };
  if (!isPersonalPlanMissing(payload)) return failed;

  try {
    const fingerprint = fingerprintOf(apiKey);
    if (cachedScope && (cachedScope.fingerprint !== fingerprint || Date.now() >= cachedScope.validUntil)) {
      cachedScope = null;
    }
    if (cachedScope) {
      return cachedScope.scope ? await fetchTeamQuota(apiKey, cachedScope.scope) ?? failed : failed;
    }

    const scopes = await discoverTeamScopes(apiKey);
    if (!scopes) return failed;
    const discoveredAt = Date.now();
    if (scopes.length > 1) return { ok: false, error: `${failure} (this key has several team projects)` };
    const [scope] = scopes;
    if (!scope) {
      cachedScope = { fingerprint, scope: null, validUntil: discoveredAt + NO_TEAM_TTL_MS };
      return failed;
    }

    const quota = await fetchTeamQuota(apiKey, scope);
    if (!quota) return failed;
    cachedScope = { fingerprint, scope, validUntil: discoveredAt + SCOPE_TTL_MS };
    return quota;
  } catch {
    return failed;
  }
};
