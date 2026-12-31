import { isWildcardLinkOrigin, type LinksContribution } from '@openchamber/sdk';
import { guestInlineWidgetContributionSchema, guestLinksSchema } from '@openchamber/sdk/schemas';
import { compileTrackerUrlTemplate, identifierOfPattern, identifierPatternOf, templateOfTrackerUrl } from '../trackers/extension-descriptor.js';
import type * as API from '../../../contracts/lib/guests/links.js';

type Urls = NonNullable<LinksContribution['urls']>;
type Sent = Parameters<typeof API.rebuildPublicLinks>[0];
type Widget = Parameters<typeof API.toPublicInlineWidgets>[0][number];
const project = ({ origin, identifier, item }: Urls) => ({
  origin, identifierPattern: identifierPatternOf(identifier),
  patterns: item.map(path => compileTrackerUrlTemplate(path, identifier)),
});
const restore = (urls: Sent['urls']) => {
  if (!urls) return null;
  const identifier = identifierOfPattern(urls.identifierPattern);
  if (!identifier) return null;
  return { origin: urls.origin, identifier, item: urls.patterns.map(p => templateOfTrackerUrl(p, identifier)) };
};
export function toPublicLinks({ action, identifier, urls }: Parameters<typeof API.toPublicLinks>[0]) {
  return {
    action, keys: [...(identifier?.keys ?? [])],
    urls: urls ? {
      ...project(urls), itemTemplate: isWildcardLinkOrigin(urls.origin) ? null : urls.item.find(t => !t.includes('{segment')) ?? null,
    } : null,
  };
}
export function rebuildPublicLinks({ action, keys, urls }: Sent) {
  const restored = restore(urls);
  if (urls && !restored) return null;
  const parsed = guestLinksSchema.safeParse({
    action, ...(keys.length && { identifier: { keys } }), ...(restored && { urls: restored }),
  });
  return parsed.success ? toPublicLinks(parsed.data) : null;
}
function publicWidget({ name, description, args, triggers, widget, content }: Widget) {
  return {
    name, description, args: [...args], urls: triggers?.urls ? project(triggers.urls) : null,
    widget: widget ?? null, content: content !== undefined,
  };
}
export const toPublicInlineWidgets = (widgets: Widget[]) => widgets.map(publicWidget);
export function rebuildPublicInlineWidget(input: Parameters<typeof API.rebuildPublicInlineWidget>[0]) {
  const { name, description, args, widget, content, urls } = input;
  const restored = restore(urls);
  if (urls && !restored) return null;
  const parsed = guestInlineWidgetContributionSchema.safeParse({
    name, description, args, ...(restored && { triggers: { urls: restored } }),
    ...(widget !== null && { widget }), ...(content && { content: { path: '/' } }),
  });
  return parsed.success ? publicWidget(parsed.data) : null;
}
