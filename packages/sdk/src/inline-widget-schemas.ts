import { z } from 'zod';

import { isGuestRequestPath } from './contract.ts';
import { isApprovableOrigin } from './external-addresses.ts';
import { parseGuestIconRef } from './icon-packs.ts';
import {
  GUEST_INLINE_WIDGET_ARGS_MAX,
  GUEST_INLINE_WIDGET_BODY_MAX,
  GUEST_INLINE_WIDGET_LABEL_MAX,
  GUEST_INLINE_WIDGET_LINK_VALUES,
  GUEST_INLINE_WIDGET_PARTS_MAX,
  GUEST_INLINE_WIDGET_TEXT_MAX,
  GUEST_INLINE_WIDGET_URL_MAX,
  GUEST_INLINE_WIDGETS_MAX,
  inlineWidgetPlaceholders,
  type GuestInlineWidget,
  type GuestInlineWidgetAction,
} from './inline-widgets.ts';
import { linkOriginValidator } from './links.ts';
import {
  GUEST_BLOCK_ARG_NAME,
  GUEST_BLOCK_DESCRIPTION_MAX,
  GUEST_BLOCK_NAME,
  GUEST_TONES,
  isTrackerUrlTemplate,
  PANEL_ID,
  TRACKER_IDENTIFIER_KINDS,
  TRACKER_URL_TEMPLATES_MAX,
  TRACKER_URL_TOKENS,
} from './manifest.ts';

const IPV4_HOSTNAME = /^\d+(?:\.\d+){3}$/;
const isLinkOrigin = linkOriginValidator((value) => isApprovableOrigin(value) && !IPV4_HOSTNAME.test(new URL(value).hostname));

export const linkUrlsSchema = z.object({
  origin: z.string().trim().refine(isLinkOrigin, { message: 'must be a public https origin with no path, like https://tasks.example.com, or https://*.example.com for its subdomains' }),
  identifier: z.enum(TRACKER_IDENTIFIER_KINDS),
  item: z.array(z.string().trim().min(1)).min(1).max(TRACKER_URL_TEMPLATES_MAX)
    .refine((templates) => new Set(templates).size === templates.length, { message: 'link templates must be unique' }),
}).strict();

export const checkLinkTemplates = (urls: z.output<typeof linkUrlsSchema> | undefined, ctx: z.RefinementCtx, path: PropertyKey[] = ['urls']) => {
  urls?.item.forEach((template, index) => {
    if (isTrackerUrlTemplate(template)) return;
    ctx.addIssue({
      code: 'custom', path: [...path, 'item', index],
      message: `templates start with "/" and use literal segments and ${TRACKER_URL_TOKENS.join(', ')}, with {id} once, in the path or as "?name={id}".`,
    });
  });
};

const ICON_NAME_MAX = 64;
const isWidgetIcon = (value: string) => (value.length <= ICON_NAME_MAX && PANEL_ID.test(value)) || parseGuestIconRef(value) !== null;

const isWidgetUrl = (value: string) => {
  if (!URL.canParse(value)) return false;
  const url = new URL(value);
  return (url.protocol === 'https:' || url.protocol === 'http:') && !url.username && !url.password;
};

const isTemplateUrl = (value: string) => isWidgetUrl(value.replace(/\{[a-z][A-Za-z0-9]{0,31}\}/g, 'https://placeholder.invalid'));

const tone = z.enum(GUEST_TONES);
const icon = z.string().refine(isWidgetIcon, { message: 'must be a Remixicon name or an icon pack reference "extension:pack:icon"' });
const shortText = (max: number) => z.string().min(1).max(max);
const bodySchema = z.json().refine((body) => JSON.stringify(body).length <= GUEST_INLINE_WIDGET_BODY_MAX, { message: `must be JSON of at most ${GUEST_INLINE_WIDGET_BODY_MAX} characters` });

const specSchema = (isUrl: (value: string) => boolean) => {
  const action = z.union([
    z.object({ service: z.object({ path: z.string().refine(isGuestRequestPath, { message: 'must be a service path starting with "/"' }), body: bodySchema.optional() }).strict() }).strict(),
    z.object({ block: z.object({ name: z.string().regex(GUEST_BLOCK_NAME), args: z.record(z.string().regex(GUEST_BLOCK_ARG_NAME), z.string().max(GUEST_INLINE_WIDGET_URL_MAX)).optional() }).strict() }).strict(),
    z.object({ url: z.string().max(GUEST_INLINE_WIDGET_URL_MAX).refine(isUrl, { message: 'must be an http or https URL without credentials' }) }).strict(),
  ]);
  const part = z.union([
    z.object({ icon }).strict(),
    z.object({ text: shortText(GUEST_INLINE_WIDGET_TEXT_MAX), tone: tone.optional(), mono: z.boolean().optional() }).strict(),
    z.object({ badge: shortText(GUEST_INLINE_WIDGET_LABEL_MAX), tone }).strict(),
    z.object({
      button: z.object({ icon: icon.optional(), label: shortText(GUEST_INLINE_WIDGET_LABEL_MAX).optional(), title: shortText(GUEST_INLINE_WIDGET_TEXT_MAX), action }).strict()
        .refine((button) => button.icon !== undefined || button.label !== undefined, { message: 'a button shows an icon, a label or both' }),
    }).strict(),
    z.object({
      progress: z.object({ value: z.number().finite().min(0), max: z.number().finite().positive() }).strict(),
    }).strict(),
  ]);
  return z.object({
    tone: tone.optional(),
    parts: z.array(part).min(1).max(GUEST_INLINE_WIDGET_PARTS_MAX),
    action: action.optional(),
  }).strict();
};

export const guestInlineWidgetSchema = specSchema(isWidgetUrl);

