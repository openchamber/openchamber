import type { PhrasingContent, Root } from 'mdast';

import { replaceProseText } from './proseText';

const BEFORE = String.raw`(?<![\p{L}\p{N}_@/\\.:~$#%=+&?\-])`;
const HOST = String.raw`(?:[a-z0-9][a-z0-9\-]{0,62}\.)+(?:com|org|net|io|dev|ai|ua)(?![\p{L}\p{N}_@\-]|\.[\p{L}\p{N}])(?::\d{1,5}(?![\p{L}\p{N}_]))?(?!:\d)`;
const LOOPBACK = String.raw`(?:localhost|127\.0\.0\.1):\d{1,5}(?![\p{L}\p{N}_])`;
const REST = String.raw`(?:[/?#][\p{L}\p{M}\p{N}\-._~%&()+,;=:@/?#!$*]*)?`;
const BARE_LINK = new RegExp(`${BEFORE}(?:(${LOOPBACK})|${HOST})${REST}`, 'gu');
const CUT_SHORT = /^[\p{S}\\{}[`]/u;
const encodeUrl = (url: string): string => url.replace(/[^\x21-\x7e]|%(?![\da-f]{2})/giu, (char) => encodeURIComponent(char));

const withoutSentenceEnd = (link: string): string => {
  let end = link.length;
  let unopened = link.split(')').length - link.split('(').length;
  for (;;) {
    const char = link.charAt(end - 1);
    if (char === ')' && unopened > 0) unopened--;
    else if (!/[.,;:!?*_~]/.test(char)) return link.slice(0, end);
    end--;
  }
};

function* bareLinks(text: string) {
  for (const match of text.matchAll(BARE_LINK)) {
    const after = match.index + match[0].length;
    if (CUT_SHORT.test(text.slice(after, after + 2))) continue;
    const link = withoutSentenceEnd(match[0]);
    yield { start: match.index, end: match.index + link.length, url: encodeUrl(`${match[1] ? 'http' : 'https'}://${link}`) };
  }
}

export function wholeBareLinkUrl(label: string): string | null {
  const [link] = bareLinks(label);
  return link?.start === 0 && link.end === label.length ? link.url : null;
}

const split = (value: string): PhrasingContent[] | null => {
  const parts: PhrasingContent[] = [];
  let offset = 0;
  for (const { start, end, url } of bareLinks(value)) {
    if (start > offset) parts.push({ type: 'text', value: value.slice(offset, start) });
    parts.push({ type: 'link', url, children: [{ type: 'text', value: value.slice(start, end) }], data: { hProperties: { dataOcBareLink: '' } } });
    offset = end;
  }
  if (parts.length === 0) return null;
  if (offset < value.length) parts.push({ type: 'text', value: value.slice(offset) });
  return parts;
};

export function remarkBareLinks() {
  return (tree: Root) => replaceProseText(tree, split);
}
