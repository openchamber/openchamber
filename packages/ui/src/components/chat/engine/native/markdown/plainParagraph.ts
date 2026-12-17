import type { RootContent } from 'hast';

const PLAIN_PARAGRAPH_START = /^\s*(?:[#>*+\-`~|]|\d+[.)])/;
const PLAIN_PARAGRAPH_SYNTAX = /[*_`[\]<\\$~|&\r\n:]|https?:\/\/|www\.|@/;

export const isPlainStreamingParagraph = (source: string): boolean => (
  source.length > 0
  && !PLAIN_PARAGRAPH_START.test(source)
  && !PLAIN_PARAGRAPH_SYNTAX.test(source)
);

export const singlePlainParagraphText = (children: readonly RootContent[]): string | null => {
  if (children.length !== 1) return null;
  const first = children[0];
  if (first.type !== 'element' || first.tagName !== 'p') return null;
  if (first.properties) {
    for (const [key, value] of Object.entries(first.properties)) {
      if (value !== undefined && key !== 'dir') return null;
    }
  }
  if (first.children.length !== 1 || first.children[0].type !== 'text') return null;
  return first.children[0].value;
};

export const plainParagraphTextNode = (wrapper: HTMLElement): Text | null => {
  const paragraph = wrapper.firstElementChild;
  if (!paragraph || paragraph.tagName !== 'P' || paragraph.childNodes.length !== 1) return null;
  const child = paragraph.firstChild;
  return child instanceof Text ? child : null;
};

export const updatePlainParagraph = (
  textNode: Text,
  source: string,
  allowFastPath: boolean,
  parseChildren: (source: string) => readonly RootContent[],
): boolean => {
  if (allowFastPath && isPlainStreamingParagraph(source)) {
    const nextText = source.trim();
    if (textNode.data !== nextText) textNode.data = nextText;
    return true;
  }
  const nextText = singlePlainParagraphText(parseChildren(source));
  if (nextText === null) return false;
  if (textNode.data !== nextText) textNode.data = nextText;
  return true;
};
