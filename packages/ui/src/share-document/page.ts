import { z } from 'zod';

export const SHARE_PAGE_DATA_ID = 'oc-share-page';
export const SHARE_PAGE_ROOT_ID = 'oc-share-root';

const pageFields = { title: z.string(), expectAnswer: z.boolean().catch(true) };

export const sharePlanStepSchema = z.object({ id: z.string().min(1), title: z.string(), detail: z.string().nullable() });

export type SharePlanStep = z.infer<typeof sharePlanStepSchema>;

export const sharePageDataSchema = z.union([
  z.object({ format: z.literal('message'), text: z.string().min(1), ...pageFields }),
  z.object({ format: z.literal('plan'), steps: z.array(sharePlanStepSchema).min(1), ...pageFields }),
  z.object({ ui: z.string().min(1), ...pageFields }),
]);

export type SharePageData = z.infer<typeof sharePageDataSchema>;

const escapeHtml = (text: string): string => text
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;');

// external: https://html.spec.whatwg.org/multipage/scripting.html#restrictions-for-contents-of-script-elements `</script` and `<!--` end script data wherever they stand; `\x3C` is the same "<" in strings, templates and regexes.
const inlineScriptText = (code: string): string => code.replace(/<(\/script|!--)/gi, '\\x3C$1');

export function buildShareRendererDocument({ page, bundle }: { page: SharePageData; bundle: string }): string {
  const data = JSON.stringify(sharePageDataSchema.parse(page)).replace(/</g, '\\u003c');
  return [
    '<!doctype html><html><head><meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>${escapeHtml(page.title)}</title>`,
    `<script type="application/json" id="${SHARE_PAGE_DATA_ID}">${data}</script>`,
    `</head><body><div id="${SHARE_PAGE_ROOT_ID}"></div>`,
    `<script>${inlineScriptText(bundle)}</script>`,
    '</body></html>',
  ].join('');
}
