import React from 'react';
import type { GuestInlineWidget } from '@openchamber/sdk';

import { resolveGuestIconName } from '@/lib/guests/icon';
import { loadInlineWidgetContent, useInlineWidgetContentStore } from '@/lib/guests/inline-widget-content';
import { filledInlineWidgetTemplate, inlineWidgetClaimKey, type GuestInlineWidgetClaim } from '@/lib/guests/inline-widgets';
import { useGuestInWindow } from '@/lib/guests/machine-store';

export const useInlineWidgetSpec = (claim: GuestInlineWidgetClaim, live: boolean): GuestInlineWidget => {
  const key = inlineWidgetClaimKey(claim);
  const { content } = claim.rule;
  const fetched = useInlineWidgetContentStore((state) => (content ? state.content.get(key)?.widget ?? null : null));
  const guestIcon = useGuestInWindow(claim.rule.guestId)?.icon;
  const claimRef = React.useRef(claim);
  claimRef.current = claim;
  React.useEffect(() => {
    if (live && content) loadInlineWidgetContent(claimRef.current);
  }, [content, key, live]);
  const template = React.useMemo(() => filledInlineWidgetTemplate(claim), [claim]);
  return fetched ?? template ?? { parts: [{ icon: resolveGuestIconName(guestIcon ?? '') }, { text: claim.label }] };
};
