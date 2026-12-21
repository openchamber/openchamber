import { z } from 'zod';
import { isHttpsUrl } from './links.ts';
import {
  GUEST_TONES,
  GUEST_TOOLS_MAX,
  GUEST_TOOL_CARD_FIELDS_MAX,
  GUEST_TOOL_CARD_TEMPLATE_ROOTS,
  GUEST_TOOL_CARD_TONES_MAX,
  GUEST_TOOL_CARD_TONE_KEY_MAX,
  GUEST_TOOL_COLUMNS_MAX,
  GUEST_TOOL_COLUMN_MAX,
  GUEST_TOOL_LANGUAGE_MAX,
  GUEST_TOOL_MATCH,
  GUEST_TOOL_MATCH_MAX,
  GUEST_TOOL_NAME_MAX,
  GUEST_TOOL_OUTPUTS,
  GUEST_TOOL_TEMPLATE_MAX,
  PANEL_ID,
  guestToolLinkSettingIds,
  guestToolPlaceholderPattern,
  hasGuestPage,
  isGuestIcon,
  type GuestToolCard,
  type GuestToolOutput,
  type OpenChamberContributes,
} from './manifest.ts';

export type GuestToolContribution = {
  match: string;
  name?: string;
  icon?: string;
  title?: string;
  subtitle?: string;
  inputCode?: { field: string; language: string };
  hideInputPreview?: boolean;
  output?: GuestToolOutput;
  language?: string;
  columns?: string[];
  card?: GuestToolCard;
};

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

export const guestToolInputCodeSchema = z.strictObject({
  field: z.string().min(1).max(128)
    .refine((field) => field.trim().length > 0, 'field must not be blank')
    .refine((field) => field !== '__proto__', 'the field name __proto__ is reserved'),
  language: z.string().trim().min(1).max(GUEST_TOOL_LANGUAGE_MAX),
});

const toolSchema = z.object({
  match: z.string().trim().min(1).max(GUEST_TOOL_MATCH_MAX).regex(GUEST_TOOL_MATCH),
  name: z.string().trim().min(1).max(GUEST_TOOL_NAME_MAX).optional(),
  icon: z.string().trim().refine(isGuestIcon).optional(),
  title: z.string().trim().min(1).max(GUEST_TOOL_TEMPLATE_MAX).optional(),
  subtitle: z.string().trim().min(1).max(GUEST_TOOL_TEMPLATE_MAX).optional(),
  inputCode: guestToolInputCodeSchema.optional(),
  hideInputPreview: z.boolean().optional(),
  output: z.enum(GUEST_TOOL_OUTPUTS).optional(),
  language: z.string().trim().min(1).max(GUEST_TOOL_LANGUAGE_MAX).optional(),
  columns: z.array(z.string().trim().min(1).max(GUEST_TOOL_COLUMN_MAX)).min(1).max(GUEST_TOOL_COLUMNS_MAX).optional(),
  card: guestToolCardSchema.optional(),
}).refine((value) => value.output === 'code' || value.language === undefined, { path: ['language'] })
  .refine((value) => (value.output === 'table') === (value.columns !== undefined), { path: ['columns'] })
  .refine((value) => (value.output === 'card') === (value.card !== undefined), { path: ['card'], message: 'card and output "card" come together: declare both or neither.' });

export const guestToolsSchema = z.array(toolSchema).min(1).max(GUEST_TOOLS_MAX);

export const toolRuleIssues = (
  contributes: Pick<OpenChamberContributes, 'panel' | 'tools' | 'integration'>,
): { path: (string | number)[]; message: string }[] => {
  const issues: { path: (string | number)[]; message: string }[] = [];
  const settingFields = new Map((contributes.integration?.settings ?? []).map((field) => [field.id, field]));
  contributes.tools?.forEach((tool, index) => {
    for (const id of guestToolLinkSettingIds([tool])) {
      const field = settingFields.get(id);
      if (field && !field.secret) continue;
      issues.push({
        path: ['tools', index, 'card', 'link', 'url'],
        message: field
          ? `{settings.${id}} names a secret field, and a link reads only a field without "secret".`
          : `{settings.${id}} names no contributes.integration.settings field.`,
      });
    }
    if (tool.card?.open && !hasGuestPage(contributes)) {
      issues.push({ path: ['tools', index, 'card', 'open'], message: 'opens panel.entry with the item the card shows; declare panel.entry.' });
    }
  });
  return issues;
};
