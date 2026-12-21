import { compileTrackerUrlTemplate, identifierOfPattern, identifierPatternOf, templateOfTrackerUrl } from '../trackers/extension-descriptor.js';
import { isWildcardLinkOrigin, type LinksContribution } from '@openchamber/sdk';
import { guestLinksSchema } from '@openchamber/sdk/schemas';

type DeclaredLinks = Pick<LinksContribution, 'action'> & { [Key in 'identifier' | 'urls']?: LinksContribution[Key] | undefined };

export const toPublicLinks = (links: DeclaredLinks) => {
  const declaredUrls = links.urls;
  const urls = declaredUrls
    ? {
      origin: declaredUrls.origin,
      identifierPattern: identifierPatternOf(declaredUrls.identifier),
      patterns: declaredUrls.item.map((template) => compileTrackerUrlTemplate(template, declaredUrls.identifier)),
      itemTemplate: isWildcardLinkOrigin(declaredUrls.origin) ? null : declaredUrls.item.find((template) => !template.includes('{segment')) ?? null,
    }
    : null;
  return { action: links.action, keys: [...(links.identifier?.keys ?? [])], urls };
};

type SentLinks = {
  action: LinksContribution['action'];
  keys: string[];
  urls: { origin: string; identifierPattern: string; patterns: Parameters<typeof templateOfTrackerUrl>[0][] } | null;
};

export const rebuildPublicLinks = ({ action, keys, urls }: SentLinks) => {
  const identifier = urls && identifierOfPattern(urls.identifierPattern);
  if (urls && !identifier) return null;
  const links = guestLinksSchema.safeParse({
    action,
    ...(keys.length > 0 && { identifier: { keys } }),
    ...(urls && identifier && { urls: { origin: urls.origin, identifier, item: urls.patterns.map((pattern) => templateOfTrackerUrl(pattern, identifier)) } }),
  });
  return links.data ? toPublicLinks(links.data) : null;
};
