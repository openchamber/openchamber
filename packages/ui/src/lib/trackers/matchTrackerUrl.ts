import React from 'react';

import { useTrackerDescriptors } from './registry';
import type { TrackerDescriptor, TrackerProviderId } from './types';

type TrackerUrlMatch = { provider: TrackerProviderId; identifier: string; instance: string };

export type TrackerUrlMatcher = (url: string) => TrackerUrlMatch | null;

type CompiledPattern = { provider: TrackerProviderId; host: string; path: RegExp; query: string | null; identifier: RegExp; origin: string | null };

const parseUrl = (value: string): URL | null => {
  try {
    return new URL(value);
  } catch {
    return null;
  }
};

const compile = (descriptors: readonly TrackerDescriptor[]): CompiledPattern[] => descriptors.flatMap((descriptor) => {
  let identifier: RegExp;
  try {
    identifier = new RegExp(descriptor.identifierPattern);
  } catch {
    return [];
  }
  return descriptor.urlPatterns.flatMap((pattern) => {
    try {
      return [{
        provider: descriptor.id,
        host: pattern.host.toLowerCase(),
        path: new RegExp(pattern.path),
        query: pattern.query?.name ?? null,
        identifier,
        origin: pattern.origin ? new URL(pattern.origin).origin : null,
      }];
    } catch {
      return [];
    }
  });
});

export const trackerInstanceOfUrl = (value: string): string | null => {
  const url = parseUrl(value.trim());
  return url && (url.protocol === 'http:' || url.protocol === 'https:') ? url.origin : null;
};

const originOfPattern = (url: URL, pattern: CompiledPattern, byHost: ReadonlyMap<string, ReadonlySet<string>>): string | null => {
  if (!pattern.origin) return url.origin;
  const sites = byHost.get(pattern.host);
  if (!sites || sites.size === 0) return null;
  if (sites.has(url.origin)) return url.origin;
  return sites.size === 1 ? [...sites][0] ?? null : null;
};

export const createTrackerUrlMatcher = (descriptors: readonly TrackerDescriptor[]): TrackerUrlMatcher => {
  const patterns = compile(descriptors);
  const byHost = new Map<string, Set<string>>();
  for (const pattern of patterns) {
    if (!pattern.origin) continue;
    const sites = byHost.get(pattern.host) ?? new Set<string>();
    sites.add(pattern.origin);
    byHost.set(pattern.host, sites);
  }
  return (value) => {
    const url = patterns.length > 0 ? parseUrl(value.trim()) : null;
    if (!url || (url.protocol !== 'http:' && url.protocol !== 'https:')) return null;
    const host = url.hostname.replace(/^www\./, '').toLowerCase();
    for (const pattern of patterns) {
      if (pattern.host !== host) continue;
      const match = pattern.path.exec(url.pathname);
      if (!match) continue;
      const instance = originOfPattern(url, pattern, byHost);
      if (!instance) continue;
      if (pattern.query === null) {
        if (match[1]) return { provider: pattern.provider, identifier: match[1].toUpperCase(), instance };
        continue;
      }
      const candidate = url.searchParams.get(pattern.query);
      if (candidate && pattern.identifier.test(candidate)) return { provider: pattern.provider, identifier: candidate.toUpperCase(), instance };
    }
    return null;
  };
};

export const useTrackerUrlMatcher = (): TrackerUrlMatcher => {
  const descriptors = useTrackerDescriptors();
  return React.useMemo(() => createTrackerUrlMatcher(descriptors), [descriptors]);
};
