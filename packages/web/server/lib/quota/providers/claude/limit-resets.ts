import { z } from 'zod';
import { asNonEmptyString, toNumber, toTimestamp } from '../../utils/index.js';
import type { UsageLimitReset } from '../../utils/contracts.js';

export interface ClaudeLimitResetFields {
  limits?: unknown;
  kind?: unknown;
  scope?: unknown;
  model?: unknown;
  display_name?: unknown;
  cedar_ember?: unknown;
  grants?: unknown;
  next_grant_id?: unknown;
  id?: unknown;
  usable_now?: unknown;
  ineligible_reason?: unknown;
  resets_left?: unknown;
  paused?: unknown;
  starts_at?: unknown;
  ends_at?: unknown;
  clears?: unknown;
}

const CLAUDE_CODE_CLIENT_VERSION = '2.1.330';

export const CLAUDE_LIMIT_RESETS_URL = 'https://api.anthropic.com/api/oauth/usage?cedar_ember=1';
export const CLAUDE_CODE_USER_AGENT = `claude-cli/${CLAUDE_CODE_CLIENT_VERSION} (external, cli)`;

const isFields = (value: unknown): value is ClaudeLimitResetFields => value !== null && typeof value === 'object';
const asFields = z.custom<ClaudeLimitResetFields | null>(isFields).catch(null).parse;
export const claudeUsagePayloadOf = z.custom<ClaudeLimitResetFields>(isFields).catch(() => ({})).parse;
const isList = (value: unknown): value is unknown[] => Array.isArray(value);
const asList = z.custom<unknown[]>(isList).catch(() => []).parse;

const scopedModelsOf = (payload: ClaudeLimitResetFields) => {
  const models = new Set<string>();
  for (const entry of asList(payload.limits)) {
    const limit = asFields(entry);
    const model = asNonEmptyString(asFields(asFields(limit?.scope)?.model)?.display_name);
    if (limit?.kind === 'weekly_scoped' && model) models.add(model);
  }
  return [...models];
};

const resetTargetOf = (clears: unknown[], scopedModels: string[]): Pick<UsageLimitReset, 'kind' | 'model'> => {
  if (clears.includes('seven_day')) return { kind: 'weekly' };
  if (clears.includes('seven_day_overage_included')) {
    const [model] = scopedModels;
    return model !== undefined && scopedModels.length === 1 ? { kind: 'model', model } : { kind: 'general' };
  }
  if (clears.includes('five_hour')) return { kind: 'session' };
  return { kind: 'general' };
};

type ResetTarget = Pick<UsageLimitReset, 'kind' | 'model'>;

interface HeldGrant {
  id: string | null;
  target: ResetTarget;
  left: number;
  endsAt: number | null;
  usableNow: boolean;
}

const GRANT_ID = /^[a-z0-9_-]{1,40}$/;

const heldGrantsOf = (payload: ClaudeLimitResetFields, now: number) => {
  const scopedModels = scopedModelsOf(payload);
  const held: HeldGrant[] = [];
  for (const entry of asList(asFields(payload.cedar_ember)?.grants)) {
    const grant = asFields(entry);
    const left = toNumber(grant?.resets_left);
    if (!grant || left === null || left < 1 || grant.paused === true) continue;
    const startsAt = toTimestamp(grant.starts_at);
    const endsAt = toTimestamp(grant.ends_at);
    if (startsAt !== null && startsAt > now) continue;
    if (endsAt !== null && endsAt <= now) continue;
    held.push({
      id: asNonEmptyString(grant.id),
      target: resetTargetOf(asList(grant.clears), scopedModels),
      left: Math.floor(left),
      endsAt,
      usableNow: grant.usable_now === true,
    });
  }
  return held;
};

const sameTarget = (a: ResetTarget, b: ResetTarget) => a.kind === b.kind && a.model === b.model;

const usableGrantIdsOf = (held: HeldGrant[], target: ResetTarget) => {
  if (target.kind === 'general') return [];
  const ids: string[] = [];
  for (const grant of held) {
    if (grant.usableNow && grant.id !== null && GRANT_ID.test(grant.id) && sameTarget(grant.target, target)) ids.push(grant.id);
  }
  return ids;
};

export const claudeGrantToSpendOf = (payload: ClaudeLimitResetFields, target: ResetTarget, now: number) => {
  const ids = usableGrantIdsOf(heldGrantsOf(payload, now), target);
  const nextId = asNonEmptyString(asFields(payload.cedar_ember)?.next_grant_id);
  return ids.find((id) => id === nextId) ?? ids[0] ?? null;
};

export const claudeLimitResetsOf = (payload: ClaudeLimitResetFields, now: number): UsageLimitReset[] => {
  const groups: UsageLimitReset[] = [];
  const held = heldGrantsOf(payload, now);
  for (const grant of held) {
    let group = groups.find((entry) => sameTarget(entry, grant.target));
    if (!group) {
      group = { ...grant.target, count: 0, expiresAt: null };
      groups.push(group);
    }
    group.count += grant.left;
    if (grant.endsAt !== null && (group.expiresAt === null || grant.endsAt < group.expiresAt)) group.expiresAt = grant.endsAt;
  }
  for (const group of groups) {
    if (usableGrantIdsOf(held, group).length > 0) group.spendable = true;
  }
  return groups.sort((a, b) => (a.expiresAt ?? Infinity) - (b.expiresAt ?? Infinity));
};

let warnedClientVersion = false;

export const warnWhenClaudeRefusesClientVersion = (payload: ClaudeLimitResetFields) => {
  if (warnedClientVersion || asFields(payload.cedar_ember)?.ineligible_reason !== 'cli_version') return;
  warnedClientVersion = true;
  console.warn(`Claude quota: limit resets are hidden from claude-cli/${CLAUDE_CODE_CLIENT_VERSION}; raise CLAUDE_CODE_CLIENT_VERSION`);
};

export const resetClaudeClientVersionWarning = () => {
  warnedClientVersion = false;
};
