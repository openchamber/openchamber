import type { Link, PhrasingContent, Root } from 'mdast';

import { claimGuestIdentifier, guestIdentifierPattern, type GuestLinkRule } from '@/lib/guests/links';
import { replaceProseText } from './proseText';

export function remarkGuestLinks(rules: readonly GuestLinkRule[]) {
  const pattern = guestIdentifierPattern(rules);
  const split = (value: string): PhrasingContent[] | null => {
    if (!pattern) return null;
    const parts: PhrasingContent[] = [];
    let offset = 0;
    for (const match of value.matchAll(pattern)) {
      const claim = claimGuestIdentifier(rules, match[0]);
      if (!claim) continue;
      if (match.index > offset) parts.push({ type: 'text', value: value.slice(offset, match.index) });
      const link: Link = { type: 'link', url: '', children: [{ type: 'text', value: match[0] }], data: { hProperties: { dataOcGuestLink: claim.guestId } } };
      parts.push(link);
      offset = match.index + match[0].length;
    }
    if (parts.length === 0) return null;
    if (offset < value.length) parts.push({ type: 'text', value: value.slice(offset) });
    return parts;
  };
  return (tree: Root) => {
    if (pattern) replaceProseText(tree, split);
  };
}
