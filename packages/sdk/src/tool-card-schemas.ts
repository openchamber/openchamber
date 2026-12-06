import { z } from 'zod';

import { isHttpsUrl } from './links.ts';
import {
  GUEST_TONES,
  GUEST_TOOL_CARD_FIELDS_MAX,
  GUEST_TOOL_CARD_TEMPLATE_ROOTS,
  GUEST_TOOL_CARD_TONES_MAX,
  GUEST_TOOL_CARD_TONE_KEY_MAX,
  GUEST_TOOL_NAME_MAX,
  GUEST_TOOL_TEMPLATE_MAX,
  PANEL_ID,
  guestToolPlaceholderPattern,
  type GuestToolCard,
} from './manifest.ts';

const cardPlaceholders = (template: string): { text: string; root: string; path: string }[] => (
  [...template.matchAll(guestToolPlaceholderPattern(GUEST_TOOL_CARD_TEMPLATE_ROOTS))]
    .map((match) => ({ text: match[0], root: match[1] ?? '', path: (match[2] ?? '').slice(1) }))
);

const cardTemplateSchema = z.string().trim().min(1).max(GUEST_TOOL_TEMPLATE_MAX).superRefine((template, ctx) => {
  const placeholders = cardPlaceholders(template);
  const foreign = placeholders.find((placeholder) => placeholder.root !== 'output');
  if (foreign) {
    ctx.addIssue({ code: 'custom', message: `a card reads the tool's output only: write {output.path} where it says ${foreign.text}.` });
    return;
  }
  if (placeholders.length === 0) ctx.addIssue({ code: 'custom', message: 'needs at least one {output.path} placeholder.' });
});

const cardLinkUrlSchema = z.string().trim().min(1).max(GUEST_TOOL_TEMPLATE_MAX).superRefine((template, ctx) => {
  const placeholders = cardPlaceholders(template);
  const foreign = placeholders.find((placeholder) => placeholder.root === 'input' || placeholder.root === 'metadata');
  if (foreign) {
    ctx.addIssue({ code: 'custom', message: `a card link reads {output.path} and {settings.<id>} only, and it says ${foreign.text}.` });
    return;
  }
  const setting = placeholders.find((placeholder) => placeholder.root === 'settings' && !PANEL_ID.test(placeholder.path));
  if (setting) {
    ctx.addIssue({ code: 'custom', message: `${setting.text} must name one contributes.integration.settings field, like {settings.site}.` });
    return;
  }
  if (!placeholders.some((placeholder) => placeholder.root === 'output')) {
    ctx.addIssue({ code: 'custom', message: 'needs at least one {output.path} placeholder.' });
    return;
  }
  if (placeholders.length === 1 && placeholders[0]?.text === template) return;
  if (!isHttpsUrl(template.replace(guestToolPlaceholderPattern(GUEST_TOOL_CARD_TEMPLATE_ROOTS), 'x'))) {
    ctx.addIssue({ code: 'custom', message: 'an address written around placeholders starts with https://, has no user name or password, and takes no placeholder as its port.' });
    return;
  }
  const host = template.slice('https://'.length).split(/[/?#\\]/, 1)[0] ?? '';
  const joined = [...host.matchAll(guestToolPlaceholderPattern(GUEST_TOOL_CARD_TEMPLATE_ROOTS))].find((match) => (
    (host[match.index - 1] ?? '.') !== '.' || (host[match.index + match[0].length] ?? '.') !== '.'
  ));
  if (joined) {
    ctx.addIssue({ code: 'custom', message: `in the host ${joined[0]} stands between dots or at either end, like https://{settings.site}/… or https://{output.team}.tracker.example/…; start the path with / before a placeholder.` });
  }
});

export const guestToolCardSchema = z.object({
  label: cardTemplateSchema.optional(),
  title: cardTemplateSchema.optional(),
  status: z.object({
    value: cardTemplateSchema,
    tones: z.record(z.string().min(1).max(GUEST_TOOL_CARD_TONE_KEY_MAX), z.enum(GUEST_TONES))
      .refine((tones) => Object.keys(tones).length <= GUEST_TOOL_CARD_TONES_MAX)
      .optional(),
  }).strict().optional(),
  fields: z.array(z.object({
    label: z.string().trim().min(1).max(GUEST_TOOL_NAME_MAX),
    value: cardTemplateSchema,
  }).strict()).min(1).max(GUEST_TOOL_CARD_FIELDS_MAX).optional(),
  link: z.object({
    label: z.string().trim().min(1).max(GUEST_TOOL_NAME_MAX),
    url: cardLinkUrlSchema,
  }).strict().optional(),
  open: z.object({
    label: z.string().trim().min(1).max(GUEST_TOOL_NAME_MAX),
    item: cardTemplateSchema,
  }).strict().optional(),
}).strict().refine(
  (card) => card.label !== undefined || card.title !== undefined || card.status !== undefined || card.fields !== undefined,
  { message: 'needs label, title, status or fields; a link or an open control alone is not a card.' },
);

type ParsedToolCard = z.infer<typeof guestToolCardSchema>;
const assertCardParsed: (value: ParsedToolCard) => GuestToolCard = (value) => value;
const assertCardContract: (value: GuestToolCard) => ParsedToolCard = (value) => value;
void assertCardParsed; void assertCardContract;