export const guestInlineWidgetTemplateSchema = specSchema(isTemplateUrl);

const templateStrings = (widget: GuestInlineWidget): string[] => {
  const ofAction = (action: GuestInlineWidgetAction | undefined): string[] => {
    if (!action) return [];
    if ('url' in action) return [action.url];
    if ('block' in action) return Object.values(action.block.args ?? {});
    return action.service.body === undefined ? [] : [JSON.stringify(action.service.body)];
  };
  return [
    ...widget.parts.flatMap((part) => {
      if ('text' in part) return [part.text];
      if ('badge' in part) return [part.badge];
      if ('button' in part) return [part.button.label ?? '', part.button.title, ...ofAction(part.button.action)];
      return [];
    }),
    ...ofAction(widget.action),
  ];
};

const inlineWidgetActions = (widget: GuestInlineWidget | undefined): GuestInlineWidgetAction[] => (widget ? [
  ...widget.parts.flatMap((part) => ('button' in part ? [part.button.action] : [])),
  ...(widget.action ? [widget.action] : []),
] : []);

export const inlineWidgetsCallService = (widgets: ReadonlyArray<{ widget?: GuestInlineWidget | undefined; content?: unknown }> | undefined): boolean => (
  widgets?.some((widget) => widget.content !== undefined || inlineWidgetActions(widget.widget).some((action) => 'service' in action)) ?? false
);

const linkValues = new Set<string>(GUEST_INLINE_WIDGET_LINK_VALUES);

export const guestInlineWidgetContributionSchema = z.object({
  name: z.string().trim().regex(GUEST_BLOCK_NAME),
  description: z.string().trim().min(1).max(GUEST_BLOCK_DESCRIPTION_MAX),
  args: z.array(z.string().trim().regex(GUEST_BLOCK_ARG_NAME)).max(GUEST_INLINE_WIDGET_ARGS_MAX)
    .refine((args) => new Set(args).size === args.length, { message: 'argument names must be unique' }),
  triggers: z.object({ urls: linkUrlsSchema }).strict(),
  widget: guestInlineWidgetTemplateSchema.optional(),
  content: z.object({ path: z.string().refine(isGuestRequestPath, { message: 'must be a service path starting with "/"' }) }).strict().optional(),
}).strict().superRefine((widget, ctx) => {
  const { urls } = widget.triggers;
  checkLinkTemplates(urls, ctx, ['triggers', 'urls']);
  if (widget.args.length === 0 || widget.args.some((arg) => !linkValues.has(arg))) {
    ctx.addIssue({ code: 'custom', path: ['args'], message: 'a widget takes the link in an arg named "url", its identifier in one named "id", or both, and no other args.' });
  }
  if (!widget.widget && !widget.content) {
    ctx.addIssue({ code: 'custom', path: [], message: 'declare widget, content or both' });
  }
  if (widget.widget) {
    const known = new Set<string>(GUEST_INLINE_WIDGET_LINK_VALUES);
    const unknown = templateStrings(widget.widget).flatMap(inlineWidgetPlaceholders).find((name) => !known.has(name));
    if (unknown !== undefined) ctx.addIssue({ code: 'custom', path: ['widget'], message: `"{${unknown}}" names no arg; use ${[...known].map((name) => `{${name}}`).join(', ')}.` });
  }
});

export const guestInlineWidgetsSchema = z.array(guestInlineWidgetContributionSchema).min(1).max(GUEST_INLINE_WIDGETS_MAX)
  .refine((widgets) => new Set(widgets.map((widget) => widget.name)).size === widgets.length, { message: 'widget names must be unique' });

type WidgetContributes = {
  blocks?: ReadonlyArray<{ name: string; args: readonly string[] }> | undefined;
  service?: unknown;
  inlineWidgets?: ReadonlyArray<z.output<typeof guestInlineWidgetContributionSchema>> | undefined;
};

export const inlineWidgetIssue = (contributes: WidgetContributes): { path: PropertyKey[]; message: string } | null => {
  for (const [index, widget] of (contributes.inlineWidgets ?? []).entries()) {
    if (widget.content && !contributes.service) return { path: ['inlineWidgets', index, 'content'], message: 'needs contributes.service, which answers it.' };
    for (const action of inlineWidgetActions(widget.widget)) {
      if ('service' in action && !contributes.service) return { path: ['inlineWidgets', index, 'widget'], message: 'a service action needs contributes.service.' };
      if (!('block' in action)) continue;
      const block = contributes.blocks?.find((candidate) => candidate.name === action.block.name);
      if (!block) return { path: ['inlineWidgets', index, 'widget'], message: `"${action.block.name}" names no block in contributes.blocks; declare it there.` };
      const extra = Object.keys(action.block.args ?? {}).find((arg) => !block.args.includes(arg));
      if (extra !== undefined) return { path: ['inlineWidgets', index, 'widget'], message: `"${extra}" is not one of ${block.name}'s args: ${block.args.join(', ') || 'it has none'}.` };
    }
  }
  return null;
};

export const invalidInlineWidgetsMessage = (field: string): string => (
  `${field} is invalid: contributes.inlineWidgets lists 1 to ${GUEST_INLINE_WIDGETS_MAX} of { name: "PascalCase", description, args: up to ${GUEST_INLINE_WIDGET_ARGS_MAX} names, triggers: { urls: { origin: "https://...", identifier: ${TRACKER_IDENTIFIER_KINDS.map((kind) => `"${kind}"`).join(' | ')}, item: link templates } }, widget?: { tone?, parts: 1 to ${GUEST_INLINE_WIDGET_PARTS_MAX} of { icon } | { text, tone?, mono? } | { badge, tone } | { button: { icon?, label?, title, action } } | { progress: { value, max } }, action? }, content?: { path: "/service/path" } }.`
);
