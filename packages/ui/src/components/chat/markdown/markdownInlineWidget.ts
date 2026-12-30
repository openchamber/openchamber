import { claimInlineWidgetLink, type GuestInlineWidgetClaim, type GuestInlineWidgetRule } from '@/lib/guests/inline-widgets';
import { claimGuestUrl, type GuestLinkRule } from '@/lib/guests/links';
import type { useI18n } from '@/lib/i18n';

import { isBuiltInLink, runGuestLink } from './guestLinkClick';

import type { classifyMarkdownHref } from './markdownLinkActions';

export function markdownInlineWidgetLink(
  rules: readonly GuestInlineWidgetRule[] | null | undefined,
  href: string,
  route: Pick<ReturnType<typeof classifyMarkdownHref>, 'external' | 'session' | 'app' | 'skill' | 'agent' | 'attachment' | 'extensionInstall'>,
): GuestInlineWidgetClaim | null {
  if (!rules?.length || !route.external) return null;
  if (route.session || route.app || route.skill || route.agent || route.attachment || route.extensionInstall) return null;
  return claimInlineWidgetLink(rules, href);
}

type OpenRoute = {
  guestLinks: readonly GuestLinkRule[] | null | undefined;
  openChatLink: (url: string) => void;
  t: ReturnType<typeof useI18n>['t'];
  guestAttachTarget?: string | null;
};

export function openInlineWidgetUrl(url: string, { guestLinks, openChatLink, t, guestAttachTarget = null }: OpenRoute): void {
  const claim = guestLinks?.length ? claimGuestUrl(guestLinks, url) : null;
  if (claim && !isBuiltInLink(url) && runGuestLink(claim, 'link', t, guestAttachTarget)) return;
  openChatLink(url);
}
