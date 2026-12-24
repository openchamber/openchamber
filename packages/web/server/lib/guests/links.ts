import { compileTrackerUrlTemplate, identifierOfPattern, identifierPatternOf, templateOfTrackerUrl } from '../trackers/extension-descriptor.js';
import { isWildcardLinkOrigin, type GuestInlineWidgetContribution, type LinksContribution } from '@openchamber/sdk';
import { guestInlineWidgetContributionSchema, guestLinksSchema } from '@openchamber/sdk/schemas';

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

type DeclaredInlineWidget = Pick<GuestInlineWidgetContribution, 'name' | 'description' | 'args'> & {
  triggers?: { urls?: NonNullable<GuestInlineWidgetContribution['triggers']>['urls'] | undefined } | undefined;
  widget?: GuestInlineWidgetContribution['widget'] | undefined;
  content?: GuestInlineWidgetContribution['content'] | undefined;
};

const toPublicInlineWidget = (widget: DeclaredInlineWidget) => {
  const urls = widget.triggers?.urls;
  return {
    name: widget.name,
    description: widget.description,
    args: [...widget.args],
    urls: urls ? {
      origin: urls.origin,
      identifierPattern: identifierPatternOf(urls.identifier),
      patterns: urls.item.map((template) => compileTrackerUrlTemplate(template, urls.identifier)),
    } : null,
    widget: widget.widget ?? null,
    content: widget.content !== undefined,
  };
};

export const toPublicInlineWidgets = (widgets: DeclaredInlineWidget[]) => widgets.map(toPublicInlineWidget);

type SentInlineWidget = Pick<GuestInlineWidgetContribution, 'name' | 'description' | 'args'> & {
  urls: { origin: string; identifierPattern: string; patterns: Parameters<typeof templateOfTrackerUrl>[0][] } | null;
  widget: unknown;
  content: boolean;
};

const MACHINE_ANSWERED_CONTENT = { path: '/' };

export const rebuildPublicInlineWidget = ({ name, description, args, urls, widget, content }: SentInlineWidget) => {
  const identifier = urls && identifierOfPattern(urls.identifierPattern);
  if (urls && !identifier) return null;
  const rebuilt = guestInlineWidgetContributionSchema.safeParse({
    name,
    description,
    args,
    ...(urls && identifier && { triggers: { urls: { origin: urls.origin, identifier, item: urls.patterns.map((pattern) => templateOfTrackerUrl(pattern, identifier)) } } }),
    ...(widget !== null && { widget }),
    ...(content && { content: MACHINE_ANSWERED_CONTENT }),
  });
  return rebuilt.data ? toPublicInlineWidget(rebuilt.data) : null;
};
