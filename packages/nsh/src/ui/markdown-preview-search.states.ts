export type MarkdownPreviewSearchState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  text: string;
  props: {
    open: boolean;
    focusNonce: number;
  };
};

export const MARKDOWN_PREVIEW_SEARCH_HEIGHT = 120;

const TEXT = "Alpha release notes: the alpha build ships the preview search, and the beta follows.";
const LONG = "Нотатки до альфа-релізу: альфа-збірка показує пошук у перегляді, бета йде слідом, а довгий текст переноситься в кілька рядків.";

export const markdownPreviewSearchStates: readonly MarkdownPreviewSearchState[] = [
  { id: "markdown-preview-search-open", width: 480, direction: "ltr", text: TEXT, props: { open: true, focusNonce: 0 } },
  { id: "markdown-preview-search-closed", width: 480, direction: "ltr", text: TEXT, props: { open: false, focusNonce: 0 } },
  { id: "markdown-preview-search-long", width: 480, direction: "ltr", text: LONG, props: { open: true, focusNonce: 1 } },
  { id: "markdown-preview-search-narrow", width: 360, direction: "ltr", text: TEXT, props: { open: true, focusNonce: 0 } },
  { id: "markdown-preview-search-rtl", width: 480, direction: "rtl", text: "ملاحظات إصدار ألفا: بحث المعاينة في نسخة ألفا.", props: { open: true, focusNonce: 0 } },
];

export function countPreviewMatches(text: string, query: string): number {
  const needle = query.trim().toLowerCase();
  if (!needle) return 0;
  const haystack = text.toLowerCase();
  let count = 0;
  for (let at = haystack.indexOf(needle); at !== -1; at = haystack.indexOf(needle, at + needle.length)) count += 1;
  return count;
}
