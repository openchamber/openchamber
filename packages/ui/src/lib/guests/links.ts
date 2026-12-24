import React from 'react';
import { GUEST_ATTACH_URL_MAX, buildLinkUrl, isWildcardLinkOrigin, linkOriginMatches, type GuestLinkAction } from '@openchamber/sdk';

import { guestMay } from './capabilities.ts';
import { isGuestInFolders } from './folders.ts';
import { ChatGuestScopeContext, GuestMachineContext } from './machine-scope-context.ts';
import { machineOfGuest, useGuestsOn } from './machine-store.ts';
import type { InstalledGuest } from './types.ts';

export type GuestLinkRule = {
  guestId: string;
  action: GuestLinkAction;
  keys: string[];
  urls: {
    origin: string;
    identifierPattern: string;
    patterns: Array<{ path: string; query?: { name: string } }>;
    itemTemplate: string | null;
  } | null;
};

export type GuestLinkClaim = {
  guestId: string;
  action: GuestLinkAction;
  identifier: string;
  url?: string;
};

export const guestLinkRulesOf = (guests: readonly InstalledGuest[]): GuestLinkRule[] => guests.flatMap((guest) => (
  guest.links && guestMay(guest, 'links')
    ? [{ guestId: guest.id, action: guest.links.action, keys: guest.links.keys, urls: guest.links.urls }]
    : []
));

const escape = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export const guestIdentifierPattern = (rules: readonly GuestLinkRule[]): RegExp | null => {
  const keys = [...new Set(rules.flatMap((rule) => rule.keys))].sort((a, b) => b.length - a.length);
  if (keys.length === 0) return null;
  return new RegExp(String.raw`(?<![\p{L}\p{N}_/#@.\-])(?:${keys.map(escape).join('|')})-\d{1,16}(?![\p{L}\p{N}_\-]|\.\p{N})`, 'gu');
};

const identifierMatchers = new WeakMap<GuestLinkRule, RegExp | null>();

const fillsItemTemplate = (rule: GuestLinkRule, identifier: string): boolean => {
  if (!rule.urls) return false;
  let matcher = identifierMatchers.get(rule);
  if (matcher === undefined) {
    try {
      matcher = new RegExp(rule.urls.identifierPattern);
    } catch {
      matcher = null;
    }
    identifierMatchers.set(rule, matcher);
  }
  return matcher?.test(identifier) === true;
};

const itemUrlOf = (rule: GuestLinkRule, identifier: string): string | undefined => (
  rule.urls?.itemTemplate && fillsItemTemplate(rule, identifier)
    ? buildLinkUrl(rule.urls.origin, rule.urls.itemTemplate, identifier)
    : undefined
);

export const claimGuestIdentifier = (rules: readonly GuestLinkRule[], identifier: string): GuestLinkClaim | null => {
  const key = identifier.slice(0, identifier.lastIndexOf('-'));
  const rule = rules.find((candidate) => candidate.keys.includes(key));
  if (!rule) return null;
  const url = itemUrlOf(rule, identifier);
  if (url) return { guestId: rule.guestId, action: rule.action, identifier, url };
  return rule.action === 'attach' ? null : { guestId: rule.guestId, action: rule.action, identifier };
};

export type GuestLinkUrls = {
  origin: string;
  identifierPattern: string;
  patterns: Array<{ path: string; query?: { name: string } }>;
};

const compiled = new WeakMap<GuestLinkUrls, Array<{ path: RegExp; query: string | null; identifier: RegExp }>>();

const compileUrls = (urls: GuestLinkUrls) => {
  const cached = compiled.get(urls);
  if (cached) return cached;
  let patterns: Array<{ path: RegExp; query: string | null; identifier: RegExp }> = [];
  try {
    const identifier = new RegExp(urls.identifierPattern);
    patterns = urls.patterns.map((pattern) => ({ path: new RegExp(pattern.path), query: pattern.query?.name ?? null, identifier }));
  } catch {
    patterns = [];
  }
  compiled.set(urls, patterns);
  return patterns;
};

export const parseGuestLinkUrl = (value: string): URL | null => {
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    return null;
  }
  return url.protocol === 'https:' && !url.username && !url.password ? url : null;
};

export const matchGuestLinkUrls = (urls: GuestLinkUrls, url: URL): { identifier: string; url: string } | null => {
  for (const pattern of compileUrls(urls)) {
    const match = pattern.path.exec(url.pathname);
    if (!match) continue;
    if (pattern.query === null) {
      const kept = `${url.origin}${url.pathname}`;
      if (match[1] && kept.length <= GUEST_ATTACH_URL_MAX) return { identifier: match[1], url: kept };
      continue;
    }
    const candidate = url.searchParams.get(pattern.query);
    if (!candidate || !pattern.identifier.test(candidate)) continue;
    const kept = `${url.origin}${url.pathname}?${new URLSearchParams([[pattern.query, candidate]]).toString()}`;
    if (kept.length > GUEST_ATTACH_URL_MAX) continue;
    return { identifier: candidate, url: kept };
  }
  return null;
};

export const firstGuestUrlMatch = <Rule extends { urls: GuestLinkUrls | null }, Claim>(
  rules: readonly Rule[], url: URL, claim: (rule: Rule, urls: GuestLinkUrls) => Claim | null,
): Claim | null => {
  for (const wildcardTier of WILDCARD_TIER_LAST) {
    for (const rule of rules) {
      if (!rule.urls || isWildcardLinkOrigin(rule.urls.origin) !== wildcardTier) continue;
      if (!linkOriginMatches(rule.urls.origin, url.origin)) continue;
      const claimed = claim(rule, rule.urls);
      if (claimed) return claimed;
    }
  }
  return null;
};

const WILDCARD_TIER_LAST = [false, true] as const;

export const claimGuestUrl = (rules: readonly GuestLinkRule[], href: string): GuestLinkClaim | null => {
  const url = rules.some((rule) => rule.urls) ? parseGuestLinkUrl(href) : null;
  if (!url) return null;
  return firstGuestUrlMatch(rules, url, (rule, urls) => {
    const match = matchGuestLinkUrls(urls, url);
    return match ? { guestId: rule.guestId, action: rule.action, ...match } : null;
  });
};

const currentByMachine = new Map<string | null, { key: string; rules: readonly GuestLinkRule[] }>();
const stableRules = (nodeId: string | null, rules: readonly GuestLinkRule[]): readonly GuestLinkRule[] => {
  const key = JSON.stringify(rules);
  const current = currentByMachine.get(nodeId);
  if (current?.key === key) return current.rules;
  currentByMachine.set(nodeId, { key, rules });
  return rules;
};

const versions = new WeakMap<readonly GuestLinkRule[], number>();
let nextVersion = 1;
export const guestLinksVersion = (rules: readonly GuestLinkRule[]): number => {
  let version = versions.get(rules);
  if (version === undefined) {
    version = nextVersion;
    nextVersion += 1;
    versions.set(rules, version);
  }
  return version;
};

export const useGuestLinkRules = (): readonly GuestLinkRule[] => {
  const nodeId = React.useContext(GuestMachineContext);
  const scope = React.useContext(ChatGuestScopeContext);
  const guests = useGuestsOn(nodeId);
  const rules = React.useMemo(() => guestLinkRulesOf(guests.filter((guest) => {
    if (guest.links?.action === 'attach') return nodeId === null && machineOfGuest(guest.id) === null;
    return !scope || isGuestInFolders(guest, scope.paths);
  })), [guests, nodeId, scope]);
  return React.useMemo(() => stableRules(nodeId, rules), [nodeId, rules]);
};
